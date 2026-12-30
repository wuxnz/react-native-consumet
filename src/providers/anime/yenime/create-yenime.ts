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
  type MediaStatus,
  type ProviderCapabilities,
  type ProviderConfig,
  type ProviderContext,
  type SubOrDub,
} from '../../../models';
import { providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { emptySearch } from '../../common/search';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// yenime.net, a MyAnimeList-id-keyed site with three JSON services and no sign-in or captcha:
// - search and info: api.tenrai.org/v1/anime, a Jikan-shaped MAL mirror (title, images, genres, …).
// - episodes: yenime.net/api/episodes/<mal id>, the title's episode list with its own titles and art.
// - sources: player.yenime.net/anime-src/mal/<mal id>/<episode number>, which returns a `sub`
//   (Japanese audio) and a `dub` (English audio) HLS stream, each with its own subtitle tracks and
//   the episode's intro and outro times.
//
// The streams and subtitles the player service returns are wrapped in a neonflix proxy URL
// (`proxy2.neonflix.st/h/<token>/<base64>/master.m3u8`). The base64 holds the referer on its first
// line and the origin URL after it. That proxy is unreliable (it answers 502 for whole stretches),
// while the origin is a static CDN path gated only by a `Referer`, so the stream and the subtitles
// are unwrapped and handed over direct with that referer as a header (unwrapStream, unwrapSubtitle).

/** The Jikan metadata API, which serves search and a title's details. */
const API_BASE = 'https://api.tenrai.org/v1';
/** The player service, which resolves an episode's streams. */
const PLAYER_BASE = 'https://player.yenime.net';
/** The referer the origin CDN expects when the proxy URL names none. */
const DEFAULT_REFERER = 'https://megaplay.buzz/';

/** A Jikan image set: a format keyed by `jpg`/`webp`, each with the three sizes. */
interface JikanImage {
  image_url?: string;
  small_image_url?: string;
  large_image_url?: string;
}
interface JikanImages {
  jpg?: JikanImage;
  webp?: JikanImage;
}

/** A title as the Jikan search answer and detail object carry it (only the fields read here). */
interface JikanAnime {
  mal_id?: number;
  url?: string;
  images?: JikanImages;
  title?: string;
  title_english?: string;
  title_japanese?: string;
  title_synonyms?: string[];
  type?: string;
  source?: string;
  episodes?: number;
  status?: string;
  aired?: { from?: string; to?: string };
  duration?: string;
  rating?: string;
  score?: number;
  season?: string;
  year?: number;
  synopsis?: string;
  studios?: Array<{ name?: string }>;
  producers?: Array<{ name?: string }>;
  genres?: Array<{ name?: string }>;
  themes?: Array<{ name?: string }>;
  demographics?: Array<{ name?: string }>;
}

interface JikanPagination {
  has_next_page?: boolean;
  current_page?: number;
}

/** An episode as yenime.net/api/episodes carries it. */
interface SiteEpisode {
  title?: string;
  title_japanese?: string;
  title_romanji?: string;
  aired?: string;
  filler?: boolean;
  recap?: boolean;
  /** The episode's run time, in seconds. */
  duration?: number;
  synopsis?: string;
  images?: JikanImages;
}

/** A subtitle track the player service lists with a source. */
interface PlayerTrack {
  file?: string;
  label?: string;
  default?: boolean;
  kind?: string;
}

/** One of an episode's streams: its audio, the stream URL and that audio's subtitle tracks. */
interface PlayerSource {
  audio?: string;
  dub?: string;
  url?: string;
  tracks?: PlayerTrack[];
  subsOn?: boolean;
}

/** The player service's answer for one episode. */
interface PlayerResponse {
  sources?: PlayerSource[];
  intro?: { start?: number; end?: number } | null;
  outro?: { start?: number; end?: number } | null;
  image?: string;
}

/** MyAnimeList's media types, as MediaFormat spells them. */
const FORMATS: Record<string, MediaFormat> = {
  'TV': MediaFormat.TV,
  'Movie': MediaFormat.MOVIE,
  'OVA': MediaFormat.OVA,
  'ONA': MediaFormat.ONA,
  'Special': MediaFormat.SPECIAL,
  'TV Special': MediaFormat.TV_SPECIAL,
  'Music': MediaFormat.MUSIC,
  'PV': MediaFormat.PV,
};

/** The ISO 639-1 code for a subtitle track's language name, as the labels spell it in English. */
const LANGUAGE_CODES: Record<string, string> = {
  'english': 'en',
  'german': 'de',
  'spanish': 'es',
  'spanish (latin america)': 'es-419',
  'french': 'fr',
  'portuguese': 'pt',
  'portuguese (brazil)': 'pt-br',
  'italian': 'it',
  'arabic': 'ar',
  'russian': 'ru',
  'japanese': 'ja',
  'korean': 'ko',
  'chinese': 'zh',
  'polish': 'pl',
  'dutch': 'nl',
  'turkish': 'tr',
  'indonesian': 'id',
  'thai': 'th',
  'vietnamese': 'vi',
  'hindi': 'hi',
};

/** A title id: a MyAnimeList id. */
const TITLE_ID = /^\d{1,8}$/;
/** An episode id: `<mal id>/<episode number>`. */
const EPISODE_ID = /^(\d{1,8})\/(\d{1,5})$/;

/** The player service's answer for an episode, by `<mal id>/<episode number>`. */
const episodeSources = ttlCache<PlayerResponse>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: (player) => Array.isArray(player.sources) && player.sources.length > 0,
});

export function createYenime(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl, CryptoJS, PolyURL, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://yenime.net', customBaseURL);

  const config: ProviderConfig = {
    name: 'Yenime',
    languages: 'en',
    classPath: 'ANIME.Yenime',
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // Each episode resolves to a Japanese-audio and an English-audio stream, picked apart by audio.
    isDubAvailableSeparately: true,
  };

  const headers = { 'User-Agent': USER_AGENT, 'Accept': 'application/json' };

  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  /** The names a Jikan `{ name }` list gives, each once. */
  const names = (list: Array<{ name?: string }> | undefined): string[] => {
    const out: string[] = [];
    for (const item of list ?? []) {
      const name = text(item?.name);
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  };

  /** A title's poster: its largest JPEG, then any size the set has. */
  const posterOf = (images: JikanImages | undefined): string | undefined => {
    const jpg = images?.jpg ?? images?.webp;
    return text(jpg?.large_image_url) || text(jpg?.image_url) || text(jpg?.small_image_url) || undefined;
  };

  const toFormat = (value: unknown): MediaFormat | undefined => FORMATS[text(value)];

  /** The year a Jikan title names, from its `year` or the start of its airing range. */
  const yearOf = (anime: JikanAnime): number | undefined => {
    if (typeof anime.year === 'number' && anime.year > 0) return anime.year;
    const match = /^(\d{4})/.exec(text(anime.aired?.from));
    return match ? Number(match[1]) : undefined;
  };

  /** A `YYYY-MM-DD` (or ISO) date as the parts FuzzyDate keeps. */
  const toFuzzyDate = (value: unknown): FuzzyDate | undefined => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value));
    return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : undefined;
  };

  /** A run time in seconds as whole minutes. */
  const toMinutes = (seconds: unknown): number | undefined => {
    const value = typeof seconds === 'number' ? seconds : NaN;
    return Number.isFinite(value) && value > 0 ? Math.round(value / 60) : undefined;
  };

  /** A `{ start, end }` pair as an Intro, when it spans real time. */
  const toIntro = (range: { start?: number; end?: number } | null | undefined): Intro | undefined => {
    const start = Number(range?.start);
    const end = Number(range?.end);
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : undefined;
  };

  /** A title's alternate names: its English and Japanese titles and MAL's synonyms, each once. */
  const synonymsOf = (anime: JikanAnime, chosen: string): string[] => {
    const out: string[] = [];
    const add = (value: unknown) => {
      const name = text(value);
      if (
        name &&
        name.toLowerCase() !== chosen.toLowerCase() &&
        !out.some((k) => k.toLowerCase() === name.toLowerCase())
      )
        out.push(name);
    };
    add(anime.title_english);
    add(anime.title_japanese);
    for (const synonym of anime.title_synonyms ?? []) add(synonym);
    return out;
  };

  const cardOf = (anime: JikanAnime): IAnimeResult | undefined => {
    const id = typeof anime.mal_id === 'number' ? String(anime.mal_id) : '';
    const title = text(anime.title) || text(anime.title_english);
    if (!id || !title) return undefined;
    return {
      id,
      title,
      japaneseTitle: text(anime.title_japanese) || undefined,
      url: `${baseUrl}/anime/${id}`,
      image: posterOf(anime.images),
      type: toFormat(anime.type),
      status: toMediaStatus(anime.status),
      rating: typeof anime.score === 'number' ? anime.score : undefined,
      releaseDate: yearOf(anime) ? String(yearOf(anime)) : undefined,
      totalEpisodes: typeof anime.episodes === 'number' ? anime.episodes : undefined,
    };
  };

  /**
   * @param query the title to look for
   * @param page counts from 1
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    const wanted = query.trim();
    if (!wanted) return emptySearch(page);
    const url = `${API_BASE}/anime?q=${encodeURIComponent(wanted)}&page=${page}`;
    const { data } = await axios.get(url, { headers });
    const list: JikanAnime[] = Array.isArray(data?.data) ? data.data : [];
    const pagination: JikanPagination = data?.pagination ?? {};

    const results: IAnimeResult[] = [];
    const seen = new Set<string>();
    for (const anime of list) {
      const card = cardOf(anime);
      if (!card || seen.has(card.id)) continue;
      seen.add(card.id);
      results.push(card);
    }
    if (!results.length) return emptySearch(page);
    return {
      currentPage: page,
      hasNextPage: pagination.has_next_page === true,
      results,
    };
  };

  const parseTitleId = (id: string): string => {
    const mal = text(String(id))
      .replace(/^https?:\/\/[^/]+\/anime\//i, '')
      .split(/[/?#]/)[0]!;
    if (!TITLE_ID.test(mal)) {
      throw providerError(`[Yenime] Not a title id: ${id} (expected a MyAnimeList id)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return mal;
  };

  /** The Jikan details for a MAL id; a 404 becomes a clean not-found. */
  const fetchJikan = async (mal: string): Promise<JikanAnime> => {
    try {
      const { data } = await axios.get(`${API_BASE}/anime/${mal}`, { headers });
      const anime: JikanAnime | undefined = data?.data ?? data;
      if (!anime || typeof anime.mal_id !== 'number') {
        throw providerError(`[Yenime] The API answered ${mal} without a title`, { provider: config.name });
      }
      return anime;
    } catch (error) {
      if ((error as { name?: string }).name === 'ProviderError') throw error;
      throw providerError(`[Yenime] The API couldn't load title ${mal}`, { provider: config.name, cause: error });
    }
  };

  /** A title's episodes, in list order; a title the episode service doesn't have lists none. */
  const fetchEpisodeList = async (mal: string): Promise<SiteEpisode[]> => {
    try {
      const { data } = await axios.get(`${baseUrl}/api/episodes/${mal}`, { headers });
      return Array.isArray(data?.episodes) ? data.episodes : [];
    } catch {
      // The episode service answers 400 for an id it doesn't carry; the title still opens with none.
      return [];
    }
  };

  /** @param id a search result's id: the title's MAL id */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const mal = parseTitleId(id);
    const [anime, listed] = await Promise.all([fetchJikan(mal), fetchEpisodeList(mal)]);

    const title = text(anime.title) || text(anime.title_english);
    if (!title) {
      throw providerError(`[Yenime] The API answered ${id} without a title`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const episodes: IAnimeEpisode[] = listed.map((episode, index) => {
      const number = index + 1;
      return {
        id: `${mal}/${number}`,
        number,
        title: text(episode.title) || text(episode.title_romanji) || undefined,
        description: text(episode.synopsis) || undefined,
        image: posterOf(episode.images),
        releaseDate: text(episode.aired) || undefined,
        isFiller: episode.filler === true,
        url: `${baseUrl}/anime/${mal}/${number}`,
      };
    });

    const total = episodes.length || (typeof anime.episodes === 'number' ? anime.episodes : undefined);
    const status: MediaStatus | undefined = toMediaStatus(anime.status);

    return {
      id: mal,
      malId: anime.mal_id,
      title,
      japaneseTitle: text(anime.title_japanese) || undefined,
      synonyms: synonymsOf(anime, title).length > 0 ? synonymsOf(anime, title) : undefined,
      url: `${baseUrl}/anime/${mal}`,
      image: posterOf(anime.images),
      type: toFormat(anime.type),
      status,
      rating: typeof anime.score === 'number' ? anime.score : undefined,
      description: text(anime.synopsis) || undefined,
      genres: [...names(anime.genres), ...names(anime.themes), ...names(anime.demographics)],
      studios: names(anime.studios),
      producers: names(anime.producers),
      season: text(anime.season).split(/\s+/)[0]?.toUpperCase() || undefined,
      startDate: toFuzzyDate(anime.aired?.from) ?? (yearOf(anime) ? { year: yearOf(anime)! } : undefined),
      endDate: toFuzzyDate(anime.aired?.to),
      duration: toMinutes(listed[0]?.duration),
      totalEpisodes: total,
      // The site serves nearly its whole catalogue with both a Japanese and an English stream; an
      // episode that lacks the audio a viewer asks for falls to fetchEpisodeSources, which says so.
      hasSub: episodes.length > 0,
      hasDub: episodes.length > 0,
      sub: episodes.length,
      dub: episodes.length,
      episodes,
    };
  };

  /** The episode a `<mal id>/<episode number>` id names. */
  const parseEpisodeId = (episodeId: string) => {
    const match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw providerError(`[Yenime] Not an episode id: ${episodeId} (expected <mal id>/<episode number>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { mal: match[1]!, episode: match[2]!, path: `${match[1]}/${match[2]}` };
  };

  /** The player service's answer for an episode, cached so servers and sources share one fetch. */
  const loadPlayer = (episodeId: string): Promise<PlayerResponse> => {
    const { mal, episode, path } = parseEpisodeId(episodeId);
    return episodeSources.get(path, async () => {
      const { data } = await axios.get(`${PLAYER_BASE}/anime-src/mal/${mal}/${episode}`, { headers });
      const player: PlayerResponse = data ?? {};
      if (!Array.isArray(player.sources) || player.sources.length === 0) {
        throw providerError(`[Yenime] The player service has no stream for ${episodeId}`, {
          kind: 'not-found',
          provider: config.name,
        });
      }
      return player;
    });
  };

  /** Standard base64 for a URL-safe or padded-away string. */
  const decodeBase64 = (value: string): string => {
    let normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    while (normalized.length % 4) normalized += '=';
    return CryptoJS.enc.Base64.parse(normalized).toString(CryptoJS.enc.Utf8);
  };

  /**
   * The direct stream behind a neonflix proxy URL (`.../h/<token>/<base64>/…`): the base64 holds the
   * referer on its first line and the origin URL after it. A URL in any other shape is passed through
   * as it is, with the default referer.
   */
  const unwrapStream = (url: string): { url: string; referer: string } => {
    const token = /\/h\/[^/]+\/([^/]+)(?:\/|$)/.exec(url)?.[1];
    if (token) {
      try {
        const lines = decodeBase64(token)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const stream = lines.find((line) => /\.m3u8(?:$|\?)/.test(line)) ?? lines[lines.length - 1];
        const referer = lines.find((line) => /^https?:\/\//.test(line) && line !== stream);
        if (stream && /^https?:\/\//.test(stream)) {
          return { url: stream, referer: referer ?? DEFAULT_REFERER };
        }
      } catch {
        // A token that doesn't decode leaves the proxy URL in place.
      }
    }
    return { url, referer: DEFAULT_REFERER };
  };

  /** The direct subtitle behind a neonflix `?url=<encoded>` proxy URL, or the URL itself. */
  const unwrapSubtitle = (file: string): string => {
    try {
      const direct = new PolyURL(file).searchParams.get('url');
      if (direct && /^https?:\/\//.test(direct)) return direct;
    } catch {
      // Not a parseable proxy URL; hand it over as it is.
    }
    return file;
  };

  /**
   * A track's language as an ISO 639-1 code: the label leads with the language name
   * (`English (English 5.1 …)` → `English` → `en`), and an unlisted language keeps its lower-cased
   * name so the player can still tell its tracks apart.
   */
  const trackLanguage = (label: string): string => {
    const name = label.split(/[([]/)[0]!.trim();
    if (!name) return 'und';
    return LANGUAGE_CODES[name.toLowerCase()] ?? name.toLowerCase();
  };

  /** Whether a track is a signs-and-songs track, which covers only on-screen text and the songs. */
  const signsOnly = (label: string): boolean => /signs|songs|forced/i.test(label);

  /** Whether `candidate` is a better copy of its language than the track already kept. */
  const preferred = (candidate: PlayerTrack, current: PlayerTrack): boolean => {
    if (!!candidate.default !== !!current.default) return !!candidate.default;
    return signsOnly(text(current.label)) && !signsOnly(text(candidate.label));
  };

  /** A source's subtitles, one per language: the service lists several tracks per language. */
  const subtitlesOf = (source: PlayerSource): ISubtitle[] => {
    const byLanguage = new Map<string, PlayerTrack>();
    for (const track of source.tracks ?? []) {
      const file = text(track?.file);
      if (!file || text(track.kind).toLowerCase() === 'thumbnails') continue;
      const language = trackLanguage(text(track.label));
      const current = byLanguage.get(language);
      if (!current || preferred(track, current)) byLanguage.set(language, track);
    }
    return [...byLanguage]
      .sort(([, a], [, b]) => Number(!!b.default) - Number(!!a.default))
      .map(([language, track]) => ({ lang: language, url: unwrapSubtitle(text(track.file)) }));
  };

  /** The source for `subOrDub`, or the only source there is when that audio is missing. */
  const sourceFor = (player: PlayerResponse, subOrDub: SubOrDub): PlayerSource | undefined => {
    const sources = (player.sources ?? []).filter((source) => text(source.url));
    if (!sources.length) return undefined;
    const wanted = subOrDub === SubOrDubEnum.DUB ? 'dub' : 'sub';
    return sources.find((source) => text(source.audio).toLowerCase() === wanted) ?? sources[0];
  };

  /** The servers an episode has in `subOrDub`: one stream, the service's own. */
  const serversOf = (player: PlayerResponse, subOrDub: SubOrDub): IEpisodeServer[] => {
    const source = sourceFor(player, subOrDub);
    if (!source) return [];
    const isDub = text(source.audio).toLowerCase() === 'dub';
    const label = text(source.dub) || (isDub ? 'Dub' : 'Sub');
    return [
      { name: serverName('yenime', isDub ? 'dub' : 'sub'), url: unwrapStream(text(source.url)).url, label, isDub },
    ];
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param subOrDub which audio's stream to list
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const player = await loadPlayer(episodeId);
    const servers = serversOf(player, subOrDub);
    if (!servers.length) {
      throw providerError(`[Yenime] The episode ${episodeId} has no ${subOrDub} stream`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers;
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param server a server name from fetchEpisodeServers, or the start of one
   * @param subOrDub which audio to play; `SubOrDub.SUB` by default
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const player = await loadPlayer(episodeId);
    const picked = pickServer(serversOf(player, subOrDub), server);
    const source = sourceFor(player, subOrDub)!;
    const { url, referer } = unwrapStream(text(source.url));

    return {
      sources: [{ url, isM3U8: /\.m3u8(?:$|\?)/.test(url) || picked.url.includes('.m3u8'), quality: 'auto' }],
      subtitles: subtitlesOf(source),
      intro: toIntro(player.intro),
      outro: toIntro(player.outro),
      // The origin CDN gates the master, its variants and its segments on this referer, and the
      // subtitle host accepts it too; the player sends it with every request for the source.
      headers: { Referer: referer },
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

export type YenimeProviderInstance = ReturnType<typeof createYenime>;
