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
import { parseChapterNumber, parseVolumeNumber } from '../../utils/manga';
import { isProviderError, providerError } from '../common/errors';
import { toMediaStatus } from '../common/media-status';
import { emptySearch } from '../common/search';
import { absoluteUrl, chapterTitle, plainText, refererHeaders, toIsoDate } from './shared';

/** The title slug the API's URLs and ids use (`solo-leveling`). */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;

/** The API's search query limit. */
const QUERY_MAX = 200;

/** A marked name as the API lists genres, authors, artists and types. */
type ApiName = {
  name?: string | null;
};

/** A title as the API's search items and detail response describe it. */
type ApiTitle = {
  id?: string | number;
  url?: string | null;
  slug?: string | null;
  name?: string | null;
  alt_names?: ApiName[] | null;
  alt_name?: string | null;
  cover?: string | null;
  summary?: string | null;
  status?: string | null;
  release_date?: string | null;
  genres?: ApiName[] | null;
  authors?: ApiName[] | null;
  artists?: ApiName[] | null;
  type?: ApiName | null;
};

/** A chapter as `GET /titles/<id>/chapters` lists it (newest first by its internal `number`). */
type ApiChapter = {
  url?: string | null;
  name?: string | null;
  slug?: string | null;
  updated_at?: string | null;
  number?: number;
};

type MappedChapter = {
  chapter: IMangaChapter;
  number?: number;
};

/**
 * Comizy (comizy.io), a manga and manhwa reader. Its Next.js front end reads a public JSON API on
 * `api.comizy.io`. Ids are the site's title slug (`solo-leveling`) and `<slug>/<chapter slug>` for
 * chapters (`solo-leveling/chapter-202`, `solo-leveling/vol-2-chapter-121`).
 */
export class Comizy extends MangaParser {
  override readonly name = 'Comizy';
  protected override baseUrl = 'https://comizy.io';
  protected override logo = 'https://comizy.io/static/sites/comizy/icons/favicon.ico';
  protected override classPath = 'MANGA.Comizy';
  override capabilities: ProviderCapabilities = {};

  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor(
    private readonly ctx: ProviderContext = createProviderContext(),
    customBaseURL?: string
  ) {
    super();
    this.baseUrl = ctx.createCustomBaseUrl('https://comizy.io', customBaseURL).replace(/\/+$/, '');
  }

  /** @param page page number (default: 1), 20 results per page */
  override search = async (query: string, page: number = 1): Promise<ISearch<IMangaResult>> => {
    const currentPage = Math.max(1, Math.floor(page) || 1);
    const text = query.trim().slice(0, QUERY_MAX);
    if (!text) return emptySearch(currentPage);
    const payload = await this.api<{
      data?: {
        items?: ApiTitle[] | null;
        pagination?: { total?: number; has_next?: boolean };
      };
    }>(`/titles/search?q=${encodeURIComponent(text)}&page=${currentPage}`);
    const data = payload.data;
    if (!data || !Array.isArray(data.items))
      throw providerError('Comizy: the API sent no search results', { kind: 'parse', provider: 'Comizy' });
    const results = data.items
      .filter((item): item is ApiTitle => Boolean(item?.slug?.trim() && item?.name?.trim()))
      .map((item) => this.toResult(item));
    const search: ISearch<IMangaResult> = {
      currentPage,
      hasNextPage: Boolean(data.pagination?.has_next),
      results,
    };
    if (typeof data.pagination?.total === 'number') search.totalResults = data.pagination.total;
    return search;
  };

  /** @param mangaId title slug from `search` (`solo-leveling`) */
  override fetchMangaInfo = async (mangaId: string): Promise<IMangaInfo> => {
    const requested = normalizeSlug(mangaId);
    if (!requested)
      throw providerError(`Comizy: invalid manga id "${mangaId}"`, { kind: 'not-found', provider: 'Comizy' });
    const detail = await this.api<{ data?: { title?: ApiTitle } }>(
      `/titles/by-slug/${encodeURIComponent(requested)}?include=details`
    );
    const title = detail?.data?.title;
    if (!title?.slug?.trim() || !title.name?.trim())
      throw providerError(`Comizy: the API sent no title for "${mangaId}"`, { kind: 'not-found', provider: 'Comizy' });
    const titleId = title.id;
    if (titleId === undefined || titleId === null || !String(titleId).trim())
      throw providerError(`Comizy: the title for "${mangaId}" has no id`, { kind: 'parse', provider: 'Comizy' });
    const list = await this.api<{ data?: { chapters?: ApiChapter[] | null } }>(
      `/titles/${encodeURIComponent(String(titleId))}/chapters`
    );
    const rawChapters = list?.data?.chapters;
    if (!Array.isArray(rawChapters))
      throw providerError(`Comizy: the API sent no chapter list for "${mangaId}"`, {
        kind: 'parse',
        provider: 'Comizy',
      });
    const info: IMangaInfo = this.toResult(title);
    info.chapters = readingOrder(rawChapters, info.id, this.baseUrl);
    return info;
  };

  /** @param chapterId chapter id from `fetchMangaInfo` (`<title slug>/<chapter slug>`) */
  override fetchChapterPages = async (chapterId: string): Promise<IMangaChapterPage[]> => {
    const parts = chapterId
      .trim()
      .replace(/^\/+|\/+$/g, '')
      .split('/');
    const [titleSlug, chapterSlug] = parts;
    if (parts.length !== 2 || !titleSlug || !chapterSlug || !SLUG_RE.test(titleSlug) || !SLUG_RE.test(chapterSlug))
      throw providerError(`Comizy: invalid chapter id "${chapterId}"`, { kind: 'not-found', provider: 'Comizy' });
    const payload = await this.api<{ data?: { chapter?: { images?: unknown } | null } }>(
      `/titles/by-slug/${encodeURIComponent(titleSlug)}/chapters/${encodeURIComponent(chapterSlug)}?include=details`
    );
    const chapter = payload?.data?.chapter;
    if (!chapter)
      throw providerError(`Comizy: the API sent no chapter for "${chapterId}"`, {
        kind: 'not-found',
        provider: 'Comizy',
      });
    const urls = (Array.isArray(chapter.images) ? chapter.images : [])
      .map((image) => absoluteUrl(typeof image === 'string' ? image : undefined, this.baseUrl))
      .filter((url): url is string => Boolean(url));
    if (urls.length === 0)
      throw providerError('Comizy: chapter has no pages', { kind: 'not-found', provider: 'Comizy' });
    // The page CDN refuses requests without the site as Referer; covers don't need it.
    const headerForImage = refererHeaders(this.baseUrl);
    return urls.map((img, index) => ({ page: index + 1, img, headerForImage }));
  };

  /** The JSON API on the `api.` subdomain of the site's base URL. */
  private get apiUrl(): string {
    return this.baseUrl.replace(/^(https?:\/\/)/, '$1api.');
  }

  /** GET a path of the JSON API; failures carry the API's own error message. */
  private async api<T>(path: string): Promise<T> {
    try {
      const { data } = await this.ctx.axios.get(`${this.apiUrl}${path}`, {
        headers: { Accept: 'application/json' },
      });
      const payload = parseJson(data);
      if (payload === null || typeof payload !== 'object')
        throw providerError('Comizy: the API answered with something other than JSON', {
          kind: 'parse',
          provider: 'Comizy',
        });
      return payload as T;
    } catch (err) {
      if (isProviderError(err)) throw err;
      const response = (err as { response?: { status?: number; data?: { message?: unknown } } }).response;
      const reason =
        typeof response?.data?.message === 'string'
          ? response.data.message
          : ((err as Error | undefined)?.message ?? String(err));
      throw providerError(`Comizy: ${reason}${response?.status ? ` (${response.status})` : ''}`, {
        provider: 'Comizy',
        cause: err,
      });
    }
  }

  /** The fields search and info share. */
  private toResult(source: ApiTitle): IMangaResult {
    const id = source.slug?.trim() ?? '';
    const title = source.name?.trim() ?? '';
    const result: IMangaResult = { id, title };
    const altTitles = altTitlesOf(source, title);
    if (altTitles) result.altTitles = altTitles;
    const image = absoluteUrl(source.cover, this.baseUrl);
    if (image) result.image = image;
    const url = absoluteUrl(source.url, this.baseUrl) ?? (id ? `${this.baseUrl}/${id}` : undefined);
    if (url) result.url = url;
    const description = summaryText(source.summary);
    if (description) result.description = description;
    const status = toMediaStatus(source.status);
    if (status) result.status = status;
    const release = source.release_date?.trim();
    if (release) result.releaseDate = /^\d{4}$/.test(release) ? Number(release) : release;
    const genres = names(source.genres);
    if (genres) result.genres = genres;
    const authors = names(source.authors);
    if (authors) result.authors = authors;
    const artists = names(source.artists);
    if (artists) result.artists = artists;
    const type = source.type?.name?.trim();
    if (type) result.type = type;
    return result;
  }
}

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

/** The non-empty trimmed names of an API list (`[{ name: 'Action' }, …]`), without repeats. */
const names = (list: ApiName[] | null | undefined): string[] | undefined => {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const item of list ?? []) {
    const name = item?.name?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    values.push(name);
  }
  return values.length > 0 ? values : undefined;
};

/** A title's other names, minus its own (`alt_names` plus the API's single `alt_name`). */
const altTitlesOf = (source: ApiTitle, title: string): string[] | undefined => {
  const seen = new Set<string>([title]);
  const altTitles: string[] = [];
  for (const alt of source.alt_names ?? []) {
    const value = alt?.name?.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    altTitles.push(value);
  }
  const single = source.alt_name?.trim();
  if (single && !seen.has(single)) altTitles.push(single);
  return altTitles.length > 0 ? altTitles : undefined;
};

/** Markup (or an entity) that a summary has to be parsed for. */
const HTML_HINT =
  /<\/?(?:a|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|span|strong|sub|sup|u|ul)(?:\s[^>]*)?\s*\/?>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i;

/**
 * A summary as plain text. The API sends them as text, some naming sites in markdown links like
 * `[<Pocket Comics>](…)`, so only a summary that carries markup is parsed (which would eat those
 * names).
 */
const summaryText = (summary: string | null | undefined): string | undefined => {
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

/** One API chapter as the library's chapter; undefined when it has no slug. */
const mapChapter = (entry: ApiChapter, titleSlug: string, baseUrl: string): MappedChapter | undefined => {
  const slug = entry.slug?.trim();
  if (!slug) return undefined;
  const number = parseChapterNumber(entry.name) ?? parseChapterNumber(slug);
  const chapter: IMangaChapter = {
    id: `${titleSlug}/${slug}`,
    title: chapterTitle(entry.name, number, slug),
  };
  if (number !== undefined) chapter.chapterNumber = number;
  const volume = parseVolumeNumber(entry.name) ?? parseVolumeNumber(slug);
  if (volume !== undefined) chapter.volumeNumber = volume;
  const releaseDate = toIsoDate(entry.updated_at);
  if (releaseDate) chapter.releaseDate = releaseDate;
  chapter.url = absoluteUrl(entry.url, baseUrl) ?? `${baseUrl}/${titleSlug}/${slug}`;
  return { chapter, number };
};

/**
 * Chapters in reading order. The API lists them newest first by an internal number that puts some
 * older-volume chapters out of chapter order, and mixes unnumbered notices among them, so a plain
 * sort leaves notices blocking the list: numbered chapters sort by their number, and an unnumbered
 * one stays after the numbered chapter listed before it (Solo Leveling's notices after Chapter
 * 200.5 sit before Chapter 201).
 */
const readingOrder = (apiChapters: readonly ApiChapter[], titleSlug: string, baseUrl: string): IMangaChapter[] => {
  const seen = new Set<string>();
  const newestFirst: MappedChapter[] = [];
  for (const entry of apiChapters) {
    const mapped = mapChapter(entry, titleSlug, baseUrl);
    if (!mapped || seen.has(mapped.chapter.id)) continue;
    seen.add(mapped.chapter.id);
    newestFirst.push(mapped);
  }
  // Reversed, the API's list runs from the first chapter's internal number up.
  const ascending = newestFirst.reverse();
  const byVolume = ascending.every((item) => typeof item.chapter.volumeNumber === 'number');
  let previous: number | undefined;
  const keyed = ascending.map((item, index) => {
    const anchor = item.number ?? previous ?? Number.NEGATIVE_INFINITY;
    if (item.number !== undefined) previous = item.number;
    return { ...item, anchor, index };
  });
  keyed.sort((a, b) => {
    if (byVolume) {
      const volumes = a.chapter.volumeNumber! - b.chapter.volumeNumber!;
      if (volumes !== 0) return volumes;
    }
    if (a.anchor !== b.anchor) return a.anchor < b.anchor ? -1 : 1;
    return a.index - b.index;
  });
  return keyed.map((item) => item.chapter);
};

/** The registry factory: the source on the context the app's ProviderManager gives it */
export function createComizy(ctx: ProviderContext, customBaseURL?: string) {
  return new Comizy(ctx, customBaseURL);
}
