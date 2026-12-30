import type { CheerioAPI } from 'cheerio';
import {
  type IAnimeEpisode,
  type IAnimeInfo,
  type IAnimeResult,
  type IEpisodeServer,
  type ISearch,
  type ISource,
  type IVideo,
  type ProviderCapabilities,
  type ProviderConfig,
  type ProviderContext,
  type SubOrDub,
} from '../../../models';
import { finalUrl } from '../../../extractors/file-hosts';
import { providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { emptySearch } from '../../common/search';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// animegg.org, a server-rendered site on Bootstrap and jQuery: plain requests, no sign-in, no captcha.
// - search: /search/?q=<query>, every match on one page (`one piece` answers 78, `naruto` 55).
// - info: /series/<slug>, with the cover, the facts it prints, the genres and its episode list.
// - servers: the episode page (/<slug>) lists one mirror per audio, each an /embed/<id> iframe.
// - sources: the embed page names its MP4 files in `var videoSources = […]`, one per quality. Each is
//   an /play/<id>/video.mp4 that answers a 302 to vidcache.net, whose URL serves the file only to a
//   client that sends a Referer.
//
// Every title is a series page, films included: a film has no episodes and no player, so it lists
// none. There are no subtitles to read, and no intro or outro times.

/** What a page prints beside the title, from its `Episodes:` and `Status` lines. */
interface SiteFacts {
  totalEpisodes?: number;
  status?: ReturnType<typeof toMediaStatus>;
}

/** A video file the embed page names: `{file: "/play/240624/video.mp4?for=…", label: "480p"}`. */
interface SiteFile {
  file: string;
  label: string;
}

/** A title id: the site's series slug (`solo-leveling-season-2`). */
const TITLE_ID = /^[a-z0-9][a-z0-9-]{0,150}$/;
/** An episode id: the site's episode slug (`shingeki-no-kyojin-episode-25`). */
const EPISODE_ID = /^[a-z0-9][a-z0-9-]{0,150}?-episode-\d{1,4}(?:[.-]\d{1,2})?$/;
/** The audio an episode page offers, as its `data-version` spells it. */
const AUDIO_LABELS: Record<string, string> = { subbed: 'Subbed', dubbed: 'Dubbed', raw: 'Raw' };

/** A page the provider reads twice: the episode page (servers) and the embed (sources). */
const pages = ttlCache<string>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (html) => html.length > 0,
});

export function createAnimegg(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, enums, createCustomBaseUrl, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://www.animegg.org', customBaseURL);

  const config: ProviderConfig = {
    name: 'Animegg',
    languages: 'en',
    classPath: 'ANIME.Animegg',
    logo: `${baseUrl}/images/animegg-favicon.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // An episode lists its subbed and dubbed mirrors as separate servers.
    isDubAvailableSeparately: true,
  };

  const pageHeaders = { 'User-Agent': USER_AGENT, 'Accept': 'text/html,application/xhtml+xml' };

  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  /** The series slug of a `/series/<slug>` href, or undefined for any other link. */
  const seriesSlug = (href: string | undefined): string | undefined =>
    /^\/series\/([a-z0-9][a-z0-9-]{0,150})$/.exec(text(href))?.[1];

  /** The episode slug of an episode href (`/shingeki-no-kyojin-episode-25#dubbed` names `…-episode-25`). */
  const episodeSlug = (href: string | undefined): string | undefined =>
    /^\/([a-z0-9][a-z0-9-]{0,150}?-episode-\d{1,4}(?:[.-]\d{1,2})?)(?:#|$)/.exec(text(href))?.[1];

  /** The episode number a slug ends with (`shingeki-no-kyojin-episode-25` → 25), or its place in the list. */
  const episodeNumber = (slug: string, index: number): number => {
    const digits = /-episode-(\d{1,4})(?:[.-]\d{1,2})?$/.exec(slug);
    const number = digits ? Number(digits[1]) : NaN;
    return Number.isFinite(number) && number > 0 ? number : index + 1;
  };

  /** The facts a page prints beside the title. */
  const factsOf = (plain: string): SiteFacts => {
    const episodes = /Episodes:\s*(\d{1,5})/i.exec(plain);
    const status = /Status\s*:\s*(Ongoing|Completed|Hiatus|Cancelled|Not yet aired)/i.exec(plain);
    return {
      totalEpisodes: episodes ? Number(episodes[1]) : undefined,
      status: status ? toMediaStatus(status[1]) : undefined,
    };
  };

  /** The other names a series page prints on its `Alternate Titles` line. */
  const synonymsOf = ($: CheerioAPI): string[] => {
    const line = $('div.first p.infoami span')
      .map((_, element) => text($(element).text()))
      .get()
      .find((entry) => /^Alt(?:ernate)? Titles\s*:/i.test(entry));
    if (!line) return [];
    return line
      .replace(/^Alt(?:ernate)? Titles\s*:/i, '')
      .split(',')
      .map((name) => name.trim())
      .filter((name) => !!name);
  };

  /** The cards a search page renders, in page order. */
  const cardsOf = ($: CheerioAPI): IAnimeResult[] => {
    const results: IAnimeResult[] = [];
    const seen = new Set<string>();
    $('a.mse').each((_, element) => {
      const card = $(element);
      const slug = seriesSlug(card.attr('href'));
      if (!slug || seen.has(slug)) return;
      const title = text(card.find('h2').first().text());
      if (!title) return;
      seen.add(slug);
      // The card prints its facts in a `<p>` holding `<div>`s, which a browser's parser lifts out of
      // it, so they are read from the card's own text.
      const facts = factsOf(text(card.text()));
      results.push({
        id: slug,
        title,
        url: `${baseUrl}/series/${slug}`,
        image: text(card.find('img').first().attr('src')) || undefined,
        status: facts.status,
        totalEpisodes: facts.totalEpisodes,
      });
    });
    return results;
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; the site answers every match on one page, so the rest are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    const wanted = query.trim();
    if (page > 1 || !wanted) return emptySearch(page);
    const { data } = await axios.get(`${baseUrl}/search/`, { params: { q: wanted }, headers: pageHeaders });
    const results = cardsOf(load(String(data)));
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, totalResults: results.length, results };
  };

  const parseTitleId = (id: string): string => {
    const slug = text(String(id))
      .replace(/^https?:\/\/[^/]+\/series\//i, '')
      .split(/[/?#]/)[0]!;
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[Animegg] Not a title id: ${id} (expected the series slug)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return slug;
  };

  const parseEpisodeId = (episodeId: string): string => {
    const slug = text(String(episodeId))
      .replace(/^https?:\/\/[^/]+\//i, '')
      .split(/[/?#]/)[0]!;
    if (!EPISODE_ID.test(slug)) {
      throw providerError(`[Animegg] Not an episode id: ${episodeId} (expected the episode page's slug)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return slug;
  };

  /** @param id a search result's id: the series slug */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const slug = parseTitleId(id);
    const url = `${baseUrl}/series/${slug}`;
    const { data } = await axios.get(url, { headers: pageHeaders });
    const $ = load(String(data));

    const title = text($('div.first h1').first().text()) || text($('h1').first().text());
    if (!title) {
      throw providerError(`[Animegg] The site answered ${id} without a title`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const facts = factsOf(text($('div.first').first().text()));
    const genres = $('ul.tagscat li a')
      .map((_, element) => text($(element).text()))
      .get()
      .filter((name) => !!name);

    // The page lists its episodes newest first; the app reads them in order.
    const episodes: IAnimeEpisode[] = [];
    const seen = new Set<string>();
    let sub = 0;
    let dub = 0;
    $('ul.newmanga li').each((index, element) => {
      const item = $(element);
      const episode = episodeSlug(item.find('a.anm_det_pop').first().attr('href'));
      if (!episode || seen.has(episode)) return;
      seen.add(episode);
      if (item.find('.btn-subbed').length > 0) sub += 1;
      if (item.find('.btn-dubbed').length > 0) dub += 1;
      episodes.push({
        id: episode,
        number: episodeNumber(episode, index),
        title: text(item.find('i.anititle').first().text()) || undefined,
        url: `${baseUrl}/${episode}`,
      });
    });
    episodes.sort((left, right) => left.number - right.number);

    const synonyms = synonymsOf($);

    return {
      id: slug,
      title,
      synonyms: synonyms.length ? synonyms : undefined,
      url,
      image: text($('div.media img.media-object').first().attr('src')) || undefined,
      status: facts.status,
      description: text($('p.ptext').first().text()) || undefined,
      totalEpisodes: facts.totalEpisodes ?? (episodes.length || undefined),
      genres,
      hasSub: sub > 0,
      hasDub: dub > 0,
      sub,
      dub,
      episodes,
    };
  };

  /** A page, kept for the next call; a request the site stalls is tried once more. */
  const loadPage = (url: string, referer?: string): Promise<string> =>
    pages.get(url, async () => {
      const headers = referer ? { ...pageHeaders, Referer: referer } : pageHeaders;
      try {
        const { data } = await axios.get(url, { headers });
        return String(data);
      } catch {
        const { data } = await axios.get(url, { headers });
        return String(data);
      }
    });

  /** The episode page, which lists one mirror per audio it has. */
  const episodePage = (episodeId: string): Promise<string> => loadPage(`${baseUrl}/${parseEpisodeId(episodeId)}`);

  /** The mirrors the episode page lists: its own player per audio, subbed first. */
  const serversOf = async (episodeId: string): Promise<IEpisodeServer[]> => {
    const $ = load(await episodePage(episodeId));
    const servers: IEpisodeServer[] = [];
    const seen = new Set<string>();
    $('#videos a[data-id]').each((_, element) => {
      const anchor = $(element);
      const embed = text(anchor.attr('data-id'));
      if (!embed || seen.has(embed)) return;
      seen.add(embed);
      const version = text(anchor.attr('data-version')).toLowerCase() || 'subbed';
      servers.push({
        name: serverName('animegg', version),
        url: `${baseUrl}/embed/${embed}`,
        label: AUDIO_LABELS[version] ?? version,
        isDub: version === 'dubbed',
      });
    });
    return servers;
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param subOrDub accepted for the provider contract; the page lists the audio it has as servers
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const servers = await serversOf(episodeId);
    if (!servers.length) {
      throw providerError(`[Animegg] The episode ${episodeId} listed no server`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers;
  };

  /** The embed page, which names the MP4 files behind its player. */
  const embedPage = (embedUrl: string): Promise<string> => loadPage(embedUrl, `${baseUrl}/`);

  /** The files an embed page names, in page order. */
  const filesOf = (html: string): SiteFile[] => {
    const block = /var\s+videoSources\s*=\s*(\[[\s\S]*?\])\s*;/.exec(html);
    if (!block) return [];
    const files: SiteFile[] = [];
    for (const entry of block[1]!.matchAll(/\{[^{}]*\}/g)) {
      const file = /file\s*:\s*"([^"]*)"/.exec(entry[0])?.[1];
      const label = /label\s*:\s*"([^"]*)"/.exec(entry[0])?.[1];
      if (!file) continue;
      files.push({ file, label: text(label) });
    }
    return files;
  };

  /**
   * The vidcache.net URL a `/play/<id>/video.mp4` answers with, which serves the file itself. It
   * refuses a request without a Referer, and `/play` mints a fresh token on every call, so a player
   * that can't follow the redirect gets the `/play` URL instead.
   */
  const resolveStream = async (playUrl: string, referer: string): Promise<string> => {
    try {
      const response = await axios.head(playUrl, {
        headers: { 'User-Agent': USER_AGENT, 'Referer': referer },
      });
      const url = finalUrl(response, playUrl);
      return /^https?:\/\//i.test(url) ? url : playUrl;
    } catch {
      return playUrl;
    }
  };

  /** A quality label's height, so the best file is first (`1080p` → 1080, `auto` → 0). */
  const qualityRank = (quality: string): number => {
    const match = /\b(\d{3,4})p\b/i.exec(quality);
    return match ? Number(match[1]) : 0;
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param server a server name from fetchEpisodeServers, or the start of one
   * @param subOrDub picks the dubbed mirror when the episode has one and no server was named
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const servers = await serversOf(episodeId);
    const preferred =
      server ?? (subOrDub === SubOrDubEnum.DUB ? servers.find((entry) => entry.isDub)?.name : undefined);
    const picked = pickServer(servers, preferred);

    const files = filesOf(await embedPage(picked.url));
    if (!files.length) {
      throw providerError(`[Animegg] The player for ${episodeId} named no file`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const referer = `${baseUrl}/`;
    const sources: IVideo[] = await Promise.all(
      files.map(async ({ file, label }): Promise<IVideo> => {
        const playUrl = /^https?:\/\//i.test(file) ? file : `${baseUrl}${file}`;
        return { url: await resolveStream(playUrl, referer), quality: label || 'auto' };
      })
    );
    sources.sort((left, right) => qualityRank(right.quality!) - qualityRank(left.quality!));

    return { sources, headers: { Referer: referer } };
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

export type AnimeggProviderInstance = ReturnType<typeof createAnimegg>;
