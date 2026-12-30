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
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';
import { resolveWithWebView } from '../../common/web-view';

// vidplay.top (and its mirrors vidplay.tv, vidplay.org). A server-rendered catalogue ("watchopolis"
// template) whose player resolves the stream only in a browser: clicking a server runs an in-page
// ajax that injects an embed, and the embed's own JavaScript fetches the HLS. Reproducing that
// outside a browser isn't practical, so sources are captured with the app's hidden WebView
// (resolveWithWebView): load the watch page, click play, and take the `.m3u8` the player fetches.
// That needs the native getStreamWithWebView (Android; iOS pending), so playback runs only in the app.
//
// Ids are the site's own paths: `movie/<movieSlug>` (`movie/52422-watch-inception-2010-online`),
// `tv/<seriesSlug>` (`tv/from-online-free`) for a series, and `tv/<seriesSlug>$sNN-eNN` for an episode.

/** A media id: `movie/<slug>` or `tv/<slug>`, optionally with a `$sNN-eNN` episode suffix. */
const MOVIE_ID = /^movie\/([A-Za-z0-9-]+)$/;
const TV_ID = /^tv\/([A-Za-z0-9-]+?)(?:\$s(\d{1,3})-e(\d{1,4}))?$/;
/** The 4-digit year a movie slug ends with (`...-2010-online`). */
const SLUG_YEAR = /-(\d{4})-online$/;

export function createVidplay(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, enums, createCustomBaseUrl, USER_AGENT } = ctx;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://vidplay.top', customBaseURL);

  const config: ProviderConfig = {
    name: 'VidPlay',
    languages: 'en',
    classPath: 'MOVIES.VidPlay',
    logo: `${baseUrl}/fav-192.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set<TvType>([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);

  const pageHeaders = { 'User-Agent': USER_AGENT, 'Referer': `${baseUrl}/` };
  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  const movieUrl = (slug: string): string => `${baseUrl}/movie/${slug}`;
  const seriesUrl = (slug: string): string => `${baseUrl}/watchseries/${slug}`;
  const episodeUrl = (slug: string, season: number, episode: number): string =>
    `${seriesUrl(slug)}/season/${season}/episode/${episode}`;

  /** The path segment of a `/movie/<slug>` or `/watchseries/<slug>` href, or '' for anything else. */
  const idFromHref = (href: string): string => {
    const movie = /\/movie\/([A-Za-z0-9-]+)/.exec(href);
    if (movie) return `movie/${movie[1]}`;
    // A series card links to the show, not an episode, so there is no /season/ part.
    const series = /\/watchseries\/([A-Za-z0-9-]+?)(?:\/|$)/.exec(href);
    if (series && !/\/season\//.test(href)) return `tv/${series[1]}`;
    return '';
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; search answers one page, so later pages are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const wanted = query.trim();
    if (!wanted || page > 1) return emptySearch(page);
    const { data } = await axios.get(`${baseUrl}/index.php?menu=search&query=${encodeURIComponent(wanted)}`, {
      headers: pageHeaders,
    });
    const $ = load(String(data));
    const results: IMovieResult[] = [];
    const seen = new Set<string>();
    // Each result is an anchor wrapping a poster <img class="hoverZoomLink">; its href names the
    // title and its `title` attribute / the image's alt carries the name.
    $('img.hoverZoomLink').each((_, img) => {
      const anchor = $(img).closest('a');
      const href = text(anchor.attr('href'));
      const id = idFromHref(href);
      if (!id || seen.has(id)) return;
      const title =
        text($(img).attr('alt')) ||
        text(anchor.attr('title'))
          .replace(/^\s*Watch\s+/i, '')
          .replace(/\s*\(\d{4}\)\s*$/, '');
      if (!title) return;
      seen.add(id);
      const isMovie = id.startsWith('movie/');
      const year = isMovie ? SLUG_YEAR.exec(href)?.[1] : undefined;
      // Posters lazy-load: the real cover is in data-src, with a relative placeholder in src.
      const poster = text($(img).attr('data-src')) || text($(img).attr('src'));
      results.push({
        id,
        title,
        url: isMovie ? movieUrl(id.slice('movie/'.length)) : seriesUrl(id.slice('tv/'.length)),
        image: /^https?:\/\//.test(poster) ? poster : undefined,
        type: isMovie ? TvTypeEnum.MOVIE : TvTypeEnum.TVSERIES,
        releaseDate: year,
      });
    });
    if (!results.length) return emptySearch(page);
    return { currentPage: 1, hasNextPage: false, results };
  };

  /** The page's title, poster and synopsis for the fields a card doesn't carry. */
  const metadataOf = ($: CheerioAPI, fallback: string) => ({
    title:
      text($('meta[property="og:title"]').attr('content'))
        .replace(/^\s*Watch\s+/i, '')
        .replace(/\s+Free Online.*$/i, '')
        .replace(/\s+\(\d{4}\).*$/, '')
        .replace(/\s+Online Streaming.*$/i, '') || fallback,
    image: $('meta[property="og:image"]').attr('content') || undefined,
    description: text($('.ploting').text()) || text($('meta[property="og:description"]').attr('content')) || undefined,
  });

  /** @param mediaId a search result's id (`movie/<slug>` or `tv/<slug>`) */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    const id = text(mediaId);
    const movie = MOVIE_ID.exec(id);
    if (movie) {
      const slug = movie[1]!;
      const url = movieUrl(slug);
      const $ = load(String((await axios.get(url, { headers: pageHeaders })).data));
      const meta = metadataOf(
        $,
        slug
          .replace(SLUG_YEAR, '')
          .replace(/^\d+-watch-/, '')
          .replace(/-/g, ' ')
      );
      return {
        id,
        title: meta.title,
        url,
        image: meta.image,
        description: meta.description,
        type: TvTypeEnum.MOVIE,
        releaseDate: SLUG_YEAR.exec(slug)?.[1],
        episodes: [{ id, title: meta.title, url, number: 1 }],
      };
    }

    const tv = TV_ID.exec(id);
    if (!tv) {
      throw providerError(`[VidPlay] Not a media id: ${mediaId} (expected movie/<slug> or tv/<slug>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const slug = tv[1]!;
    const url = seriesUrl(slug);
    const $ = load(String((await axios.get(url, { headers: pageHeaders })).data));
    const meta = metadataOf($, slug.replace(/-online-free$/, '').replace(/-/g, ' '));
    const episodes: IMovieEpisode[] = [];
    const seen = new Set<string>();
    $('a.dynamic-ep-link[href]').each((_, el) => {
      const season = Number($(el).attr('data-season'));
      const number = Number($(el).attr('data-episode'));
      if (!season || !number) return;
      const episodeId = `tv/${slug}$s${String(season).padStart(2, '0')}-e${String(number).padStart(2, '0')}`;
      if (seen.has(episodeId)) return;
      seen.add(episodeId);
      episodes.push({
        id: episodeId,
        season,
        number,
        title:
          text($(el).find('.tv_episode_name').text()).replace(/^\d{4}-\d{2}-\d{2}\s*-\s*/, '') || `Episode ${number}`,
        url: episodeUrl(slug, season, number),
      });
    });
    return {
      id,
      title: meta.title,
      url,
      image: meta.image,
      description: meta.description,
      type: TvTypeEnum.TVSERIES,
      episodes,
    };
  };

  /** The watch page the WebView capture loads for an episode id. */
  const watchUrlOf = (episodeId: string): string => {
    const id = text(episodeId);
    const movie = MOVIE_ID.exec(id);
    if (movie) return movieUrl(movie[1]!);
    const tv = TV_ID.exec(id);
    if (tv && tv[2] && tv[3]) return episodeUrl(tv[1]!, Number(tv[2]), Number(tv[3]));
    throw providerError(`[VidPlay] Not an episode id: ${episodeId}`, { kind: 'not-found', provider: config.name });
  };

  /** @param episodeId an episode id from fetchMediaInfo (a movie's is its media id) */
  const fetchEpisodeServers = async (episodeId: string): Promise<IEpisodeServer[]> => [
    { name: 'vidplay-vplay', url: watchUrlOf(episodeId), label: 'VidPlay' },
  ];

  /**
   * @param episodeId an episode id from fetchMediaInfo
   * The watch page is opened in the hidden WebView, a server is started, and its player's `.m3u8` is
   * captured. The stream plays with the vidplay referer its CDN expects.
   */
  const fetchEpisodeSources = async (episodeId: string): Promise<ISource> =>
    resolveWithWebView(ctx, watchUrlOf(episodeId), {
      match: '\\.m3u8',
      clickSelector: '.ajaxlink_vplay',
      referer: `${baseUrl}/`,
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

export type VidplayProviderInstance = ReturnType<typeof createVidplay>;
