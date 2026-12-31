import {
  type IEpisodeServer,
  type IMovieEpisode,
  type IMovieInfo,
  type IMovieResult,
  type ISearch,
  type ISource,
  type IVideo,
  type ProviderConfig,
  type ProviderContext,
  type TvType,
} from '../../../models';
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';

// a.111477.xyz — a huge open directory of direct movie/TV files, organised as
//   /movies/<Title> (<Year>)/<file>.{mp4,mkv}
//   /tvs/<Show>/Season <N>/<...SxxExx...>.{mp4,mkv}
// The listing host (a.111477.xyz) is open, so search and the file lists are plain GETs. The files
// themselves 307-redirect to a Cloudflare-challenged proxy (p.111477.xyz/bulk?u=…), so playback needs
// a cf_clearance cookie: the app's hidden WebView solves the "Just a moment" managed challenge
// (NativeConsumet.makeGetRequestWithWebView) and the cookie + matching User-Agent are handed to the
// player. Only the metadata is verifiable in Node; the stream is device-only.

interface IndexEntry {
  folder: string; // the exact path segment, e.g. "(500) Days of Summer (2009)" or "Breaking Bad"
  title: string; // normalised for matching
  display: string; // the human title without the year
  year?: string;
}

// One directory entry: the data-url verbatim (percent-encoded, used to build the proxy URL) and its decoded form.
interface Entry {
  raw: string; // the data-url attribute as served, e.g. "/movies/%23Alive%20%282020%29/file.mkv"
  path: string; // decodeURIComponent(raw), for VIDEO/SxxExx matching and display
}

// The listing host (a.111477.xyz) isn't Cloudflare-gated, so a realistic mobile UA is enough for it
// (and for Node, where the device UA can't be read). The proxy path uses the device WebView's real UA
// instead (getDefaultUserAgent), so the cf_clearance cookie, the WebView that earns it and the player
// that replays it all agree with the engine's client hints — a desktop UA on a mobile WebView is the
// mismatch Cloudflare fails a challenge on.
const LISTING_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const PROXY_ROOT = 'https://p.111477.xyz/';
// The directory site builds `bulk?u=<rawUrl>` by plain concatenation (its downloadViaProxy): the scheme and slashes
// stay literal and the path keeps the percent-encoding its data-url already carries (spaces as %20, "#" as %23). The
// proxy reads `u` verbatim — it does not URL-decode it — so a fully percent-encoded value (encodeURIComponent of the
// whole URL, "://" becoming %3A%2F%2F) is a broken URL to it and is refused with "Lease error". So pass the raw URL
// through unchanged, exactly as the site does.
const proxyUrl = (rawUrl: string): string => `${PROXY_ROOT}bulk?u=${rawUrl}`;
const VIDEO = /\.(mp4|mkv|avi|webm|mov)$/i;
const SE = /[Ss](\d{1,2})[._ ]?[Ee](\d{1,3})/;
const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// One parse of each top-level index per app session (the lists are large but change slowly).
const indexCache: Record<string, { at: number; entries: IndexEntry[] }> = {};
const INDEX_TTL = 6 * 60 * 60 * 1000;

const MOVIE_ID = /^movie\/(.+)$/;
const TV_ID = /^tv\/(.+?)(?:\$s(\d{1,3})-e(\d{1,4}))?$/;

export function createOpenDir(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl } = ctx;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://a.111477.xyz', customBaseURL);

  const config: ProviderConfig = {
    name: 'OpenDir',
    languages: 'en',
    classPath: 'MOVIES.OpenDir',
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set<TvType>([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  const pageHeaders = { 'User-Agent': LISTING_UA, 'Accept-Encoding': 'gzip' };

  // The device WebView's own User-Agent, read once and reused. The proxy's cf_clearance cookie is
  // bound to the UA that earned it, so the WebView, the player and the viewer's visible check must all
  // send this exact string. Falls back to a realistic mobile UA off-device (Node/Jest, or iOS before
  // the probe answers).
  let deviceUserAgent: string | undefined;
  const fileUserAgent = async (): Promise<string> => {
    if (deviceUserAgent) return deviceUserAgent;
    try {
      const ua = await ctx.NativeConsumet.getDefaultUserAgent();
      deviceUserAgent = ua.length > 0 ? ua : LISTING_UA;
    } catch {
      deviceUserAgent = LISTING_UA;
    }
    return deviceUserAgent;
  };

  /**
   * A directory listing's `data-url` entries, split into dirs and files. Each keeps the raw data-url (used verbatim
   * to build the proxy URL) and its decoded form (for matching and display).
   */
  const listing = async (path: string): Promise<{ dirs: Entry[]; files: Entry[] }> => {
    const { data } = await axios.get(`${baseUrl}${path}`, { headers: pageHeaders });
    const html = String(data);
    const entries: Entry[] = [...html.matchAll(/data-url="([^"]+)"/g)].map((m) => {
      const raw = m[1]!;
      let decoded: string;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
      return { raw, path: decoded };
    });
    const dirs: Entry[] = [];
    const files: Entry[] = [];
    for (const entry of entries) (entry.path.endsWith('/') ? dirs : files).push(entry);
    return { dirs, files };
  };

  /** The movie or TV index, parsed once and cached. `kind` is `movies` or `tvs`. */
  const loadIndex = async (kind: 'movies' | 'tvs'): Promise<IndexEntry[]> => {
    const cached = indexCache[kind];
    if (cached && Date.now() - cached.at < INDEX_TTL) return cached.entries;
    const { dirs } = await listing(`/${kind}/`);
    const prefix = `/${kind}/`;
    const entries: IndexEntry[] = dirs.map((dir) => {
      const folder = dir.path.slice(prefix.length).replace(/\/$/, '');
      const yearMatch = /\((\d{4})\)\s*$/.exec(folder);
      const display = folder.replace(/\s*\(\d{4}\)\s*$/, '').trim();
      return { folder, title: norm(display), display, year: yearMatch?.[1] };
    });
    indexCache[kind] = { at: Date.now(), entries };
    return entries;
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; the whole catalogue comes in one index, so later pages are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const wanted = norm(query);
    if (!wanted || page > 1) return emptySearch(page);
    const [movies, tv] = await Promise.all([loadIndex('movies'), loadIndex('tvs')]);
    const hit = (e: IndexEntry) => e.title === wanted || e.title.includes(wanted) || wanted.includes(e.title);
    const results: IMovieResult[] = [];
    for (const e of movies.filter(hit).slice(0, 30)) {
      results.push({
        id: `movie/${e.folder}`,
        title: e.display,
        url: `${baseUrl}/movies/${encodeURIComponent(e.folder)}/`,
        type: TvTypeEnum.MOVIE,
        releaseDate: e.year,
      });
    }
    for (const e of tv.filter(hit).slice(0, 30)) {
      results.push({
        id: `tv/${e.folder}`,
        title: e.display,
        url: `${baseUrl}/tvs/${encodeURIComponent(e.folder)}/`,
        type: TvTypeEnum.TVSERIES,
        releaseDate: e.year,
      });
    }
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, results };
  };

  /** @param mediaId a search result's id (`movie/<folder>` or `tv/<folder>`) */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    const movie = MOVIE_ID.exec(mediaId);
    if (movie && !mediaId.startsWith('tv/')) {
      const folder = movie[1]!;
      return {
        id: mediaId,
        title: folder.replace(/\s*\(\d{4}\)\s*$/, '').trim(),
        url: `${baseUrl}/movies/${encodeURIComponent(folder)}/`,
        type: TvTypeEnum.MOVIE,
        releaseDate: /\((\d{4})\)\s*$/.exec(folder)?.[1],
        episodes: [{ id: mediaId, title: folder, url: `${baseUrl}/movies/${encodeURIComponent(folder)}/`, number: 1 }],
      };
    }
    const tv = TV_ID.exec(mediaId);
    if (!tv) {
      throw providerError(`[OpenDir] Not a media id: ${mediaId}`, { kind: 'not-found', provider: config.name });
    }
    const show = tv[1]!;
    const showPath = `/tvs/${encodeURIComponent(show)}/`;
    const { dirs } = await listing(showPath);
    const seasonDirs = dirs
      .map((d) => d.path.replace(/\/$/, '').split('/').pop() || '')
      .filter((name) => /season/i.test(name));
    const episodes: IMovieEpisode[] = [];
    const seen = new Set<string>();
    // The host rate-limits bursts (HTTP 429), so season folders are read one at a time.
    for (const seasonName of seasonDirs) {
      const { files } = await listing(`${showPath}${encodeURIComponent(seasonName)}/`);
      for (const file of files) {
        const name = file.path.split('/').pop() || '';
        if (!VIDEO.test(name)) continue;
        const se = SE.exec(name);
        if (!se) continue;
        const season = Number(se[1]);
        const number = Number(se[2]);
        const id = `tv/${show}$s${String(season).padStart(2, '0')}-e${String(number).padStart(2, '0')}`;
        if (seen.has(id)) continue;
        seen.add(id);
        episodes.push({
          id,
          season,
          number,
          title: `Episode ${number}`,
          url: `${baseUrl}${showPath}${encodeURIComponent(seasonName)}/`,
        });
      }
    }
    episodes.sort((a, b) => a.season! - b.season! || a.number! - b.number!);
    return {
      id: mediaId,
      title: show,
      url: `${baseUrl}${showPath}`,
      type: TvTypeEnum.TVSERIES,
      episodes,
    };
  };

  const fetchEpisodeServers = async (): Promise<IEpisodeServer[]> => [
    { name: 'opendir-direct', url: baseUrl, label: 'OpenDir' },
  ];

  /** The resolution label a release filename carries, best-effort. */
  const qualityOf = (name: string): string =>
    /2160p|\b4k\b|uhd/i.test(name)
      ? '2160p'
      : /1080p/i.test(name)
        ? '1080p'
        : /720p/i.test(name)
          ? '720p'
          : /480p/i.test(name)
            ? '480p'
            : 'auto';

  // mp4 plays on iOS and Android; mkv is Android-only. Prefer mp4, then 1080p, then the smaller file.
  const rank = (name: string): number => {
    let score = 0;
    if (/\.mp4$/i.test(name)) score += 100;
    if (/1080p/i.test(name)) score += 40;
    else if (/720p/i.test(name)) score += 30;
    else if (/2160p/i.test(name)) score += 10; // 4K/HEVC-10bit: heavy, many devices can't decode
    if (/x265|hevc|h265/i.test(name)) score += 5;
    if (/remux/i.test(name)) score -= 20; // huge
    return score;
  };

  /**
   * @param episodeId an episode id from fetchMediaInfo
   * The file list is read from the open listing host; the chosen files are served through the
   * Cloudflare-fronted proxy, so the app's WebView solves the challenge once and the cf_clearance
   * cookie (with the User-Agent it was issued for) is returned for the player to send.
   */
  const fetchEpisodeSources = async (episodeId: string): Promise<ISource> => {
    let files: Entry[] = [];
    const movie = MOVIE_ID.exec(episodeId);
    if (movie && !episodeId.startsWith('tv/')) {
      files = (await listing(`/movies/${encodeURIComponent(movie[1]!)}/`)).files;
    } else {
      const tv = TV_ID.exec(episodeId);
      if (!tv || !tv[2] || !tv[3]) {
        throw providerError(`[OpenDir] Not an episode id: ${episodeId}`, { kind: 'not-found', provider: config.name });
      }
      const show = tv[1]!;
      const season = Number(tv[2]);
      const episode = Number(tv[3]);
      const { dirs } = await listing(`/tvs/${encodeURIComponent(show)}/`);
      const seasonName = dirs
        .map((d) => d.path.replace(/\/$/, '').split('/').pop() || '')
        .find((name) => /season/i.test(name) && Number(/(\d{1,2})/.exec(name)?.[1] ?? -1) === season);
      if (!seasonName) {
        throw providerError(`[OpenDir] No season ${season} for ${show}`, { kind: 'not-found', provider: config.name });
      }
      const all = (await listing(`/tvs/${encodeURIComponent(show)}/${encodeURIComponent(seasonName)}/`)).files;
      files = all.filter((f) => {
        const se = SE.exec(f.path.split('/').pop() || '');
        return se && Number(se[1]) === season && Number(se[2]) === episode;
      });
    }

    const videos = files
      .filter((f) => VIDEO.test(f.path))
      .sort((a, b) => rank(b.path.split('/').pop()!) - rank(a.path.split('/').pop()!));
    if (!videos.length) {
      throw providerError(`[OpenDir] No video file for ${episodeId}`, { kind: 'not-found', provider: config.name });
    }

    // Solve the proxy's Cloudflare challenge once, at the device's own User-Agent so the cookie it
    // earns matches the engine's client hints; the cookie is bound to that UA and the device IP.
    const ua = await fileUserAgent();
    let cookies = '';
    try {
      const res = await ctx.NativeConsumet.makeGetRequestWithWebView(PROXY_ROOT, { 'User-Agent': ua });
      cookies = res?.cookies ?? '';
    } catch {
      // No WebView (Node/Jest) or the challenge didn't settle: still return the URLs, which play only
      // where the player already holds clearance (e.g. after the viewer passes the check in-app).
    }

    const sources: IVideo[] = videos.slice(0, 6).map((file) => ({
      // The raw data-url (percent-encoded path) appended to the host, exactly as the site's downloadViaProxy builds it
      url: proxyUrl(`${baseUrl}${file.raw}`),
      quality: qualityOf(file.path.split('/').pop()!),
      isM3U8: false,
    }));
    const headers: Record<string, string> = { 'User-Agent': ua, 'Referer': `${baseUrl}/` };
    if (cookies) headers.Cookie = cookies;
    return { sources, headers };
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

export type OpenDirProviderInstance = ReturnType<typeof createOpenDir>;
