import type { CheerioAPI } from 'cheerio';
import {
  MediaFormat,
  MediaStatus,
  type FuzzyDate,
  type IAnimeEpisode,
  type IAnimeInfo,
  type IAnimeResult,
  type IEpisodeServer,
  type Intro,
  type ISearch,
  type ISource,
  type ISubtitle,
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

// anizone.to, a Laravel site that server-renders its pages and writes the data behind them into the
// markup as `key: JSON.parse('<JavaScript string>')`. Plain requests, no sign-in, no captcha, and its
// CDN (suzaku.xin-cdn.xyz, seiryuu.vid-cdn.xyz) serves the HLS master, the subtitles, the seek-bar
// storyboard and the chapter list to any client: no Referer, no particular User-Agent.
// - search: /anime?search=<query>, one page of 24 cards; the site's "load more" is a Livewire call
//   that needs the session cookie its own page sets, which a React Native fetch can't read back.
// - info: /anime/<slug>, which lists every episode it has (capped at 24) and its planned total.
// - servers: one server per episode, the episode page's own HLS master. There is no embed to resolve.
// - sources: the master's own URL, with the page's subtitles, storyboard and chapter times.

/** A title's names, keyed by the site's language ids: `0` the display name, `1` English, `5` romaji, `8` Japanese. */
interface SiteTitles {
  [language: string]: string | undefined;
}

/** A title as the browse list, the search answer and the home rows carry it. */
interface SiteCard {
  slug?: string;
  url?: string;
  cover?: string;
  main_title?: string;
  title_list?: SiteTitles;
  type?: string;
  is_ongoing?: boolean;
  is_unsafe?: boolean;
  start_year?: number;
  episode_count?: number;
  tags?: Array<{ name?: string }>;
}

/** An episode as the detail page's list carries it. */
interface SiteEpisode {
  slug?: string;
  url?: string;
  title_list?: SiteTitles;
  summary?: string;
  is_unsafe?: boolean;
  type?: string;
  air_date?: string;
  duration?: string;
  videos_count?: number;
  snapshot?: string;
  teaser?: string;
}

/** A subtitle the episode page lists. */
interface SiteSubtitle {
  title?: string;
  format?: string;
  language?: string;
  default?: boolean;
  /** `yes` on a signs-and-songs track, which covers only the opening, ending and on-screen text. */
  forced?: string;
  file?: string;
}

/** The player's own data for an episode, which the page hands to its Alpine component. */
interface SitePlayer {
  src?: string;
  storage?: string;
  snapshot?: string;
  storyboard?: string;
  chapter?: string;
  subtitles?: SiteSubtitle[];
}

/** The site's format names, as MediaFormat spells them. */
const FORMATS: Record<string, MediaFormat> = {
  'TV Series': MediaFormat.TV,
  'TV': MediaFormat.TV,
  'Movie': MediaFormat.MOVIE,
  'OVA': MediaFormat.OVA,
  'Web': MediaFormat.ONA,
  'TV Special': MediaFormat.TV_SPECIAL,
  'Music Video': MediaFormat.MUSIC,
};

/**
 * The episodes a detail page renders before it expects a "load more": the site's own page size,
 * measured on One Piece (1184 planned), Naruto (220) and Shingeki no Kyojin (25). A title with no
 * more than this lists them all, so reaching it means the list was cut.
 */
const LISTED_PAGE_SIZE = 24;

/** A title id: the site's slug (`f4fvxdyc`). */
const TITLE_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;
/** An episode id: `<title slug>/<episode slug>` (`uyyyn4kf/1`, `8ndbefv2/o1`). */
const EPISODE_ID = /^([a-z0-9][a-z0-9-]{2,40})\/([a-z]?\d{1,4})$/i;

/** An episode page's player data, keyed by the page. */
const episodePlayers = ttlCache<SitePlayer>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: (player) => !!player.src,
});

/** An episode's chapter list, by its URL. */
const chapterLists = ttlCache<{ intro?: Intro; outro?: Intro }>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: (chapters) => !!(chapters.intro || chapters.outro),
});

/** The escapes a JavaScript string literal uses, other than `\uXXXX` and `\xNN`. */
const JS_ESCAPES: Record<string, string> = {
  'n': '\n',
  'r': '\r',
  't': '\t',
  'b': '\b',
  'f': '\f',
  'v': '\v',
  '0': '\0',
};

/**
 * The text of the JavaScript single-quoted string the site wraps its JSON payloads in. It escapes
 * its quotes as `\u0022` and its slashes as `\/`, and a title's own characters as `\uXXXX`, so the
 * escapes have to be read before the JSON is.
 */
function jsString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i]!;
    if (char !== '\\') {
      out += char;
      continue;
    }
    const escape = raw[i + 1];
    if (escape === undefined) break;
    i += 1;
    if (escape === 'u' || escape === 'x') {
      const length = escape === 'u' ? 4 : 2;
      const code = parseInt(raw.slice(i + 1, i + 1 + length), 16);
      if (Number.isFinite(code)) {
        out += String.fromCharCode(code);
        i += length;
      }
    } else if (escape === '\n') {
      // A line continuation adds nothing.
    } else {
      out += JS_ESCAPES[escape] ?? escape;
    }
  }
  return out;
}

/**
 * The JSON the page writes after `pattern`, which must end just before its opening quote.
 *
 * @param from where to start looking, so a page's several payloads are told apart
 */
function jsonPayload<T>(html: string, pattern: RegExp, from: number = 0): T | undefined {
  const match = pattern.exec(html.slice(from));
  if (!match) return undefined;
  const start = from + match.index + match[0].length;
  const quote = html[start];
  if (quote !== "'" && quote !== '"') return undefined;
  let end = start + 1;
  while (end < html.length) {
    if (html[end] === '\\') {
      end += 2;
      continue;
    }
    if (html[end] === quote) break;
    end += 1;
  }
  if (end >= html.length) return undefined;
  try {
    return JSON.parse(jsString(html.slice(start + 1, end))) as T;
  } catch {
    return undefined;
  }
}

/** Where the detail page's title payload starts, which its episode payload follows. */
const TITLES_PAYLOAD = /anmTitles\s*:\s*JSON\.parse\(/;
/** The episode list of a detail page, or the cards of a list page. */
const ITEMS_PAYLOAD = /items\s*:\s*JSON\.parse\(/;
/** The player data of an episode page. */
const PLAYER_PAYLOAD = /vidstackPlayer\(\s*JSON\.parse\(/;

export function createAniZone(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, enums, createCustomBaseUrl, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://anizone.to', customBaseURL);

  const config: ProviderConfig = {
    name: 'AniZone',
    languages: 'en',
    classPath: 'ANIME.AniZone',
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // The master lists an English audio rendition beside the Japanese one, but as a track of the
    // same stream, not as a second server to pick.
    isDubAvailableSeparately: false,
  };

  const pageHeaders = { 'User-Agent': USER_AGENT, 'Accept': 'text/html,application/xhtml+xml' };

  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  /** A title's name, as the site's own `getTitle` picks it: its display name, its main title, then any. */
  const titleOf = (titles: SiteTitles | undefined, main?: string): string => {
    if (titles) {
      const display = text(titles['0']);
      if (display) return display;
    }
    const fallback = text(main);
    if (fallback) return fallback;
    const first = Object.values(titles ?? {})
      .map(text)
      .find((name) => !!name);
    return first ?? '';
  };

  const toFormat = (value: unknown): MediaFormat | undefined => FORMATS[text(value)];

  /** `24:00` as minutes. */
  const toMinutes = (value: unknown): number | undefined => {
    const match = /^(\d{1,3}):([0-5]\d)$/.exec(text(value));
    return match ? Number(match[1]) : undefined;
  };

  /** A `YYYY-MM-DD` air date as the parts FuzzyDate keeps. */
  const toFuzzyDate = (value: unknown): FuzzyDate | undefined => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value));
    return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : undefined;
  };

  /** The episode number a slug names (`12` → 12, a movie's `o2` → 2), or its place in the list. */
  const episodeNumber = (slug: string, index: number): number => {
    const digits = /^[a-z]?(\d{1,4})$/i.exec(slug);
    const number = digits ? Number(digits[1]) : NaN;
    return Number.isFinite(number) && number > 0 ? number : index + 1;
  };

  const cardOf = (card: SiteCard): IAnimeResult | undefined => {
    const slug = text(card.slug);
    const title = titleOf(card.title_list, card.main_title);
    if (!slug || !title) return undefined;
    return {
      id: slug,
      title,
      japaneseTitle: text(card.title_list?.['8']) || undefined,
      url: `${baseUrl}/anime/${slug}`,
      image: text(card.cover) || undefined,
      type: toFormat(card.type),
      status:
        card.is_ongoing === true ? MediaStatus.ONGOING : card.is_ongoing === false ? MediaStatus.COMPLETED : undefined,
      releaseDate: typeof card.start_year === 'number' ? String(card.start_year) : undefined,
      totalEpisodes: typeof card.episode_count === 'number' ? card.episode_count : undefined,
      genres: Array.isArray(card.tags) ? card.tags.map((tag) => text(tag?.name)).filter((name) => !!name) : undefined,
    };
  };

  /** The cards a list page renders, in page order. */
  const cardsOf = (html: string): IAnimeResult[] => {
    const cards = jsonPayload<SiteCard[]>(html, ITEMS_PAYLOAD);
    if (!Array.isArray(cards)) return [];
    const results: IAnimeResult[] = [];
    const seen = new Set<string>();
    for (const card of cards) {
      const result = cardOf(card);
      if (!result || seen.has(result.id)) continue;
      seen.add(result.id);
      results.push(result);
    }
    return results;
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; the site answers one page of 24 whatever the page asked for, and its
   *   paging needs a session cookie this library can't keep, so every page past the first is empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    if (page > 1) return emptySearch(page);
    const wanted = query.trim();
    const url = wanted ? `${baseUrl}/anime?search=${encodeURIComponent(wanted)}` : `${baseUrl}/anime`;
    const { data } = await axios.get(url, { headers: pageHeaders });
    const results = cardsOf(String(data));
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, totalResults: results.length, results };
  };

  const parseTitleId = (id: string): string => {
    const slug = text(String(id))
      .replace(/^https?:\/\/[^/]+\/anime\//i, '')
      .split(/[/?#]/)[0]!;
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[AniZone] Not a title id: ${id} (expected the site's slug)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return slug;
  };

  /** The poster the page shows large, and the one it stretches behind the header. */
  const artwork = ($: CheerioAPI) => {
    const poster = $('img[class*="drop-shadow"]').first().attr('src') || undefined;
    let backdrop: string | undefined;
    $('img.object-cover').each((_, element) => {
      const src = $(element).attr('src');
      if (!backdrop && src) backdrop = src;
    });
    return { poster, backdrop };
  };

  /** The facts the page prints beside the title: its format, its status, its episode count and its year. */
  const facts = ($: CheerioAPI) => {
    let type: MediaFormat | undefined;
    let status: MediaStatus | undefined;
    let totalEpisodes: number | undefined;
    let year: number | undefined;
    $('span.inline-block').each((_, element) => {
      const value = text($(element).text());
      if (!value) return;
      const episodes = /^(\d{1,4})\s+episodes?$/i.exec(value);
      if (episodes) {
        totalEpisodes ??= Number(episodes[1]);
        return;
      }
      if (/^\d{4}$/.test(value)) {
        year ??= Number(value);
        return;
      }
      const mediaStatus = toMediaStatus(value);
      if (mediaStatus && mediaStatus !== MediaStatus.UNKNOWN) {
        status ??= mediaStatus;
        return;
      }
      type ??= toFormat(value);
    });
    return { type, status, totalEpisodes, year };
  };

  /** The synopsis, which the page prints under a screen-reader-only heading. */
  const synopsis = ($: CheerioAPI): string | undefined => {
    let description: string | undefined;
    $('h3').each((_, element) => {
      const heading = $(element);
      if (!/^synopsis$/i.test(text(heading.text()))) return;
      const body = text(heading.parent().children('div').first().text());
      if (body) description = body;
    });
    return description;
  };

  /** @param id a search result's id: the title's slug */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const slug = parseTitleId(id);
    const url = `${baseUrl}/anime/${slug}`;
    const { data } = await axios.get(url, { headers: pageHeaders });
    const html = String(data);

    const titlesMatch = TITLES_PAYLOAD.exec(html);
    const titles = jsonPayload<SiteTitles>(html, TITLES_PAYLOAD);
    if (!titlesMatch || !titles) {
      throw providerError(`[AniZone] The site answered ${id} without a title`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const listed = jsonPayload<SiteEpisode[]>(html, ITEMS_PAYLOAD, titlesMatch.index + titlesMatch[0].length);
    const episodes = (Array.isArray(listed) ? listed : []).filter(
      (episode): episode is SiteEpisode & { slug: string } => typeof episode?.slug === 'string' && !!episode.slug
    );

    const $ = load(html);
    const { poster, backdrop } = artwork($);
    const { type, status, totalEpisodes, year } = facts($);
    const title = titleOf(titles);
    if (!title) {
      throw providerError(`[AniZone] The site answered ${id} without a title`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const entries: IAnimeEpisode[] = episodes.map((episode, index) => ({
      id: `${slug}/${episode.slug}`,
      number: episodeNumber(episode.slug, index),
      title: titleOf(episode.title_list) || undefined,
      description: text(episode.summary) || undefined,
      image: text(episode.snapshot) || text(episode.teaser) || undefined,
      releaseDate: text(episode.air_date) || undefined,
      url: `${url}/${episode.slug}`,
    }));

    // Past its own page size the page stops rendering episodes and waits for a "load more" that
    // needs a session cookie, so the rest are named from the total it prints. The slugs count from
    // 1, and the total is the planned one, so the last few can be episodes the site doesn't have yet.
    const numbered =
      episodes.length >= LISTED_PAGE_SIZE && episodes.every((episode, index) => Number(episode.slug) === index + 1);
    if (numbered && totalEpisodes && totalEpisodes > episodes.length) {
      for (let number = episodes.length + 1; number <= totalEpisodes; number += 1) {
        entries.push({ id: `${slug}/${number}`, number, url: `${url}/${number}` });
      }
    }

    // Every name the site keeps for the title, other than the one it displays: its own display
    // name comes first in its list, so the rest are the alternate titles a search may use.
    const chosen = title.toLowerCase();
    const synonyms: string[] = [];
    for (const name of Object.values(titles)) {
      const value = text(name);
      if (!value || value.toLowerCase() === chosen) continue;
      if (!synonyms.some((known) => known.toLowerCase() === value.toLowerCase())) synonyms.push(value);
    }

    return {
      id: slug,
      title,
      japaneseTitle: text(titles['8']) || undefined,
      synonyms: synonyms.length > 0 ? synonyms : undefined,
      url,
      image: poster,
      cover: backdrop,
      type,
      status,
      description: synopsis($),
      totalEpisodes: totalEpisodes ?? (entries.length || undefined),
      startDate: toFuzzyDate(episodes[0]?.air_date) ?? (year ? { year } : undefined),
      duration: toMinutes(episodes[0]?.duration),
      hasSub: entries.length > 0,
      hasDub: false,
      sub: entries.length,
      dub: 0,
      episodes: entries,
    };
  };

  /** The episode a `<title slug>/<episode slug>` id names. */
  const parseEpisodeId = (episodeId: string) => {
    const match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw providerError(`[AniZone] Not an episode id: ${episodeId} (expected <title slug>/<episode slug>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { slug: match[1]!, episode: match[2]!, path: `${match[1]}/${match[2]}` };
  };

  /** The player data the episode page carries, which its servers and its sources both read. */
  const loadPlayer = async (episodeId: string): Promise<SitePlayer> => {
    const { path } = parseEpisodeId(episodeId);
    return episodePlayers.get(`${baseUrl} ${path}`, async () => {
      const { data } = await axios.get(`${baseUrl}/anime/${path}`, { headers: pageHeaders });
      const player = jsonPayload<SitePlayer>(String(data), PLAYER_PAYLOAD);
      if (!player) {
        throw providerError(`[AniZone] The site answered ${episodeId} without a player`, {
          kind: 'not-found',
          provider: config.name,
        });
      }
      return player;
    });
  };

  /** The one server an episode has: the site's own HLS master, which no embed hides. */
  const serversOf = (player: SitePlayer): IEpisodeServer[] => {
    const stream = text(player.src);
    if (!stream) return [];
    return [{ name: serverName('anizone', 'HLS'), url: stream, label: 'HLS' }];
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param subOrDub accepted for the provider contract; the master lists the audio languages itself
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const servers = serversOf(await loadPlayer(episodeId));
    if (!servers.length) {
      throw providerError(`[AniZone] The episode ${episodeId} has no stream`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers;
  };

  /** Whether a track is a better copy of its language than the one already picked. */
  const preferred = (candidate: SiteSubtitle, current: SiteSubtitle): boolean => {
    if (!!candidate.default !== !!current.default) return !!candidate.default;
    // A signs-and-songs track covers only the opening, the ending and on-screen text; a full one is
    // what a viewer asking for that language wants.
    const forced = (track: SiteSubtitle) => text(track.forced).toLowerCase() === 'yes';
    return forced(current) && !forced(candidate);
  };

  /**
   * The episode's subtitles, one per language: the site lists several tracks per language (a full
   * one and a signs-and-songs one, sometimes more than one release of each).
   */
  const subtitlesOf = (player: SitePlayer): ISubtitle[] => {
    const byLanguage = new Map<string, SiteSubtitle>();
    for (const track of player.subtitles ?? []) {
      const url = text(track?.file);
      if (!url) continue;
      const language = text(track.language) || 'und';
      const current = byLanguage.get(language);
      if (!current || preferred(track, current)) byLanguage.set(language, track);
    }
    return [...byLanguage].map(([language, track]) => ({ lang: language, url: text(track.file) }));
  };

  /** `HH:MM:SS.mmm` as seconds. */
  const toSeconds = (stamp: string): number | undefined => {
    const match = /^(\d{1,3}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(stamp.trim());
    if (!match) return undefined;
    const fraction = match[4] ? Number(`0.${match[4]}`) : 0;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + fraction;
  };

  /**
   * The intro and the outro the episode's chapter list names, which the player can offer to skip.
   * A chapter list that doesn't name them leaves both out.
   */
  const chaptersOf = (player: SitePlayer): Promise<{ intro?: Intro; outro?: Intro }> => {
    const url = text(player.chapter);
    if (!url) return Promise.resolve({});
    return chapterLists.get(url, async () => {
      const { data } = await axios.get(url, { headers: { 'User-Agent': USER_AGENT } });
      const cues: Array<{ start?: number; end?: number; name: string }> = [];
      for (const block of String(data).split(/\r?\n\r?\n/)) {
        const lines = block.split(/\r?\n/).filter((line) => !!line.trim());
        const timing = lines.find((line) => line.includes('-->'));
        if (!timing) continue;
        const [from = '', to = ''] = timing.split('-->').map((part) => part.trim().split(/\s+/)[0] ?? '');
        const start = toSeconds(from);
        const end = toSeconds(to);
        const name = lines[lines.indexOf(timing) + 1]?.trim() ?? '';
        if (start !== undefined && end !== undefined && end > start) cues.push({ start, end, name });
      }
      const named = (pattern: RegExp): Intro | undefined => {
        const cue = cues.find((candidate) => pattern.test(candidate.name));
        return cue ? { start: cue.start!, end: cue.end! } : undefined;
      };
      // The chapter list names the opening "Intro", and the ending "ED", "Ending 01" or "Credits".
      return { intro: named(/^intro\b/i), outro: named(/^(ed|ending|credits|outro)\b/i) };
    });
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param server a server name from fetchEpisodeServers, or the start of one
   * @param subOrDub accepted for the provider contract
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const player = await loadPlayer(episodeId);
    const picked = pickServer(serversOf(player), server);
    const chapters = await chaptersOf(player).catch(() => ({ intro: undefined, outro: undefined }));

    const subtitles = subtitlesOf(player);
    const storyboard = text(player.storyboard);
    if (storyboard) subtitles.push({ lang: 'thumbnails', url: storyboard });

    return {
      // The master lists its audio as separate renditions, so it is handed over whole: its own
      // variants would play without sound.
      sources: [{ url: picked.url, isM3U8: true, quality: 'auto' }],
      subtitles,
      intro: chapters.intro,
      outro: chapters.outro,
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

export type AniZoneProviderInstance = ReturnType<typeof createAniZone>;
