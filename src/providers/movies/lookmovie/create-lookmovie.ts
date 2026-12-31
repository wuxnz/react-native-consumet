import {
  type IEpisodeServer,
  type IMovieEpisode,
  type IMovieInfo,
  type IMovieResult,
  type ISearch,
  type ISource,
  type ISubtitle,
  type IVideo,
  type ProviderConfig,
  type ProviderContext,
  type TvType,
} from '../../../models';
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';

// LookMovie (lookmovie2.to) is a Vue SPA with a plain JSON API on lmscript.xyz; the public site host only
// serves the app shell. Everything — search, info, episodes and the stream manifests — comes from
// https://lmscript.xyz/v2/..., and the streams are tokenised HLS on nginx file hosts (srvNNN.aeroyce.cfd)
// with open CORS, no Referer and no Cloudflare gate, so the native player fetches them directly with no
// WebView. The site's Turnstile/reCAPTCHA sits only on its contact and subtitle-report forms, not the
// stream path. The API host is the stable address (the public site domain rotates), so baseUrl is it.

interface LmImage {
  [width: string]: string; // "w100".."w780" -> "//lmscript.xyz/images/..webp"
}
interface LmItem {
  id: number;
  slug: string;
  title: string;
  year?: number;
  description?: string;
  poster?: LmImage;
  backdrop?: LmImage;
  imdb_rating?: number;
}
interface LmMeta {
  totalCount: number;
  pageCount: number;
  currentPage: number;
  perPage: number;
}
interface LmSubtitle {
  language?: string;
  iso_code?: string;
  url: string;
}
interface LmEpisode {
  id: number;
  season: number;
  episode: number;
  title?: string;
}
interface LmView extends LmItem {
  streams?: Record<string, string>;
  subtitles?: LmSubtitle[];
  episodes?: LmEpisode[];
}

const PAGE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const MOVIE_PREFIX = 'movie/';
const TV_PREFIX = 'tv/';

/** A protocol-relative image/caption URL as the API serves it ("//lmscript.xyz/..") to an https URL. */
const https = (url: string | undefined): string | undefined =>
  url ? (url.startsWith('//') ? `https:${url}` : url) : undefined;

/** The widest image the API offers (poster/backdrop are width-keyed objects). */
const widest = (img?: LmImage): string | undefined => {
  if (!img) return undefined;
  const keys = Object.keys(img)
    .filter((k) => /^w\d+$/.test(k))
    .sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  return https(img[keys[0] ?? '']);
};

/** The leading number of a stream-quality key ("1080p" -> 1080), for ranking best-first. */
const qualityRank = (q: string): number => Number(/(\d{3,4})/.exec(q)?.[1] ?? 0);

export function createLookMovie(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl } = ctx;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://lmscript.xyz', customBaseURL);

  const config: ProviderConfig = {
    name: 'LookMovie',
    languages: 'en',
    classPath: 'MOVIES.LookMovie',
    logo: 'https://www.lookmovie2.to/favicon.ico',
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set<TvType>([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  const apiHeaders = { 'User-Agent': PAGE_UA, 'Referer': 'https://www.lookmovie2.to/', 'Accept': 'application/json' };

  const get = async <T>(path: string): Promise<T> => {
    try {
      const { data } = await axios.get(`${baseUrl}${path}`, { headers: apiHeaders });
      return data as T;
    } catch (cause) {
      throw providerError(`[LookMovie] request failed: ${path}`, { provider: config.name, cause });
    }
  };

  const toResult = (item: LmItem, type: TvType): IMovieResult => ({
    id: `${type === TvTypeEnum.MOVIE ? MOVIE_PREFIX : TV_PREFIX}${item.slug}`,
    title: item.title,
    url: `https://www.lookmovie2.to/${type === TvTypeEnum.MOVIE ? 'movies' : 'shows'}/view/${item.slug}`,
    image: widest(item.poster) ?? widest(item.backdrop),
    releaseDate: item.year ? String(item.year) : undefined,
    type,
  });

  /**
   * @param query the title to look for
   * @param page counts from 1; movies and shows are searched together, so a page holds up to ~40 hits
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const q = query.trim();
    if (!q) return emptySearch(page);
    const q4 = encodeURIComponent(q);
    const [movies, shows] = await Promise.all([
      get<{ items: LmItem[]; _meta: LmMeta }>(`/v2/movies/search?q=${q4}&page=${page}`),
      get<{ items: LmItem[]; _meta: LmMeta }>(`/v2/shows/search?q=${q4}&page=${page}`),
    ]);
    const results: IMovieResult[] = [
      ...(movies.items ?? []).map((m) => toResult(m, TvTypeEnum.MOVIE)),
      ...(shows.items ?? []).map((s) => toResult(s, TvTypeEnum.TVSERIES)),
    ];
    if (!results.length) return emptySearch(page);
    const hasNextPage =
      (movies._meta?.currentPage ?? page) < (movies._meta?.pageCount ?? page) ||
      (shows._meta?.currentPage ?? page) < (shows._meta?.pageCount ?? page);
    return { currentPage: page, hasNextPage, results };
  };

  /** @param mediaId a search result's id (`movie/<slug>` or `tv/<slug>`) */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    if (mediaId.startsWith(MOVIE_PREFIX)) {
      const slug = mediaId.slice(MOVIE_PREFIX.length);
      const movie = await get<LmView>(`/v2/movies/view?slug=${encodeURIComponent(slug)}`);
      return {
        id: mediaId,
        title: movie.title,
        url: `https://www.lookmovie2.to/movies/view/${slug}`,
        image: widest(movie.poster) ?? widest(movie.backdrop),
        description: movie.description,
        releaseDate: movie.year ? String(movie.year) : undefined,
        type: TvTypeEnum.MOVIE,
        episodes: [
          { id: mediaId, title: movie.title, number: 1, url: `https://www.lookmovie2.to/movies/view/${slug}` },
        ],
      };
    }
    if (!mediaId.startsWith(TV_PREFIX)) {
      throw providerError(`[LookMovie] Not a media id: ${mediaId}`, { kind: 'not-found', provider: config.name });
    }
    const slug = mediaId.slice(TV_PREFIX.length);
    const show = await get<LmView>(`/v2/shows/view?slug=${encodeURIComponent(slug)}&expand=episodes`);
    const episodes: IMovieEpisode[] = (show.episodes ?? [])
      .map((e) => ({
        id: `${TV_PREFIX}${slug}$${e.id}`,
        season: e.season,
        number: e.episode,
        title: e.title || `Episode ${e.episode}`,
        url: `https://www.lookmovie2.to/shows/view/${slug}`,
      }))
      .sort((a, b) => a.season! - b.season! || a.number! - b.number!);
    return {
      id: mediaId,
      title: show.title,
      url: `https://www.lookmovie2.to/shows/view/${slug}`,
      image: widest(show.poster) ?? widest(show.backdrop),
      description: show.description,
      releaseDate: show.year ? String(show.year) : undefined,
      type: TvTypeEnum.TVSERIES,
      episodes,
    };
  };

  const fetchEpisodeServers = async (): Promise<IEpisodeServer[]> => [
    { name: 'lookmovie-direct', url: baseUrl, label: 'LookMovie' },
  ];

  const toSource = (view: LmView): ISource => {
    const streams = view.streams ?? {};
    const sources: IVideo[] = Object.entries(streams)
      .filter(([, url]) => !!url)
      .sort(([a], [b]) => qualityRank(b) - qualityRank(a))
      .map(([quality, url]) => ({ url, quality, isM3U8: true }));
    if (!sources.length) {
      throw providerError('[LookMovie] no stream in the response', { kind: 'not-found', provider: config.name });
    }
    const subtitles: ISubtitle[] = (view.subtitles ?? [])
      .map((s) => ({ url: https(s.url) ?? '', lang: s.language || s.iso_code || 'Unknown' }))
      .filter((s) => !!s.url);
    return {
      sources,
      subtitles: subtitles.length ? subtitles : undefined,
      // The HLS hosts (srvNNN.aeroyce.cfd) answer bare requests with open CORS; a UA is enough.
      headers: { 'User-Agent': PAGE_UA },
    };
  };

  /**
   * @param episodeId an episode id from fetchMediaInfo (`movie/<slug>` or `tv/<slug>$<episodeId>`)
   * Returns the per-quality HLS the API hands back directly — there is no second resolve step.
   */
  const fetchEpisodeSources = async (episodeId: string): Promise<ISource> => {
    if (episodeId.startsWith(MOVIE_PREFIX)) {
      const slug = episodeId.slice(MOVIE_PREFIX.length);
      const movie = await get<LmView>(`/v2/movies/view?slug=${encodeURIComponent(slug)}&expand=streams,subtitles`);
      return toSource(movie);
    }
    const marker = episodeId.indexOf('$');
    if (!episodeId.startsWith(TV_PREFIX) || marker === -1) {
      throw providerError(`[LookMovie] Not an episode id: ${episodeId}`, { kind: 'not-found', provider: config.name });
    }
    const numericId = episodeId.slice(marker + 1);
    const episode = await get<LmView>(`/v2/episodes/view?id=${encodeURIComponent(numericId)}&expand=streams,subtitles`);
    return toSource(episode);
  };

  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type LookMovieProviderInstance = ReturnType<typeof createLookMovie>;
