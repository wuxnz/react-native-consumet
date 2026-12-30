import type { CheerioAPI } from 'cheerio';
import {
  type IEpisodeServer,
  type IMovieInfo,
  type IMovieResult,
  type ISearch,
  type ISource,
  type ProviderConfig,
  type ProviderContext,
  type TvType,
} from '../../../models';
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';
import { resolveWithWebView } from '../../common/web-view';

// soap2dayhd.net (and its mirrors). Its catalogue is a plain JSON API, but its player resolves the
// stream only in a browser: an in-page script builds a ployan.live embed URL (AES-GCM keyed on the
// viewer's Cloudflare region) whose player then fetches the HLS. Reproducing that outside a browser
// isn't practical, so sources are captured with the app's hidden WebView (resolveWithWebView): load
// the film page, click play, and take the `.m3u8` the player fetches. That needs the native
// getStreamWithWebView (Android; iOS pending), so playback runs only in the app.
//
// Movies only for now: the site keeps each season of a show as its own `-season-N-` film entry with
// its own in-page episode picker, which is left for a later version.

/** A `/searching` result (only the fields read here); `d` is `m` for a movie, `t` for a series. */
interface SiteResult {
  t?: string;
  s?: string;
  d?: string;
  y?: number;
}

/** A media id: `movie/<slug>`, the site's own film path segment (`movie/inception-2756`). */
const MEDIA_ID = /^movie\/([a-z0-9-]+)$/i;

export function createSoap2day(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, enums, createCustomBaseUrl, USER_AGENT } = ctx;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://soap2dayhd.net', customBaseURL);

  const config: ProviderConfig = {
    name: 'Soap2day',
    languages: 'en',
    classPath: 'MOVIES.Soap2day',
    logo: `${baseUrl}/icon/favicon-32x32.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set<TvType>([TvTypeEnum.MOVIE]);

  const pageHeaders = { 'User-Agent': USER_AGENT, 'Referer': `${baseUrl}/` };
  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  const filmUrl = (slug: string): string => `${baseUrl}/film/${slug}/`;

  /**
   * @param query the title to look for
   * @param page counts from 1; `/searching` answers one page, so later pages are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const wanted = query.trim();
    if (!wanted || page > 1) return emptySearch(page);
    const { data } = await axios.get(`${baseUrl}/searching?q=${encodeURIComponent(wanted)}&limit=48&offset=0`, {
      headers: { ...pageHeaders, 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    const list: SiteResult[] = Array.isArray(data?.data) ? data.data : [];
    const results: IMovieResult[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      // Movies only (`d: 'm'`); the site's series entries need their own episode handling.
      if (item.d !== 'm') continue;
      const slug = text(item.s);
      const title = text(item.t);
      if (!slug || !title) continue;
      const id = `movie/${slug}`;
      if (seen.has(id)) continue;
      seen.add(id);
      results.push({
        id,
        title,
        url: filmUrl(slug),
        type: TvTypeEnum.MOVIE,
        releaseDate: typeof item.y === 'number' ? String(item.y) : undefined,
      });
    }
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, results };
  };

  const parseId = (mediaId: string): string => {
    const match = MEDIA_ID.exec(text(mediaId));
    if (!match) {
      throw providerError(`[Soap2day] Not a media id: ${mediaId} (expected movie/<slug>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return match[1]!;
  };

  /** The page's title, poster and synopsis for the fields a card doesn't carry. */
  const metadataOf = ($: CheerioAPI, slug: string) => ({
    title:
      text($('meta[property="og:title"]').attr('content'))
        .replace(/^\s*Watch\s+/i, '')
        .replace(/\s+(?:in \d+p\s+)?on Soap2day.*$/i, '') || slug.replace(/-\d+$/, '').replace(/-/g, ' '),
    image: $('meta[property="og:image"]').attr('content') || undefined,
    description: text($('meta[property="og:description"]').attr('content')) || undefined,
  });

  /** @param mediaId a search result's id (`movie/<slug>`) */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    const slug = parseId(mediaId);
    const url = filmUrl(slug);
    const $ = load(String((await axios.get(url, { headers: pageHeaders })).data));
    const meta = metadataOf($, slug);
    return {
      id: mediaId,
      title: meta.title,
      url,
      image: meta.image,
      description: meta.description,
      type: TvTypeEnum.MOVIE,
      episodes: [{ id: mediaId, title: meta.title, url, number: 1 }],
    };
  };

  /** @param episodeId an episode id from fetchMediaInfo (a movie's is its media id) */
  const fetchEpisodeServers = async (episodeId: string): Promise<IEpisodeServer[]> => [
    { name: 'soap2day-ployan', url: filmUrl(parseId(episodeId)), label: 'Soap2day' },
  ];

  /**
   * @param episodeId an episode id from fetchMediaInfo
   * The film page is opened in the hidden WebView and its player's `.m3u8` is captured; the stream
   * plays with the ployan referer its CDN expects.
   */
  const fetchEpisodeSources = async (episodeId: string): Promise<ISource> =>
    resolveWithWebView(ctx, filmUrl(parseId(episodeId)), {
      match: '\\.m3u8',
      clickSelector: '#play-btn',
      referer: 'https://ployan.live/',
    });

  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type Soap2dayProviderInstance = ReturnType<typeof createSoap2day>;
