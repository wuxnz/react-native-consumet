import type { CheerioAPI } from 'cheerio';
import {
  type IEpisodeServer,
  type IMovieEpisode,
  type IMovieInfo,
  type IMovieResult,
  type ISearch,
  type ISource,
  type ProviderConfig,
  type ProviderContext,
  type TvType,
} from '../../../models';
import { mapLimit } from '../../common/concurrency';
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// A FlixHQ-themed site (flixhqz.net and its rotating mirrors). Plain requests, no sign-in; the catalogue
// is server-rendered and the player resolves server-side:
// - search: /search/<query>?page=<n>, a page of cards; /livesearch?q= is the lighter autocomplete.
// - info: /watch-movie/<slug>/ (a movie is its own episode) or /watch-series/<slug>/ (its episodes link
//   to /episode/<slug>/sNN-eNN/).
// - servers: every watch/episode page carries a `data-token`; POST it to /ajax/ajax.php as `players=<token>`
//   and the site answers a JSON server list (`[{name, link}]`), each `link` a file-host embed.
// - sources: the embeds are packed-JWPlayer pages (Vidmoly/kaembed and the like), which the StreamWish
//   extractor reads to an HLS stream with its subtitles. videasy embeds are left to other extensions.

/** A server as /ajax/ajax.php lists it. */
interface SiteServer {
  name?: string;
  link?: string;
  en_sub?: number;
}

/** The media id grammar, built and read only here. */
const MOVIE_ID = /^movie\/([a-z0-9-]+)$/i;
const SERIES_ID = /^series\/([a-z0-9-]+)$/i;
/** A series episode id: `series/<slug>$sNN-eNN`. */
const EPISODE_ID = /^series\/([a-z0-9-]+)\$(s\d{1,3}-e\d{1,4})$/i;
/** The season and episode numbers an `/episode/.../sNN-eNN/` path names. */
const SS_EP = /s(\d{1,3})-e(\d{1,4})/i;

/**
 * The embed hosts whose JWPlayer page names its HLS in a plain `sources:[{file:"…m3u8"}]`, which the
 * provider reads directly (the Vidmoly family). The site's other servers — its own `/e/` player
 * (`name: "FlixHQ"`), which only redirects through client-side JavaScript, and videasy — resolve in
 * a browser, so they are left out: a listed server that can't play would only dead-end the viewer.
 */
const RESOLVABLE_HOST = /kaembed|vidmoly/i;

/** A page's server list, by its `data-token`. */
const serverLists = ttlCache<SiteServer[]>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (list) => list.length > 0,
});

export function createFlixHQ(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, enums, createCustomBaseUrl, PolyURL, USER_AGENT } = ctx;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://flixhqz.net', customBaseURL);

  const config: ProviderConfig = {
    name: 'FlixHQ',
    languages: 'en',
    classPath: 'MOVIES.FlixHQ',
    logo: `${baseUrl}/images/group_1/logo.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set<TvType>([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);

  const pageHeaders = {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml',
    'Referer': `${baseUrl}/`,
  };
  const ajaxHeaders = {
    'User-Agent': USER_AGENT,
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'Referer': `${baseUrl}/`,
  };

  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  const getHtml = async (url: string): Promise<string> => String((await axios.get(url, { headers: pageHeaders })).data);

  /** The year a `...-2026-watch-online` slug names. */
  const slugYear = (slug: string): string | undefined => /-(\d{4})-watch-online$/.exec(slug)?.[1];

  /** A watch href's `{ type, slug }` (`/watch-movie/<slug>/` or `/watch-series/<slug>/`); undefined otherwise. */
  const parseHref = (href: string): { type: 'movie' | 'series'; slug: string } | undefined => {
    const match = /\/watch-(movie|series)\/([a-z0-9-]+)\/?(?:[?#]|$)/i.exec(href);
    if (!match) return undefined;
    return { type: match[1]!.toLowerCase() as 'movie' | 'series', slug: match[2]! };
  };

  /** A `/livesearch` result card (`a.nav-item`). */
  const cardOf = ($: CheerioAPI, el: any): IMovieResult | undefined => {
    const anchor = $(el);
    const parsed = parseHref(anchor.attr('href') || '');
    const title = text(anchor.find('.film-name').first().text()) || text(anchor.find('.film-poster-img').attr('title'));
    if (!parsed || !title) return undefined;
    const year = text(anchor.find('.film-infor span').first().text());
    return {
      id: `${parsed.type}/${parsed.slug}`,
      title,
      url: `${baseUrl}/watch-${parsed.type}/${parsed.slug}/`,
      image:
        anchor.find('.film-poster-img').attr('src') || anchor.find('.film-poster-img').attr('data-src') || undefined,
      type: parsed.type === 'series' ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
      releaseDate: (/^\d{4}$/.test(year) ? year : undefined) ?? slugYear(parsed.slug),
    };
  };

  /** The cards `/livesearch` returns for a raw query, in order, each once. */
  const livesearch = async (q: string): Promise<IMovieResult[]> => {
    const { data } = await axios.get(`${baseUrl}/livesearch?q=${encodeURIComponent(q)}`, {
      headers: { ...pageHeaders, 'X-Requested-With': 'XMLHttpRequest' },
    });
    const $ = load(String(data));
    const results: IMovieResult[] = [];
    const seen = new Set<string>();
    $('a.nav-item[href*="/watch-"]').each((_, el) => {
      const card = cardOf($, el);
      if (!card || seen.has(card.id)) return;
      seen.add(card.id);
      results.push(card);
    });
    return results;
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; `/livesearch` answers one page of top matches, so later pages are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const wanted = query.replace(/\s+/g, ' ').trim();
    if (!wanted || page > 1) return emptySearch(page);

    // `/livesearch` matches the query as a near-literal substring of the title (punctuation and all),
    // while callers search with a punctuation-stripped title (consumet's `searchTerm`), so a title
    // like "The Hunger Games: Sunrise on the Reaping" arrives as "the hunger games sunrise on the
    // reaping" and matches nothing. Fall back to shorter prefixes until it answers, then let the
    // caller pick by title and year. (The path `/search/<query>` ignores its query, so it is unusable.)
    const words = wanted.split(' ');
    const forms = [...new Set([wanted, words.slice(0, 3).join(' '), words.slice(0, 2).join(' '), words[0]!])].filter(
      Boolean
    );
    let results: IMovieResult[] = [];
    for (const form of forms) {
      results = await livesearch(form);
      if (results.length) break;
    }
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, results };
  };

  /** The page's metadata (title, poster, synopsis) for the fields a card doesn't carry. */
  const metadataOf = ($: CheerioAPI) => ({
    title:
      text($('meta[property="og:title"]').attr('content'))
        .replace(/^\s*Watch\s+/i, '')
        .replace(/\s*(?:Watch Online|FlixHQ|HD online|\(\d{4}\)).*$/i, '') ||
      text($('h1, .heading-name').first().text()),
    image: $('meta[property="og:image"]').attr('content') || undefined,
    description: text($('meta[property="og:description"]').attr('content')) || text($('.description').first().text()),
  });

  /** The episodes a series page lists, keyed by the season and number in each `/episode/.../sNN-eNN/` href. */
  const episodesOf = ($: CheerioAPI, slug: string): IMovieEpisode[] => {
    const episodes: IMovieEpisode[] = [];
    const seen = new Set<string>();
    $('a.eps-item').each((_, el) => {
      const anchor = $(el);
      const href = anchor.attr('href') || '';
      const match = SS_EP.exec(href);
      if (!match) return;
      const season = Number(match[1]);
      const number = Number(match[2]);
      const marker = `s${match[1]}-e${match[2]}`.toLowerCase();
      if (seen.has(marker)) return;
      seen.add(marker);
      episodes.push({
        id: `series/${slug}$${marker}`,
        season,
        number,
        title: text(anchor.attr('title')).replace(/^Eps\s*\d+\s*:\s*/i, '') || `Episode ${number}`,
        url: `${baseUrl}${href.replace(/^https?:\/\/[^/]+/, '')}`,
      });
    });
    return episodes.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0));
  };

  /** @param mediaId a search result's id (`movie/<slug>` or `series/<slug>`) */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    const movie = MOVIE_ID.exec(mediaId);
    const series = SERIES_ID.exec(mediaId);
    if (!movie && !series) {
      throw providerError(`[FlixHQ] Not a media id: ${mediaId} (expected movie/<slug> or series/<slug>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const type = movie ? 'movie' : 'series';
    const slug = (movie ?? series)![1]!;
    const url = `${baseUrl}/watch-${type}/${slug}/`;
    const $ = load(await getHtml(url));
    const meta = metadataOf($);

    const info: IMovieInfo = {
      id: mediaId,
      title: meta.title || slug.replace(/-/g, ' '),
      url,
      image: meta.image,
      description: meta.description || undefined,
      type: type === 'series' ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
      releaseDate: slugYear(slug),
    };

    if (type === 'movie') {
      info.episodes = [{ id: mediaId, title: info.title as string, url, number: 1 }];
    } else {
      info.episodes = episodesOf($, slug);
    }
    return info;
  };

  /** The watch/episode page URL an episode id names. */
  const episodeUrl = (episodeId: string): string => {
    const movie = MOVIE_ID.exec(episodeId);
    if (movie) return `${baseUrl}/watch-movie/${movie[1]}/`;
    const episode = EPISODE_ID.exec(episodeId);
    if (episode) return `${baseUrl}/episode/${episode[1]}/${episode[2]!.toLowerCase()}/`;
    throw providerError(`[FlixHQ] Not an episode id: ${episodeId}`, { kind: 'not-found', provider: config.name });
  };

  /** The `players` token a watch/episode page carries, which its server list is fetched by. */
  const pageToken = ($: CheerioAPI): string => text($('[data-token]').first().attr('data-token'));

  /** The servers the page's token resolves to, cached so servers and sources share one round trip. */
  const loadServers = async (episodeId: string): Promise<SiteServer[]> => {
    const url = episodeUrl(episodeId);
    const token = pageToken(load(await getHtml(url)));
    if (!token) {
      throw providerError(`[FlixHQ] The page for ${episodeId} carries no players token`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    // /ajax/ajax.php keys the token by kind: a movie posts `players`, a series episode `players_show`.
    const key = MOVIE_ID.test(episodeId) ? 'players' : 'players_show';
    return serverLists.get(`${baseUrl} ${key} ${token}`, async () => {
      const { data } = await axios.post(`${baseUrl}/ajax/ajax.php`, `${key}=${encodeURIComponent(token)}`, {
        headers: ajaxHeaders,
      });
      const list: SiteServer[] = Array.isArray(data) ? data : data ? [data] : [];
      return list.filter((server) => RESOLVABLE_HOST.test(text(server.link)));
    });
  };

  /** The servers of `list` as episode servers, named `<site>-<label>`. */
  const serversOf = (list: SiteServer[]): Array<IEpisodeServer & { link: string }> =>
    list.flatMap((server) => {
      const link = text(server.link);
      if (!link) return [];
      const label = text(server.name) || 'FlixHQ';
      return [{ name: serverName('flixhq', label), url: link, link, label }];
    });

  /**
   * @param episodeId an episode id from fetchMediaInfo
   */
  const fetchEpisodeServers = async (episodeId: string): Promise<IEpisodeServer[]> => {
    const servers = serversOf(await loadServers(episodeId));
    if (!servers.length) {
      throw providerError(`[FlixHQ] The page for ${episodeId} listed no playable servers`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers.map(({ name, url, label }) => ({ name, url, label }));
  };

  /** A master-playlist URL in an embed page's JWPlayer config. */
  const M3U8 = /https?:\/\/[^\s"'\\]+?\.m3u8[^\s"'\\]*/;

  /**
   * A server's embed read to a stream. The embeds (Vidmoly/kaembed and the like) are JWPlayer pages
   * that name the HLS master in a plain `sources:[{file:"…m3u8"}]`, with the captions beside it; the
   * origin CDN gates the stream on the embed's referer, which the player sends with the source.
   */
  const extract = async (link: string): Promise<ISource> => {
    const origin = new PolyURL(link).origin;
    const { data } = await axios.get(link, {
      headers: { 'User-Agent': USER_AGENT, 'Referer': `${baseUrl}/`, 'Origin': baseUrl },
    });
    const html = String(data);
    const stream = M3U8.exec(html)?.[0];
    if (!stream) {
      throw providerError(`[FlixHQ] The embed at ${origin} named no stream`, { provider: config.name });
    }
    const subtitles = [...html.matchAll(/file:\s*"([^"]+\.(?:vtt|srt))"\s*,\s*label:\s*"([^"]+)"/g)].map((m) => ({
      url: m[1]!,
      lang: m[2]!,
    }));
    return {
      sources: [{ url: stream, isM3U8: true, quality: 'auto' }],
      subtitles: subtitles.length ? subtitles : undefined,
      headers: { Referer: `${origin}/` },
    };
  };

  /**
   * @param episodeId an episode id from fetchMediaInfo
   * @param _mediaId unused: the episode id names the title
   * @param server a server name from fetchEpisodeServers, or the start of one; the first that plays when omitted
   */
  const fetchEpisodeSources = async (episodeId: string, _mediaId?: string, server?: string): Promise<ISource> => {
    const servers = serversOf(await loadServers(episodeId));
    if (!servers.length) {
      throw providerError(`[FlixHQ] The page for ${episodeId} listed no playable servers`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const wanted = server?.toLowerCase();
    const named = wanted ? servers.filter((s) => s.name.toLowerCase().startsWith(wanted)) : servers;
    const ordered = named.length ? named : servers;

    // Try each server in turn: a file host that fails to read leaves the others to play.
    const results = await mapLimit(ordered, 1, async (candidate): Promise<ISource | undefined> => {
      try {
        const source = await extract(candidate.link);
        return source.sources.length ? source : undefined;
      } catch {
        return undefined;
      }
    });
    const source = results.find((result): result is ISource => !!result);
    if (source) return source;

    // None read: pickServer throws its error naming the servers there are.
    return extract(pickServer(servers, server).link);
  };

  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeSources,
    fetchEpisodeServers,
  };
}

export type FlixHQProviderInstance = ReturnType<typeof createFlixHQ>;
