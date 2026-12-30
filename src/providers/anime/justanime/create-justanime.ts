import {
  MediaFormat,
  type FuzzyDate,
  type IAnimeEpisode,
  type IAnimeInfo,
  type IAnimeResult,
  type IEpisodeServer,
  type Intro,
  type ISearch,
  type ISource,
  type ISubtitle,
  type IVideo,
  type ProviderCapabilities,
  type ProviderConfig,
  type ProviderContext,
  type SubOrDub,
  type Trailer,
} from '../../../models';
import { finalUrl } from '../../../extractors/file-hosts';
import { mapLimit } from '../../common/concurrency';
import { errorStatus, providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { emptySearch } from '../../common/search';
import { serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// justanime.to, an AniList-backed catalog with a JSON API at core.justanime.to. The API checks the
// request's Origin (https://justanime.to or https://www.justanime.to), so every call names the site;
// no sign-in and no captcha.
// - search: /search?query=<query>&page=N, 24 results a page.
// - info: /anime/<AniList id>, with a title id that is that AniList id, and its episodes from
//   /anime/<id>/episodes?page=N, 100 a page.
// - servers: /watch/<id>/episode/<n>/servers lists each physical server and the audio it has (sub,
//   dub, hindi). A server entry in the app is one physical server and one audio.
// - sources: /watch/<id>/episode/<n>/<server> names the stream, its subtitles and its headers. Most
//   servers stream their own HLS master; gigi (animegg) gives MP4 files that redirect to vidcache.
//   The per-track headers must reach the CDN.

type SiteTitle = {
  english?: string | null;
  romaji?: string | null;
  native?: string | null;
};

type SiteSearchItem = {
  id?: number | null;
  title?: SiteTitle | null;
  cover?: string | null;
  episodes?: number | null;
  type?: string | null;
  year?: number | null;
};

type SitePageInfo = {
  total?: number | null;
  currentPage?: number | null;
  lastPage?: number | null;
  hasNextPage?: boolean | null;
  perPage?: number | null;
};

type SiteSearchResponse = {
  results?: SiteSearchItem[] | null;
  pageInfo?: SitePageInfo | null;
};

type SiteFuzzyDate = {
  year?: number | null;
  month?: number | null;
  day?: number | null;
};

type SiteCoverImage = {
  extraLarge?: string | null;
  large?: string | null;
  medium?: string | null;
};

type SiteTrailer = {
  id?: string | null;
  site?: string | null;
  thumbnail?: string | null;
};

type SiteRelation = {
  relationType?: string | null;
  node?: {
    id?: number | null;
    format?: string | null;
    title?: SiteTitle | null;
    coverImage?: string | null;
    startDate?: SiteFuzzyDate | null;
  } | null;
};

type SiteRecommendation = {
  id?: number | null;
  type?: string | null;
  year?: number | null;
  cover?: string | null;
  title?: SiteTitle | null;
  episodes?: number | null;
};

type SiteNextAiringEpisode = {
  episode?: number | null;
  airingAt?: number | null;
};

type SiteAnime = {
  id?: number | null;
  title?: SiteTitle | null;
  synonyms?: string[] | null;
  description?: string | null;
  coverImage?: SiteCoverImage | null;
  bannerImage?: string | null;
  format?: string | null;
  status?: string | null;
  episodes?: number | null;
  idMal?: number | null;
  duration?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  genres?: string[] | null;
  trailer?: SiteTrailer | null;
  startDate?: SiteFuzzyDate | null;
  endDate?: SiteFuzzyDate | null;
  isAdult?: boolean | null;
  nextAiringEpisode?: SiteNextAiringEpisode | null;
  relations?: SiteRelation[] | null;
  recommendations?: SiteRecommendation[] | null;
};

type SiteAnimeResponse = {
  data?: SiteAnime | null;
};

type SiteEpisode = {
  number?: number | null;
  title?: string | null;
  image?: string | null;
  description?: string | null;
  airDate?: string | null;
};

type SiteEpisodePage = {
  currentPage?: number | null;
  totalPages?: number | null;
  totalEpisodes?: number | null;
  totalResults?: number | null;
  hasNextPage?: boolean | null;
  episodesPerPage?: number | null;
  episodes?: SiteEpisode[] | null;
};

type SiteServerFlags = {
  servers?: Record<string, Record<string, unknown> | null> | null;
};

type SiteServerCatalogEntry = {
  id: string;
  name: string;
};

type SiteWatchResponse = {
  [audio: string]: unknown;
};

/** A physical server and audio an episode has, with the names the app reads. */
type ServerEntry = IEpisodeServer & {
  serverId: string;
  audio: string;
};

/** A title id: the AniList id the site uses. */
const TITLE_ID = /^[1-9]\d{0,9}$/;
/** An episode id: `<AniList id>/<episode number>`. */
const EPISODE_ID = /^([1-9]\d{0,9})\/([1-9]\d{0,4})$/;
/** The audio kinds the API knows, in the order its server list offers them. */
const AUDIO_ORDER = ['sub', 'dub', 'hindi'];
const AUDIO_LABELS: Record<string, string> = { sub: 'Sub', dub: 'Dub', hindi: 'Hindi' };
/** The formats a relation or recommendation must have to be listed as anime. */
const FORMATS: Record<string, MediaFormat> = {
  TV: MediaFormat.TV,
  TV_SHORT: MediaFormat.TV_SHORT,
  TV_SPECIAL: MediaFormat.TV_SPECIAL,
  MOVIE: MediaFormat.MOVIE,
  SPECIAL: MediaFormat.SPECIAL,
  OVA: MediaFormat.OVA,
  ONA: MediaFormat.ONA,
  MUSIC: MediaFormat.MUSIC,
};
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
/** Episode titles the site writes when it has none (`Episode 1`). */
const PLACEHOLDER_TITLE = /^episode\s+\d+$/i;
/** The most episode pages fetched at once. */
const PAGE_CONCURRENCY = 4;
/** The API's episode page size: 100. */
const EPISODES_PER_PAGE = 100;

/** An episode's server availability, keyed by API base and episode. */
const serverFlags = ttlCache<SiteServerFlags>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (value) => !!value.servers,
});

/** One server's streams for an episode, keyed by API base, episode and server. */
const watchTracks = ttlCache<SiteWatchResponse>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (value) => Object.keys(value).some((key) => key !== 'exp' && !!value[key]),
});

/** The site's server catalog, in the order the site lists them. */
const serverCatalog = ttlCache<SiteServerCatalogEntry[]>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 8,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

const stripWhitespace = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, '') : '');

/** Plain text from a field that may carry HTML (AniList descriptions) with its entities decoded. */
const plain = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const stripped = value
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, body: string) => {
      const lower = body.toLowerCase();
      if (lower.startsWith('#x')) {
        const code = parseInt(lower.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      if (lower.startsWith('#')) {
        const code = parseInt(lower.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return NAMED_ENTITIES[lower] ?? entity;
    });
  return text(stripped);
};

/** The site's slug helper (`p1`): lowercase, spaces to dashes, punctuation dropped. */
const slugify = (title: string): string => {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'unknown';
};

const toFormat = (value: unknown): MediaFormat | undefined => FORMATS[text(value).toUpperCase()];

const toFuzzyDate = (value: unknown): FuzzyDate | undefined => {
  if (!isRecord(value)) return undefined;
  const date: FuzzyDate = {};
  for (const part of ['year', 'month', 'day'] as const) {
    const number = value[part];
    if (typeof number === 'number' && Number.isFinite(number) && number > 0) date[part] = number;
  }
  return Object.keys(date).length ? date : undefined;
};

const toTrailer = (value: unknown): Trailer | undefined => {
  if (!isRecord(value)) return undefined;
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  if (!id) return undefined;
  const site = text(value.site) || 'youtube';
  const thumbnail = stripWhitespace(value.thumbnail) || undefined;
  const url = site.toLowerCase() === 'youtube' ? `https://www.youtube.com/watch?v=${id}` : undefined;
  return {
    id,
    site,
    ...(thumbnail ? { thumbnail } : {}),
    ...(url ? { url } : {}),
  };
};

const toNextAiring = (value: unknown, nowSeconds: number) => {
  if (!isRecord(value)) return undefined;
  const { episode, airingAt } = value;
  if (typeof episode !== 'number' || !Number.isFinite(episode) || episode <= 0) return undefined;
  if (typeof airingAt !== 'number' || !Number.isFinite(airingAt) || airingAt <= 0) return undefined;
  return {
    episode,
    airingTime: airingAt,
    timeUntilAiring: Math.max(0, Math.floor(airingAt - nowSeconds)),
  };
};

const toIntro = (value: unknown): Intro | undefined => {
  if (!isRecord(value)) return undefined;
  const { start, end } = value;
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) return undefined;
  if (typeof end !== 'number' || !Number.isFinite(end) || end <= start) return undefined;
  return { start, end };
};

const qualityRank = (quality: string): number => {
  const match = /\b(\d{3,4})p\b/i.exec(quality);
  return match ? Number(match[1]) : 0;
};

const capitalize = (value: string): string => {
  const word = text(value);
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
};

const audioOrder = (flags: Record<string, unknown>): string[] => {
  const keys = Object.keys(flags);
  return [...AUDIO_ORDER.filter((audio) => keys.includes(audio)), ...keys.filter((audio) => !AUDIO_ORDER.includes(audio))];
};

/** The headers of a track, keeping only the string values it names. */
const headersOf = (value: unknown): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (!isRecord(value)) return headers;
  for (const [name, header] of Object.entries(value)) {
    if (typeof header === 'string' && header.trim()) headers[name] = header;
  }
  return headers;
};

/** The subtitles a track lists, skipping its seek-bar thumbnails and duplicate files. */
const subtitlesOf = (value: unknown): ISubtitle[] => {
  const subtitles: ISubtitle[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(value)) return subtitles;
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    if (text(entry.kind).toLowerCase() === 'thumbnails') continue;
    const url = text(entry.file);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    subtitles.push({ lang: text(entry.label) || 'und', url });
  }
  return subtitles;
};

export function createJustAnime(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://justanime.to', customBaseURL).replace(/\/+$/, '');
  const siteOrigin = /^https?:\/\/[^/]+/i.exec(baseUrl)?.[0] ?? baseUrl;
  const apiBase = `${siteOrigin.replace(/^(https?:\/\/)(?:www\.)?/i, '$1core.')}/api`;

  const config: ProviderConfig = {
    name: 'JustAnime',
    languages: 'en',
    classPath: 'ANIME.JustAnime',
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // Every physical server and audio combination is a server entry of its own.
    isDubAvailableSeparately: true,
  };

  const apiHeaders = {
    'User-Agent': USER_AGENT,
    'Accept': 'application/json',
    'Origin': siteOrigin,
    'Referer': `${baseUrl}/`,
  };

  const notFound = (message: string) =>
    providerError(`[JustAnime] ${message}`, { kind: 'not-found', provider: config.name });
  const parseError = (message: string) =>
    providerError(`[JustAnime] ${message}`, { kind: 'parse', provider: config.name });

  const apiGet = async (
    path: string,
    failure: string,
    params?: Record<string, string | number>
  ): Promise<unknown> => {
    try {
      const { data } = await axios.get(`${apiBase}${path}`, {
        headers: apiHeaders,
        ...(params ? { params } : {}),
      });
      return data;
    } catch (error) {
      throw providerError(`[JustAnime] ${failure}`, { provider: config.name, cause: error });
    }
  };

  const parseTitleId = (id: string): string => {
    const value = text(String(id));
    if (!TITLE_ID.test(value)) {
      throw notFound(`Not a title id: ${id} (expected an AniList id)`);
    }
    return value;
  };

  const parseEpisodeId = (episodeId: string) => {
    const match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw notFound(`Not an episode id: ${episodeId} (expected <anime id>/<episode number>)`);
    }
    return { animeId: match[1]!, episode: Number(match[2]!) };
  };

  /** @param query the title to look for */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    const wanted = text(query);
    const currentPage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    if (!wanted) return emptySearch(currentPage);

    const data = await apiGet('/search', `Couldn't search for "${wanted}"`, { query: wanted, page: currentPage });
    if (!isRecord(data) || !Array.isArray(data.results)) {
      throw parseError(`The search answer for "${wanted}" had no results`);
    }

    const results: IAnimeResult[] = [];
    const seen = new Set<string>();
    for (const raw of data.results) {
      if (!isRecord(raw)) continue;
      const item = raw as SiteSearchItem;
      const id = typeof item.id === 'number' && Number.isFinite(item.id) && item.id > 0 ? String(item.id) : '';
      if (!id || seen.has(id)) continue;
      const title = text(item.title?.english) || text(item.title?.romaji) || text(item.title?.native);
      if (!title) continue;
      seen.add(id);
      const result: IAnimeResult = {
        id,
        title,
        url: `${baseUrl}/anime/${id}/${slugify(title)}`,
      };
      const image = text(item.cover);
      if (image) result.image = image;
      const type = toFormat(item.type);
      if (type) result.type = type;
      if (typeof item.year === 'number' && Number.isFinite(item.year) && item.year > 0) {
        result.releaseDate = String(item.year);
      }
      if (typeof item.episodes === 'number' && Number.isFinite(item.episodes) && item.episodes > 0) {
        result.totalEpisodes = item.episodes;
      }
      results.push(result);
    }
    if (!results.length) return emptySearch(currentPage);

    const pageInfo = isRecord(data.pageInfo) ? (data.pageInfo as SitePageInfo) : undefined;
    const answer: ISearch<IAnimeResult> = {
      currentPage:
        typeof pageInfo?.currentPage === 'number' && pageInfo.currentPage > 0 ? pageInfo.currentPage : currentPage,
      hasNextPage: pageInfo?.hasNextPage === true,
      results,
    };
    if (typeof pageInfo?.lastPage === 'number' && Number.isFinite(pageInfo.lastPage)) {
      answer.totalPages = pageInfo.lastPage;
    }
    if (typeof pageInfo?.total === 'number' && Number.isFinite(pageInfo.total)) {
      answer.totalResults = pageInfo.total;
    }
    return answer;
  };

  const fetchEpisodePage = async (animeId: string, page: number): Promise<SiteEpisodePage> => {
    let data: unknown;
    try {
      data = await apiGet(`/anime/${animeId}/episodes`, `Couldn't load the episodes of ${animeId}`, { page });
    } catch (error) {
      // A title without an episode list answers 404 for it.
      if (errorStatus(error) === 404) return { episodes: [] };
      throw error;
    }
    if (!isRecord(data)) {
      throw parseError(`The episode list of ${animeId} was not JSON`);
    }
    return data as SiteEpisodePage;
  };

  const loadServerFlags = (animeId: string, episode: number): Promise<SiteServerFlags> =>
    serverFlags.get(`${apiBase} ${animeId}/${episode}`, async () => {
      const data = await apiGet(
        `/watch/${animeId}/episode/${episode}/servers`,
        `Couldn't list the servers of ${animeId}/${episode}`
      );
      if (!isRecord(data) || !isRecord(data.servers)) {
        throw parseError(`The site answered ${animeId}/${episode} without its server list`);
      }
      return { servers: data.servers as Record<string, Record<string, unknown> | null> };
    });

  /** @param id a search result's id: the AniList id */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const animeId = parseTitleId(id);
    const [detail, firstPage] = await Promise.all([
      apiGet(`/anime/${animeId}`, `Couldn't load the title ${animeId}`),
      fetchEpisodePage(animeId, 1),
    ]);
    if (!isRecord(detail) || !isRecord(detail.data)) {
      throw parseError(`The site answered ${animeId} without its details`);
    }
    const anime = detail.data as SiteAnime;
    const title = text(anime.title?.english) || text(anime.title?.romaji) || text(anime.title?.native);
    if (!title) {
      throw parseError(`The site answered ${animeId} without a title`);
    }
    const slug = slugify(title);
    const url = `${baseUrl}/anime/${animeId}/${slug}`;

    const firstEpisodes = Array.isArray(firstPage.episodes) ? firstPage.episodes : [];
    const firstNumber = firstEpisodes
      .map((episode) => (isRecord(episode) ? episode.number : undefined))
      .find((number): number is number => typeof number === 'number' && Number.isFinite(number) && number > 0);
    const totalPages =
      typeof firstPage.totalPages === 'number' && Number.isFinite(firstPage.totalPages) && firstPage.totalPages > 1
        ? Math.floor(firstPage.totalPages)
        : 1;
    const restPages = Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
    const flagsPromise: Promise<SiteServerFlags | undefined> =
      firstNumber === undefined
        ? Promise.resolve(undefined)
        : loadServerFlags(animeId, firstNumber).catch(() => undefined);
    const [rest, flags] = await Promise.all([
      mapLimit(restPages, PAGE_CONCURRENCY, (page) => fetchEpisodePage(animeId, page)),
      flagsPromise,
    ]);
    const episodePages = [firstPage, ...rest];

    const episodes: IAnimeEpisode[] = [];
    const seenNumbers = new Set<number>();
    for (const page of episodePages) {
      const listed = Array.isArray(page.episodes) ? page.episodes : [];
      for (const raw of listed) {
        if (!isRecord(raw)) continue;
        const item = raw as SiteEpisode;
        const number = item.number;
        if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0) continue;
        if (seenNumbers.has(number)) continue;
        seenNumbers.add(number);
        const entry: IAnimeEpisode = {
          id: `${animeId}/${number}`,
          number,
          url: `${baseUrl}/watch/${animeId}/${slug}/episode/${number}`,
        };
        const episodeTitle = text(item.title);
        if (episodeTitle && !PLACEHOLDER_TITLE.test(episodeTitle)) entry.title = episodeTitle;
        const description = plain(item.description);
        if (description) entry.description = description;
        const image = text(item.image);
        if (image) entry.image = image;
        const releaseDate = text(item.airDate);
        if (releaseDate) entry.releaseDate = releaseDate;
        episodes.push(entry);
      }
    }
    episodes.sort((left, right) => left.number - right.number);

    let hasSub: boolean | undefined;
    let hasDub: boolean | undefined;
    if (flags && isRecord(flags.servers)) {
      const audioFlags = Object.values(flags.servers).filter(isRecord);
      if (audioFlags.length) {
        hasSub = audioFlags.some((server) => server.sub === true);
        hasDub = audioFlags.some((server) => server.dub === true || server.hindi === true);
      }
    }

    const synonyms: string[] = [];
    for (const name of Array.isArray(anime.synonyms) ? anime.synonyms : []) {
      const value = text(name);
      if (!value || value.toLowerCase() === title.toLowerCase()) continue;
      if (!synonyms.some((known) => known.toLowerCase() === value.toLowerCase())) synonyms.push(value);
    }

    const genres: string[] = [];
    for (const genre of Array.isArray(anime.genres) ? anime.genres : []) {
      const value = text(genre);
      if (value && !genres.includes(value)) genres.push(value);
    }

    const relations: IAnimeResult[] = [];
    const relationIds = new Set<string>();
    for (const raw of Array.isArray(anime.relations) ? anime.relations : []) {
      if (!isRecord(raw)) continue;
      const relation = raw as SiteRelation;
      const node = relation.node;
      if (!isRecord(node)) continue;
      const nodeId = typeof node.id === 'number' && Number.isFinite(node.id) && node.id > 0 ? String(node.id) : '';
      if (!nodeId || relationIds.has(nodeId)) continue;
      const type = toFormat(node.format);
      if (!type) continue;
      const name = text(node.title?.english) || text(node.title?.romaji) || text(node.title?.native);
      if (!name) continue;
      relationIds.add(nodeId);
      const relationDate = toFuzzyDate(node.startDate);
      const relationType = text(relation.relationType);
      relations.push({
        id: nodeId,
        title: name,
        url: `${baseUrl}/anime/${nodeId}/${slugify(name)}`,
        type,
        ...(text(node.coverImage) ? { image: text(node.coverImage) } : {}),
        ...(relationType ? { relationType } : {}),
        ...(relationDate?.year ? { releaseDate: String(relationDate.year) } : {}),
      });
    }

    const recommendations: IAnimeResult[] = [];
    const recommendedIds = new Set<string>();
    for (const raw of Array.isArray(anime.recommendations) ? anime.recommendations : []) {
      if (!isRecord(raw)) continue;
      const item = raw as SiteRecommendation;
      const recommendationId =
        typeof item.id === 'number' && Number.isFinite(item.id) && item.id > 0 ? String(item.id) : '';
      if (!recommendationId || recommendedIds.has(recommendationId)) continue;
      const type = toFormat(item.type);
      if (!type) continue;
      const name = text(item.title?.english) || text(item.title?.romaji) || text(item.title?.native);
      if (!name) continue;
      recommendedIds.add(recommendationId);
      recommendations.push({
        id: recommendationId,
        title: name,
        url: `${baseUrl}/anime/${recommendationId}/${slugify(name)}`,
        type,
        ...(text(item.cover) ? { image: text(item.cover) } : {}),
        ...(typeof item.year === 'number' && Number.isFinite(item.year) && item.year > 0
          ? { releaseDate: String(item.year) }
          : {}),
        ...(typeof item.episodes === 'number' && Number.isFinite(item.episodes) && item.episodes > 0
          ? { totalEpisodes: item.episodes }
          : {}),
      });
    }

    const image =
      text(anime.coverImage?.extraLarge) ||
      text(anime.coverImage?.large) ||
      text(anime.coverImage?.medium) ||
      undefined;
    const cover = text(anime.bannerImage) || undefined;
    const type = toFormat(anime.format);
    const status = toMediaStatus(text(anime.status));
    const description = plain(anime.description) || undefined;
    const startDate = toFuzzyDate(anime.startDate);
    const endDate = toFuzzyDate(anime.endDate);
    const trailer = toTrailer(anime.trailer);
    const nextAiringEpisode = toNextAiring(anime.nextAiringEpisode, Math.floor(Date.now() / 1000));
    const totalEpisodes =
      episodes.length ||
      (typeof anime.episodes === 'number' && Number.isFinite(anime.episodes) && anime.episodes > 0
        ? anime.episodes
        : undefined);
    const duration =
      typeof anime.duration === 'number' && Number.isFinite(anime.duration) && anime.duration > 0
        ? anime.duration
        : undefined;
    const malId =
      typeof anime.idMal === 'number' && Number.isFinite(anime.idMal) && anime.idMal > 0 ? anime.idMal : undefined;
    const season = text(anime.season) || undefined;

    return {
      id: animeId,
      title,
      ...(text(anime.title?.native) ? { japaneseTitle: text(anime.title?.native) } : {}),
      ...(synonyms.length ? { synonyms } : {}),
      url,
      ...(image ? { image } : {}),
      ...(cover ? { cover } : {}),
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...(description ? { description } : {}),
      ...(totalEpisodes ? { totalEpisodes } : {}),
      ...(genres.length ? { genres } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(malId !== undefined ? { malId } : {}),
      ...(season ? { season } : {}),
      ...(typeof anime.isAdult === 'boolean' ? { isAdult: anime.isAdult } : {}),
      ...(trailer ? { trailer } : {}),
      ...(nextAiringEpisode ? { nextAiringEpisode } : {}),
      ...(relations.length ? { relations } : {}),
      ...(recommendations.length ? { recommendations } : {}),
      ...(hasSub !== undefined ? { hasSub } : {}),
      ...(hasDub !== undefined ? { hasDub } : {}),
      episodes,
    };
  };

  const loadServerCatalog = (): Promise<SiteServerCatalogEntry[]> =>
    serverCatalog.get(`${apiBase} /servers`, async () => {
      const data = await apiGet('/servers', "Couldn't load the server list");
      if (!Array.isArray(data)) {
        throw parseError('The server list was not a JSON array');
      }
      const entries: SiteServerCatalogEntry[] = [];
      const seen = new Set<string>();
      for (const raw of data) {
        if (!isRecord(raw)) continue;
        const id = text(raw.id);
        if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id) || seen.has(id)) continue;
        seen.add(id);
        entries.push({ id, name: text(raw.name) || id });
      }
      if (!entries.length) {
        throw parseError('The server list was empty');
      }
      return entries;
    });

  /** The servers an episode has: a physical server and an audio flag each. */
  const serverEntriesOf = async (animeId: string, episode: number): Promise<ServerEntry[]> => {
    const [flags, catalog] = await Promise.all([loadServerFlags(animeId, episode), loadServerCatalog()]);
    const servers = flags.servers ?? {};
    const entries: ServerEntry[] = [];
    for (const server of catalog) {
      const audioFlags = servers[server.id];
      if (!isRecord(audioFlags)) continue;
      for (const audio of audioOrder(audioFlags)) {
        if (audioFlags[audio] !== true) continue;
        entries.push({
          serverId: server.id,
          audio,
          name: serverName('justanime', `${server.id}-${audio}`),
          url: `${baseUrl}/watch/${animeId}/x/episode/${episode}`,
          label: `${capitalize(server.name)} ${AUDIO_LABELS[audio] ?? capitalize(audio)}`,
          isDub: audio !== 'sub',
        });
      }
    }
    return entries;
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param subOrDub accepted for the provider contract; the list holds every server and audio
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const { animeId, episode } = parseEpisodeId(episodeId);
    const entries = await serverEntriesOf(animeId, episode);
    if (!entries.length) {
      throw notFound(`The episode ${episodeId} listed no server`);
    }
    return entries.map(({ name, url, label, isDub }) => ({ name, url, label, isDub }));
  };

  const defaultEntry = (entries: ServerEntry[], subOrDub: SubOrDub): ServerEntry => {
    const preferredAudio = subOrDub === SubOrDubEnum.DUB ? 'dub' : 'sub';
    const sameAudio = entries.find((entry) => entry.audio === preferredAudio);
    if (sameAudio) return sameAudio;
    if (subOrDub === SubOrDubEnum.DUB) {
      const dub = entries.find((entry) => entry.isDub);
      if (dub) return dub;
    }
    return entries[0]!;
  };

  const pickEntry = (entries: ServerEntry[], server: string | undefined, subOrDub: SubOrDub): ServerEntry => {
    if (!entries.length) throw notFound('No servers found for this episode');
    const wanted = text(server).toLowerCase();
    if (!wanted) return defaultEntry(entries, subOrDub);
    const named = entries.filter((entry) => entry.name.toLowerCase().startsWith(wanted));
    if (named.length) return defaultEntry(named, subOrDub);
    // A raw server id (`momo`, `momo-dub`) or a label's words (`Momo Sub`) are accepted too.
    const raw = wanted.replace(/^justanime[-_\s]+/, '').replace(/\s+/g, '-');
    const physical = entries.filter(
      (entry) => entry.serverId.toLowerCase() === raw || entry.name.toLowerCase() === `justanime-${raw}`
    );
    if (physical.length) return defaultEntry(physical, subOrDub);
    const prefixed = entries.filter((entry) => entry.name.toLowerCase().startsWith(`justanime-${raw}`));
    if (prefixed.length) return defaultEntry(prefixed, subOrDub);
    throw notFound(`Server '${server}' not found; available: ${entries.map((entry) => entry.name).join(', ')}`);
  };

  const loadTracks = (animeId: string, episode: number, serverId: string): Promise<SiteWatchResponse> =>
    watchTracks.get(`${apiBase} ${animeId}/${episode}/${serverId}`, async () => {
      const data = await apiGet(
        `/watch/${animeId}/episode/${episode}/${serverId}`,
        `Couldn't load the streams of ${animeId}/${episode} from ${serverId}`
      );
      if (!isRecord(data)) {
        throw parseError(`The site answered ${animeId}/${episode} from ${serverId} without its streams`);
      }
      return data as SiteWatchResponse;
    });

  /** An MP4 that redirects is resolved with HEAD so a player that can't follow the redirect plays it. */
  const resolveFile = async (url: string, headers: Record<string, string>): Promise<string> => {
    try {
      const response = await axios.head(url, {
        headers: { 'User-Agent': USER_AGENT, ...headers },
      });
      const resolved = finalUrl(response, url);
      return /^https?:\/\//i.test(resolved) ? resolved : url;
    } catch {
      return url;
    }
  };

  const sourcesOf = async (value: unknown, headers: Record<string, string>): Promise<IVideo[]> => {
    const listed = isRecord(value) && Array.isArray(value.sources) ? value.sources : [];
    const files: Array<{ url: string; quality: string; isM3U8: boolean }> = [];
    const seen = new Set<string>();
    for (const raw of listed) {
      if (!isRecord(raw)) continue;
      const url = text(raw.url);
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const quality = text(raw.quality) || 'auto';
      const isM3U8 = raw.isM3U8 === true || (raw.isM3U8 !== false && /\.m3u8(?:$|\?)/i.test(url));
      files.push({ url, quality, isM3U8 });
    }
    if (!files.length) return [];
    const sources: IVideo[] = await Promise.all(
      files.map(async (file): Promise<IVideo> => ({
        url: file.isM3U8 ? file.url : await resolveFile(file.url, headers),
        quality: file.quality,
        isM3U8: file.isM3U8,
      }))
    );
    sources.sort((left, right) => qualityRank(right.quality ?? '') - qualityRank(left.quality ?? ''));
    return sources;
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param server a server name from fetchEpisodeServers, the start of one, or a raw server id
   * @param subOrDub picks the wanted audio when no server was named
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const { animeId, episode } = parseEpisodeId(episodeId);
    const entries = await serverEntriesOf(animeId, episode);
    const picked = pickEntry(entries, server, subOrDub);
    const watch = await loadTracks(animeId, episode, picked.serverId);
    const track = watch[picked.audio];
    if (!isRecord(track)) {
      throw notFound(`No ${picked.audio} stream for ${episodeId} on ${picked.serverId}`);
    }
    const headers = headersOf(track.headers);
    const sources = await sourcesOf(track, headers);
    if (!sources.length) {
      throw notFound(`The player for ${episodeId} named no stream`);
    }
    const subtitles = subtitlesOf(track.subtitles);
    const intro = toIntro(track.intro);
    const outro = toIntro(track.outro);
    return {
      sources,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(subtitles.length ? { subtitles } : {}),
      ...(intro ? { intro } : {}),
      ...(outro ? { outro } : {}),
    };
  };

  return {
    ...config,
    capabilities: {} as ProviderCapabilities,
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type JustAnimeProviderInstance = ReturnType<typeof createJustAnime>;
