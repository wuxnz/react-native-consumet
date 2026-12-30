import { load } from 'cheerio';
import CryptoJS from 'crypto-js';

import {
  MangaParser,
  type ISearch,
  type IMangaInfo,
  type IMangaResult,
  type IMangaChapterPage,
  type IMangaChapter,
  type ProviderCapabilities,
  type ProviderContext,
} from '../../models';
import { createProviderContext } from '../../utils/create-provider-context';
import { parseChapterNumber, parseVolumeNumber, sortChaptersForReading } from '../../utils/manga';
import { errorStatus, isProviderError, providerError, type TaggedProviderError } from '../common/errors';
import { toMediaStatus } from '../common/media-status';
import { emptySearch } from '../common/search';
import { absoluteUrl, chapterTitle, plainText } from './shared';

/** The title slug the site's URLs and ids use (`solo-leveling`). */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;

/** A chapter id as the site numbers them (`9069`). */
const CHAPTER_ID_RE = /^[1-9]\d{0,12}$/;

/** The WordPress post id the chapter-list API takes (`9066`). */
const MANGA_ID_RE = /^\d{1,15}$/;

/** The search API's query limit. */
const QUERY_MAX = 200;

// The chapter-list API pages at 500 at most; 40 requests is 20,000 chapters.
const CHAPTERS_PER_REQUEST = 500;
const MAX_CHAPTER_REQUESTS = 40;

/** A title as `POST /wp-json/manga/v1/search` returns it. */
type ApiSearchItem = {
  id?: unknown;
  title?: unknown;
  slug?: unknown;
  alt_titles?: unknown;
  authors?: unknown;
  permalink?: unknown;
  thumbnail?: unknown;
  description?: unknown;
  type?: unknown;
  status?: unknown;
};

/** A chapter as `GET /auth/manga-chapters` lists it. */
type ApiChapter = {
  id?: unknown;
  chapter?: unknown;
  title?: unknown;
  date?: unknown;
  chapter_type?: unknown;
  language?: unknown;
  group_name?: unknown;
  url?: unknown;
};

/** The chapter-list API's response. */
type ChapterListResponse = {
  success?: boolean;
  message?: unknown;
  chapters?: unknown;
  total?: number;
  offset?: number;
  limit?: number;
  has_more?: boolean;
};

/** The chapter-content API's response: page images for a media chapter, HTML for a text one. */
type ChapterContentResponse = {
  success?: boolean;
  message?: unknown;
  chapter_id?: unknown;
  chapter_type?: unknown;
  images?: unknown;
  content?: unknown;
};

/**
 * MangaTaro (mangataro.org), a manga, manhwa and novel reader on a WordPress "mangapeak" theme. Its
 * search is a public WordPress endpoint, titles are server-rendered pages, and the chapter list and
 * chapter pages come from the theme's JSON endpoints. Ids are the site's title slug
 * (`solo-leveling`) and the chapter's numeric id (`9069`).
 */
export class MangaTaro extends MangaParser {
  override readonly name = 'MangaTaro';
  protected override baseUrl = 'https://mangataro.org';
  protected override logo = 'https://mangataro.org/content/themes/mangapeak/assets/img/favicon.png';
  protected override classPath = 'MANGA.MangaTaro';
  override capabilities: ProviderCapabilities = {};

  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor(
    private readonly ctx: ProviderContext = createProviderContext(),
    customBaseURL?: string
  ) {
    super();
    this.baseUrl = ctx.createCustomBaseUrl('https://mangataro.org', customBaseURL).replace(/\/+$/, '');
  }

  /**
   * @param query search text
   * @param page page number (default: 1); the site's search answers at most 20 titles and does not
   * page, so every page is the same single page of results
   */
  override search = async (query: string, page: number = 1): Promise<ISearch<IMangaResult>> => {
    const currentPage = Math.max(1, Math.floor(page) || 1);
    const text = query.trim().slice(0, QUERY_MAX);
    if (!text) return emptySearch(currentPage);
    const payload = await this.api<unknown>('post', '/wp-json/manga/v1/search', { query: text });
    if (!Array.isArray(payload))
      throw providerError('MangaTaro: the API answered with something other than a result list', {
        kind: 'parse',
        provider: 'MangaTaro',
      });
    const results = payload
      .filter((item): item is ApiSearchItem => Boolean(item && typeof item === 'object'))
      .map((item) => this.searchResult(item))
      .filter((result): result is IMangaResult => result !== undefined);
    return { currentPage, hasNextPage: false, results };
  };

  /** @param mangaId title slug from `search` (`solo-leveling`) */
  override fetchMangaInfo = async (mangaId: string): Promise<IMangaInfo> => {
    const slug = normalizeSlug(mangaId);
    if (!slug)
      throw providerError(`MangaTaro: invalid manga id "${mangaId}"`, { kind: 'not-found', provider: 'MangaTaro' });
    const html = await this.page(slug);
    const $ = load(html);
    const h1 = $('h1').first();
    const header = h1.parent();
    const title = clean(h1.text());
    const postId = clean($('body').attr('data-manga-id'));
    if (!title)
      throw providerError(`MangaTaro: the page for "${mangaId}" has no title`, {
        kind: 'parse',
        provider: 'MangaTaro',
      });
    if (!postId || !MANGA_ID_RE.test(postId))
      throw providerError(`MangaTaro: the page for "${mangaId}" has no manga id`, {
        kind: 'parse',
        provider: 'MangaTaro',
      });

    const info: IMangaInfo = { id: slug, title, url: `${this.baseUrl}/manga/${slug}` };
    const altTitles = altTitlesOf(splitAltTitles(h1.next('p').text()), title);
    if (altTitles) info.altTitles = altTitles;
    const image = absoluteUrl(clean($('meta[property="og:image"]').attr('content')), this.baseUrl);
    if (image) info.image = image;
    const description = plainText($('#description-content-tab, .description-content-tab').first().html());
    if (description) info.description = description;

    const badges = header
      .find('span.inline-flex')
      .map((_, el) => clean($(el).text()) ?? '')
      .get()
      .filter(Boolean);
    const typeText = badges[0];
    let statusText: string | undefined;
    let year: number | undefined;
    for (const badge of badges.slice(1)) {
      if (year === undefined && /^\d{4}$/.test(badge)) year = Number(badge);
      else if (statusText === undefined && toMediaStatus(badge)) statusText = badge;
    }
    if (typeText) info.type = typeText.toLowerCase();
    const status = toMediaStatus(statusText);
    if (status) info.status = status;
    if (year !== undefined) info.releaseDate = year;

    const authorLabel = $('div.text-xs.text-neutral-400')
      .filter((_, el) => /^author/i.test(clean($(el).text()) ?? ''))
      .first();
    const authors = uniqueNames(clean(authorLabel.prev().text())?.split(',') ?? []);
    if (authors) info.authors = authors;

    const typeTag = typeText?.toLowerCase();
    const genres = uniqueStrings(
      header
        .find('a[href*="/tag/"]')
        .map((_, el) => clean($(el).text()) ?? '')
        .get()
    ).filter((genre) => genre.toLowerCase() !== typeTag);
    if (genres.length > 0) info.genres = genres;

    info.chapters = await this.fetchChapterList(postId, slug);
    return info;
  };

  /** @param chapterId chapter id from `fetchMangaInfo` (`9069`) */
  override fetchChapterPages = async (chapterId: string): Promise<IMangaChapterPage[]> => {
    const id = chapterId.trim();
    if (!CHAPTER_ID_RE.test(id))
      throw providerError(`MangaTaro: invalid chapter id "${chapterId}"`, { kind: 'not-found', provider: 'MangaTaro' });
    const payload = await this.api<ChapterContentResponse>('get', `/auth/chapter-content?chapter_id=${id}`);
    if (payload.success === false)
      throw providerError(`MangaTaro: ${messageOf(payload.message) ?? 'the API sent no chapter'}`, {
        kind: 'not-found',
        provider: 'MangaTaro',
      });
    if (payload.chapter_type === 'text')
      throw providerError(`MangaTaro: chapter "${id}" is a text chapter and has no page images`, {
        kind: 'not-found',
        provider: 'MangaTaro',
      });
    const images = Array.isArray(payload.images) ? payload.images : [];
    const urls = images
      .map((image) => absoluteUrl(typeof image === 'string' ? image : undefined, this.baseUrl))
      .filter((url): url is string => Boolean(url));
    if (urls.length === 0)
      throw providerError(`MangaTaro: chapter "${id}" has no page images`, {
        kind: 'not-found',
        provider: 'MangaTaro',
      });
    return urls.map((img, index) => ({ page: index + 1, img }));
  };

  /** A search item as a result; undefined when the API sends no usable slug or title. */
  private searchResult(item: ApiSearchItem): IMangaResult | undefined {
    const id = clean(item.slug);
    const title = clean(item.title);
    if (!id || !title || !SLUG_RE.test(id)) return undefined;
    const result: IMangaResult = { id, title };
    const altTitles = altTitlesOf(stringList(item.alt_titles), title);
    if (altTitles) result.altTitles = altTitles;
    const image = absoluteUrl(clean(item.thumbnail), this.baseUrl);
    if (image) result.image = image;
    result.url = absoluteUrl(clean(item.permalink), this.baseUrl) ?? `${this.baseUrl}/manga/${id}`;
    const description = summaryText(clean(item.description));
    if (description) result.description = description;
    const status = toMediaStatus(clean(item.status));
    if (status) result.status = status;
    const authors = uniqueNames(stringList(item.authors));
    if (authors) result.authors = authors;
    const type = clean(item.type)?.toLowerCase();
    if (type) result.type = type;
    return result;
  }

  /** Every chapter of a title from the paged chapter-list API, in reading order. */
  private async fetchChapterList(postId: string, slug: string): Promise<IMangaChapter[]> {
    const rows: ApiChapter[] = [];
    let offset = 0;
    let serverTime: number | undefined;
    for (let request = 0; request < MAX_CHAPTER_REQUESTS; request++) {
      let payload: ChapterListResponse;
      try {
        payload = await this.chaptersPage(postId, offset, serverTime);
      } catch (err) {
        // The token follows the device clock; a device set off by an hour or more gets a 403. Retry
        // once with the server's Date header so the chapter list still loads on such devices.
        const retryTime = request === 0 && serverTime === undefined ? serverTimeFrom(err) : undefined;
        if (retryTime === undefined) throw err;
        serverTime = retryTime;
        payload = await this.chaptersPage(postId, offset, serverTime);
      }
      const page = Array.isArray(payload.chapters) ? (payload.chapters as ApiChapter[]) : undefined;
      if (!page)
        throw providerError(`MangaTaro: the API sent no chapter list for "${slug}"`, {
          kind: 'parse',
          provider: 'MangaTaro',
        });
      rows.push(...page);
      offset += page.length;
      if (!payload.has_more || page.length === 0) break;
    }
    const seen = new Set<string>();
    const chapters: IMangaChapter[] = [];
    for (const entry of rows) {
      const chapter = mapChapter(entry, this.baseUrl);
      if (!chapter || seen.has(chapter.id)) continue;
      seen.add(chapter.id);
      chapters.push(chapter);
    }
    return sortChaptersForReading(chapters);
  }

  /** One page of a title's chapters, oldest first. */
  private async chaptersPage(postId: string, offset: number, timestamp?: number): Promise<ChapterListResponse> {
    const ts = timestamp ?? Math.floor(Date.now() / 1000);
    const token = chapterToken(ts);
    const payload = await this.api<ChapterListResponse>(
      'get',
      `/auth/manga-chapters?manga_id=${postId}&offset=${offset}&limit=${CHAPTERS_PER_REQUEST}&order=ASC&_t=${token}&_ts=${ts}`
    );
    if (payload.success === false)
      throw providerError(`MangaTaro: ${messageOf(payload.message) ?? 'the API refused the chapter list'}`, {
        kind: 'parse',
        provider: 'MangaTaro',
      });
    return payload;
  }

  /** GET a title's HTML page; an unknown slug is a not-found. */
  private async page(slug: string): Promise<string> {
    let data: unknown;
    try {
      const response = await this.ctx.axios.get(`${this.baseUrl}/manga/${encodeURIComponent(slug)}`, {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      data = response?.data;
    } catch (err) {
      if (isProviderError(err)) throw err;
      if (errorStatus(err) === 404)
        throw providerError(`MangaTaro: manga "${slug}" not found (404)`, { provider: 'MangaTaro', cause: err });
      throw siteError(err);
    }
    if (typeof data !== 'string' || !data.trim())
      throw providerError(`MangaTaro: the site sent an empty page for "${slug}"`, {
        kind: 'parse',
        provider: 'MangaTaro',
      });
    return data;
  }

  /** GET or POST a JSON endpoint; failures carry the API's own error message. */
  private async api<T>(method: 'get' | 'post', path: string, body?: unknown): Promise<T> {
    let data: unknown;
    try {
      const url = `${this.baseUrl}${path}`;
      const response =
        method === 'post'
          ? await this.ctx.axios.post(url, body, {
              headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
            })
          : await this.ctx.axios.get(url, { headers: { Accept: 'application/json' } });
      data = response?.data;
    } catch (err) {
      if (isProviderError(err)) throw err;
      throw siteError(err);
    }
    const payload = parseJson(data);
    if (payload === null || typeof payload !== 'object')
      throw providerError('MangaTaro: the API answered with something other than JSON', {
        kind: 'parse',
        provider: 'MangaTaro',
      });
    return payload as T;
  }
}

/** The chapter-list API's token: md5 of the unix time and the token's UTC hour, cut to 16 hex digits. */
const chapterToken = (timestamp: number): string => {
  const hour = new Date(timestamp * 1000).toISOString().slice(0, 13).replace(/[-T:]/g, '');
  return CryptoJS.MD5(`${timestamp}mng_ch_${hour}`).toString().slice(0, 16);
};

/** The timestamp of a failed request's Date header, when it has one. */
const serverTimeFrom = (error: unknown): number | undefined => {
  if (!isProviderError(error) || errorStatus(error) !== 403) return undefined;
  const response = (error.cause as { response?: { headers?: unknown } } | undefined)?.response;
  const headers = response?.headers;
  if (!headers || typeof headers !== 'object') return undefined;
  const getter = (headers as { get?: unknown }).get;
  const raw =
    typeof getter === 'function'
      ? (getter as (name: string) => unknown).call(headers, 'date')
      : ((headers as Record<string, unknown>).date ?? (headers as Record<string, unknown>).Date);
  const date = Array.isArray(raw) ? raw[0] : raw;
  const time = typeof date === 'string' ? Date.parse(date) : NaN;
  return Number.isNaN(time) ? undefined : Math.floor(time / 1000);
};

/** A request failure with the API's message (when it sent one) and status. */
const siteError = (error: unknown): TaggedProviderError => {
  const status = errorStatus(error);
  const body = (error as { response?: { data?: unknown } } | undefined)?.response?.data;
  const message =
    body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string'
      ? (body as { message: string }).message
      : ((error as Error | undefined)?.message ?? String(error));
  return providerError(`MangaTaro: ${message}${status !== undefined ? ` (${status})` : ''}`, {
    provider: 'MangaTaro',
    cause: error,
  });
};

/** A string from the API with whitespace collapsed; undefined when empty or not text. */
const clean = (value: unknown): string | undefined => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed || undefined;
};

/** An API list's string entries. */
const stringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
};

/** An error message from a response body, when it carries one. */
const messageOf = (value: unknown): string | undefined => {
  const text = clean(value);
  return text || undefined;
};

/** A slug from an id, with surrounding slashes removed; undefined when it isn't one. */
const normalizeSlug = (value: string): string | undefined => {
  const slug = value.trim().replace(/^\/+|\/+$/g, '');
  return SLUG_RE.test(slug) ? slug : undefined;
};

/** JSON that arrived as text (an HTML challenge page, or an unparsed body), else the value itself. */
const parseJson = (data: unknown): unknown => {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return undefined;
    }
  }
  return data;
};

/** Alternate names as the page prints them, separated by ` / `. */
const splitAltTitles = (value: string | null | undefined): string[] => (value ?? '').split(/\s+\/\s+/);

/** A title's other names, minus its own and repeats. */
const altTitlesOf = (values: readonly string[], title: string): string[] | undefined => {
  const seen = new Set<string>([title.toLowerCase()]);
  const altTitles: string[] = [];
  for (const value of values) {
    const alt = clean(value);
    if (!alt || seen.has(alt.toLowerCase())) continue;
    seen.add(alt.toLowerCase());
    altTitles.push(alt);
  }
  return altTitles.length > 0 ? altTitles : undefined;
};

/** Trimmed non-empty names without repeats, in order. */
const uniqueNames = (values: readonly string[]): string[] | undefined => {
  const names = uniqueStrings(values);
  return names.length > 0 ? names : undefined;
};

const uniqueStrings = (values: readonly string[]): string[] => {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const value of values) {
    const text = clean(value);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    list.push(text);
  }
  return list;
};

/** Markup (or an entity) that a summary has to be parsed for. */
const HTML_HINT =
  /<\/?(?:a|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|span|strong|sub|sup|u|ul)(?:\s[^>]*)?\s*\/?>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i;

/** A search description as plain text: the API sends text, sometimes with HTML entities (`&quot;`). */
const summaryText = (summary: string | undefined): string | undefined => {
  const text = summary?.trim();
  if (!text) return undefined;
  if (HTML_HINT.test(text)) return plainText(text);
  return (
    text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() || undefined
  );
};

/** One API chapter as the library's chapter; undefined when it has no usable id. */
const mapChapter = (entry: ApiChapter, baseUrl: string): IMangaChapter | undefined => {
  const id = clean(entry.id);
  if (!id || !CHAPTER_ID_RE.test(id)) return undefined;
  const label = clean(entry.chapter);
  const siteTitle = clean(entry.title);
  const number = parseChapterNumber(label) ?? parseChapterNumber(siteTitle);
  const name = siteTitle && !/^n\/a$/i.test(siteTitle) ? siteTitle : undefined;
  const chapter: IMangaChapter = {
    id,
    title: chapterTitle(name, number, label ? `Chapter ${label}` : 'Chapter'),
  };
  if (number !== undefined) chapter.chapterNumber = number;
  const volume = parseVolumeNumber(label) ?? parseVolumeNumber(siteTitle);
  if (volume !== undefined) chapter.volumeNumber = volume;
  const language = clean(entry.language)?.toLowerCase();
  if (language) chapter.language = language;
  const scanlator = clean(entry.group_name);
  if (scanlator) chapter.scanlator = scanlator;
  const url = absoluteUrl(clean(entry.url), baseUrl);
  if (url) chapter.url = url;
  return chapter;
};

/** The registry factory: the source on the context the app's ProviderManager gives it */
export function createMangaTaro(ctx: ProviderContext, customBaseURL?: string) {
  return new MangaTaro(ctx, customBaseURL);
}
