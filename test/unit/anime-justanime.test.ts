import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MediaFormat, MediaStatus, SubOrDub } from '../../src/models';
import type { createJustAnime as CreateJustAnime } from '../../src/providers/anime/justanime/create-justanime';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from './helpers/media-contract';

// Recorded core.justanime.to responses, kept as `{status, json}` (see the fixtures folder).
type Fixture = { status: number; json: any };
type Params = Record<string, string | number>;

const fixture = (name: string): Fixture =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures/anime/justanime', `${name}.json`), 'utf8'));
const body = (name: string) => fixture(name).json;
const recorded = (name: string) => () => {
  const entry = fixture(name);
  if (entry.status >= 400) throw httpError(entry.status, entry.json);
  return entry.json;
};

const httpError = (status: number, data: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });

const API = 'https://core.justanime.to/api';
const SITE = 'https://justanime.to';
const CATALOG = [
  { id: 'momo', name: 'momo' },
  { id: 'onyx', name: 'onyx' },
  { id: 'gigi', name: 'gigi' },
  { id: 'calm', name: 'calm' },
  { id: 'revo', name: 'revo' },
  { id: 'tara', name: 'tara' },
  { id: 'veda', name: 'veda' },
];

/** Answers each API request from the recordings; anything else fails the test. */
function site(overrides: Record<string, (params: Params) => unknown> = {}) {
  const routes: Record<string, (params: Params) => unknown> = {
    [`${API}/search`]: (params) => {
      const query = String(params.query).toLowerCase();
      if (query === 'frieren') return body('search-frieren');
      if (query === 'one piece' && params.page === 2) return body('search-onepiece-p2');
      throw httpError(503, { error: 'Upstream source is temporarily unavailable' });
    },
    [`${API}/servers`]: () => CATALOG,
    [`${API}/anime/16498`]: recorded('info-16498'),
    [`${API}/anime/16498/episodes`]: (params) => {
      if (params.page === 1) return body('episodes-16498');
      throw httpError(400, { error: 'Invalid page number' });
    },
    [`${API}/anime/154587`]: recorded('anime-154587'),
    [`${API}/anime/99999999`]: () => {
      throw httpError(404, { error: 'Anime not found' });
    },
    [`${API}/anime/99999999/episodes`]: () => {
      throw httpError(404, { error: 'Anime not found' });
    },
    [`${API}/watch/16498/episode/1/servers`]: recorded('servers-16498-1'),
    [`${API}/watch/21/episode/1/servers`]: recorded('servers-21-1'),
    ...Object.fromEntries(
      ['momo', 'onyx', 'gigi', 'calm', 'revo', 'tara', 'veda'].map((server) => [
        `${API}/watch/16498/episode/1/${server}`,
        recorded(`watch-16498-1-${server}`),
      ])
    ),
    [`${API}/watch/21/episode/1/calm`]: recorded('watch-21-1-calm'),
    [`${API}/watch/21/episode/1/tara`]: recorded('watch-21-1-tara'),
    ...overrides,
  };
  const get = jest.fn(async (url: string, config: { params?: Params } = {}) => {
    const route = routes[url];
    if (!route) throw new Error(`unexpected request ${url}`);
    return { status: 200, data: route(config.params ?? {}) };
  });
  const head = jest.fn(async (url: string) => {
    if (/animegg\.org\/play\/67942/.test(url)) {
      return {
        request: {
          responseURL: 'https://s189.vidcache.net:8166/play/a20261230fecUCp4ZImB/video.mp4?&cid=1544043',
        },
      };
    }
    return { request: {} };
  });
  return { get, head };
}

/** A provider on the recorded site, from a fresh module (its caches are module-level). */
function justAnime(mock = site(), baseURL?: string) {
  let createJustAnime!: typeof CreateJustAnime;
  jest.isolateModules(() => {
    ({ createJustAnime } = require('../../src/providers/anime/justanime/create-justanime'));
  });
  const ctx = createProviderContext();
  const provider = createJustAnime({ ...ctx, axios: { get: mock.get, head: mock.head } as any }, baseURL);
  return { ...mock, provider };
}

const callsTo = (get: jest.Mock, url: string) => get.mock.calls.filter(([called]) => called === url);

afterEach(() => {
  jest.restoreAllMocks();
});

describe('JustAnime search', () => {
  it('maps the results and page info, and names the site in its Origin header', async () => {
    const { get, provider } = justAnime();

    const page = await provider.search('Frieren');

    expectMediaSearch(page);
    expect(page).toMatchObject({
      currentPage: 1,
      hasNextPage: false,
      totalPages: 1,
      totalResults: 6,
    });
    expect(page.results).toHaveLength(6);
    expect(page.results[0]).toEqual({
      id: '154587',
      title: 'Frieren: Beyond Journey’s End',
      url: `${SITE}/anime/154587/frieren-beyond-journeys-end`,
      image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg',
      type: MediaFormat.TV,
      releaseDate: '2023',
      totalEpisodes: 28,
    });
    expect(get).toHaveBeenCalledWith(`${API}/search`, {
      headers: expect.objectContaining({
        Accept: 'application/json',
        Origin: SITE,
        Referer: `${SITE}/`,
      }),
      params: { query: 'Frieren', page: 1 },
    });
  });

  it('reads a second page and answers a blank query without a request', async () => {
    const { get, provider } = justAnime();

    const second = await provider.search('One Piece', 2);

    expectMediaSearch(second, 2);
    expect(second.currentPage).toBe(2);
    expect(second.hasNextPage).toBe(false);
    expect(second.totalPages).toBe(2);
    expect(second.totalResults).toBe(41);
    expect(second.results[0]).toMatchObject({
      id: '5252',
      title: 'One Piece: Romance Dawn Story',
      type: MediaFormat.OVA,
      releaseDate: '2008',
      totalEpisodes: 1,
    });
    expect(get).toHaveBeenCalledWith(`${API}/search`, expect.objectContaining({ params: { query: 'One Piece', page: 2 } }));

    const before = get.mock.calls.length;
    const blank = await provider.search('   ', 3);
    expect(blank).toEqual({ currentPage: 3, hasNextPage: false, results: [] });
    expect(get).toHaveBeenCalledTimes(before);
  });

  it('wraps a site failure with its status and kind', async () => {
    const { provider } = justAnime();

    await expect(provider.search('zzzz')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'blocked',
      status: 503,
      message: expect.stringContaining("Couldn't search for \"zzzz\""),
    });
  });

  it('derives the API and Origin from a custom base URL with www', async () => {
    const { get, provider } = justAnime(site(), 'https://www.justanime.to/');

    const page = await provider.search('Frieren');

    expect(page.results[0]!.url).toBe('https://www.justanime.to/anime/154587/frieren-beyond-journeys-end');
    expect(get).toHaveBeenCalledWith(`${API}/search`, {
      headers: expect.objectContaining({
        Origin: 'https://www.justanime.to',
        Referer: 'https://www.justanime.to/',
      }),
      params: { query: 'Frieren', page: 1 },
    });
  });
});

describe('JustAnime info', () => {
  it('maps the details, the relations, the recommendations and the episodes', async () => {
    const { get, provider } = justAnime();

    const info = await provider.fetchAnimeInfo('16498');

    expectMediaInfo(info);
    expect(info).toMatchObject({
      id: '16498',
      title: 'Attack on Titan',
      japaneseTitle: '進撃の巨人',
      url: `${SITE}/anime/16498/attack-on-titan`,
      image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-buvcRTBx4NSm.jpg',
      cover: 'https://image.tmdb.org/t/p/w1280/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg',
      type: MediaFormat.TV,
      status: MediaStatus.COMPLETED,
      totalEpisodes: 25,
      genres: ['Action', 'Drama', 'Fantasy', 'Mystery'],
      startDate: { year: 2013, month: 4, day: 7 },
      endDate: { year: 2013, month: 9, day: 28 },
      duration: 24,
      malId: 16498,
      season: 'SPRING',
      isAdult: false,
      hasSub: true,
      hasDub: true,
    });
    expect(info.synonyms).toContain('SnK');
    expect(info.description).toContain('titans');
    expect(info.description).not.toMatch(/<|\r|\n/);
    expect(info.nextAiringEpisode).toBeUndefined();
    expect(info.trailer).toEqual({
      id: 'LHtdKWJdif4',
      site: 'youtube',
      thumbnail: 'https://i.ytimg.com/vi/LHtdKWJdif4/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=LHtdKWJdif4',
    });
    expect(info.relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: '18397',
          title: 'Attack on Titan OVA',
          url: `${SITE}/anime/18397/attack-on-titan-ova`,
          type: MediaFormat.OVA,
          relationType: 'OVA 1',
          releaseDate: '2013',
          image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx18397-AnpwhLkSjYL1.jpg',
        }),
      ])
    );
    expect(info.relations!.length).toBeGreaterThan(1);
    expect(info.relations!.every((relation) => relation.type !== MediaFormat.MANGA)).toBe(true);
    expect(info.recommendations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: '101348',
          title: 'Vinland Saga',
          url: `${SITE}/anime/101348/vinland-saga`,
          type: MediaFormat.TV,
          releaseDate: '2019',
          totalEpisodes: 24,
          image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101348-2fhDFPCuMNiz.jpg',
        }),
      ])
    );

    expect(info.episodes).toHaveLength(25);
    expect(info.episodes![0]).toEqual({
      id: '16498/1',
      number: 1,
      title: 'To You, in 2000 Years: The Fall of Shiganshina (1)',
      description:
        "After one hundred years of peace, humanity is suddenly reminded of the terror of being at the Titans' mercy.",
      image: 'https://image.tmdb.org/t/p/w300/e363TDn4uP8jP7kHAXQfHAs6HTR.jpg',
      releaseDate: '2013-04-07',
      url: `${SITE}/watch/16498/attack-on-titan/episode/1`,
    });
    expect(info.episodes![24]!.number).toBe(25);
    expect(get).toHaveBeenCalledWith(`${API}/anime/16498`, expect.objectContaining({ headers: expect.any(Object) }));
    expect(get).toHaveBeenCalledWith(
      `${API}/anime/16498/episodes`,
      expect.objectContaining({ params: { page: 1 } })
    );
    expect(get).toHaveBeenCalledWith(`${API}/watch/16498/episode/1/servers`, expect.any(Object));
  });

  it('reads every episode page, drops placeholder titles and repeats, and maps next airing', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const pages: Record<number, unknown> = {
      1: {
        currentPage: 1,
        totalPages: 2,
        totalEpisodes: 4,
        episodesPerPage: 100,
        episodes: [
          { number: 1, title: 'Romance Dawn', airDate: '1999-10-20', image: 'https://img.example/1.jpg' },
          { number: 2, title: 'Episode 2', airDate: '1999-11-17' },
        ],
      },
      2: {
        currentPage: 2,
        totalPages: 2,
        totalEpisodes: 4,
        episodes: [
          { number: 2, title: 'Episode 2' },
          { number: 101, title: 'Episode 101' },
          { number: 102, title: 'The Real Title' },
        ],
      },
    };
    const detail = {
      data: {
        id: 21,
        title: { native: 'ワンピース', romaji: 'ONE PIECE', english: 'One Piece' },
        synonyms: ['One Piece', 'ワンピース'],
        description: 'Pirate king<br><br>\r\n(Source: MangaHelpers)',
        coverImage: { large: 'https://img.example/cover.jpg' },
        bannerImage: null,
        format: 'TV',
        status: 'RELEASING',
        episodes: 1200,
        duration: 24,
        season: 'FALL',
        seasonYear: 1999,
        genres: ['Adventure'],
        idMal: 21,
        isAdult: false,
        nextAiringEpisode: { episode: 1123, airingAt: 1_700_003_600 },
        startDate: { year: 1999, month: 10, day: 20 },
        endDate: { year: null, month: null, day: null },
        trailer: null,
        relations: [
          { relationType: 'MANGA', node: { id: 300, format: 'MANGA', title: { english: 'One Piece Manga' } } },
          { relationType: 'SEQUEL', node: { id: 301, format: 'MOVIE', title: { romaji: 'One Piece Film' } } },
        ],
        recommendations: [{ id: 302, type: 'NOVEL', year: 2000, title: { english: 'A Novel' } }],
      },
    };
    const { get, provider } = justAnime(
      site({
        [`${API}/anime/21`]: () => detail,
        [`${API}/anime/21/episodes`]: (params) => {
          const page = pages[Number(params.page)];
          if (!page) throw httpError(400, { error: 'Invalid page number' });
          return page;
        },
        [`${API}/watch/21/episode/1/servers`]: () => ({
          anilistId: 21,
          episode: 1,
          servers: {
            momo: { sub: true, dub: false },
            tara: { hindi: false },
          },
        }),
      })
    );

    const info = await provider.fetchAnimeInfo('21');

    expectMediaInfo(info);
    expect(info).toMatchObject({
      title: 'One Piece',
      description: 'Pirate king (Source: MangaHelpers)',
      image: 'https://img.example/cover.jpg',
      status: MediaStatus.ONGOING,
      totalEpisodes: 4,
      genres: ['Adventure'],
      startDate: { year: 1999, month: 10, day: 20 },
      season: 'FALL',
      isAdult: false,
      hasSub: true,
      hasDub: false,
      nextAiringEpisode: { episode: 1123, airingTime: 1_700_003_600, timeUntilAiring: 3600 },
    });
    expect(info.synonyms).toEqual(['ワンピース']);
    expect(info.endDate).toBeUndefined();
    expect(info.relations).toEqual([
      expect.objectContaining({ id: '301', title: 'One Piece Film', type: MediaFormat.MOVIE, relationType: 'SEQUEL' }),
    ]);
    expect(info.recommendations).toBeUndefined();
    expect(info.episodes).toEqual([
      {
        id: '21/1',
        number: 1,
        title: 'Romance Dawn',
        releaseDate: '1999-10-20',
        image: 'https://img.example/1.jpg',
        url: `${SITE}/watch/21/one-piece/episode/1`,
      },
      {
        id: '21/2',
        number: 2,
        releaseDate: '1999-11-17',
        url: `${SITE}/watch/21/one-piece/episode/2`,
      },
      {
        id: '21/101',
        number: 101,
        url: `${SITE}/watch/21/one-piece/episode/101`,
      },
      {
        id: '21/102',
        number: 102,
        title: 'The Real Title',
        url: `${SITE}/watch/21/one-piece/episode/102`,
      },
    ]);
    expect(get).toHaveBeenCalledWith(`${API}/anime/21/episodes`, expect.objectContaining({ params: { page: 2 } }));
  });

  it('leaves hasSub and hasDub out when the server list fails', async () => {
    const detail = {
      data: {
        id: 154587,
        title: { romaji: 'Sousou no Frieren' },
        format: 'TV',
        status: 'FINISHED',
        episodes: 28,
        startDate: { year: 2023, month: 9 },
        endDate: { year: 2024, month: 3, day: 22 },
      },
    };
    const { provider } = justAnime(
      site({
        [`${API}/anime/154587/episodes`]: () => ({
          currentPage: 1,
          totalPages: 1,
          episodes: [{ number: 1, title: '' }],
        }),
        [`${API}/watch/154587/episode/1/servers`]: () => {
          throw httpError(500, { error: 'boom' });
        },
      })
    );

    const info = await provider.fetchAnimeInfo('154587');

    expectMediaInfo(info);
    expect(info.title).toBe('Frieren: Beyond Journey’s End');
    expect(info.startDate).toEqual({ year: 2023, month: 9, day: 29 });
    expect(info.endDate).toEqual({ year: 2024, month: 3, day: 22 });
    expect(info.hasSub).toBeUndefined();
    expect(info.hasDub).toBeUndefined();
    expect(info.episodes).toEqual([
      { id: '154587/1', number: 1, url: `${SITE}/watch/154587/frieren-beyond-journeys-end/episode/1` },
    ]);
  });

  it('separates an unknown title (not-found) from a network failure (network)', async () => {
    const { provider } = justAnime();

    await expect(provider.fetchAnimeInfo('99999999')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      status: 404,
    });
    await expect(provider.fetchAnimeInfo('not-an-id')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
    const offline = justAnime(
      site({
        [`${API}/anime/16498`]: () => {
          throw Object.assign(new Error('getaddrinfo ENOTFOUND core.justanime.to'), { code: 'ENOTFOUND' });
        },
      })
    );
    await expect(offline.provider.fetchAnimeInfo('16498')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'network',
    });
  });
});

describe('JustAnime servers', () => {
  it('lists a server per physical server and audio it has, in catalog then audio order', async () => {
    const { provider } = justAnime();

    const servers = await provider.fetchEpisodeServers('16498/1', SubOrDub.SUB);

    expectServers(servers);
    expect(servers).toEqual([
      {
        name: 'justanime-momo-sub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Momo Sub',
        isDub: false,
      },
      {
        name: 'justanime-momo-dub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Momo Dub',
        isDub: true,
      },
      {
        name: 'justanime-onyx-sub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Onyx Sub',
        isDub: false,
      },
      {
        name: 'justanime-onyx-dub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Onyx Dub',
        isDub: true,
      },
      {
        name: 'justanime-gigi-sub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Gigi Sub',
        isDub: false,
      },
      {
        name: 'justanime-gigi-dub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Gigi Dub',
        isDub: true,
      },
      {
        name: 'justanime-calm-sub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Calm Sub',
        isDub: false,
      },
      {
        name: 'justanime-calm-dub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Calm Dub',
        isDub: true,
      },
      {
        name: 'justanime-revo-sub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Revo Sub',
        isDub: false,
      },
      {
        name: 'justanime-revo-dub',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Revo Dub',
        isDub: true,
      },
      {
        name: 'justanime-tara-hindi',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Tara Hindi',
        isDub: true,
      },
      {
        name: 'justanime-veda-hindi',
        url: `${SITE}/watch/16498/x/episode/1`,
        label: 'Veda Hindi',
        isDub: true,
      },
    ]);
  });

  it('skips false audio flags, such as tara and calm dub on One Piece', async () => {
    const { get, provider } = justAnime();

    const servers = await provider.fetchEpisodeServers('21/1', SubOrDub.SUB);

    expectServers(servers);
    expect(servers.map((server) => server.name)).toEqual([
      'justanime-momo-sub',
      'justanime-momo-dub',
      'justanime-onyx-sub',
      'justanime-onyx-dub',
      'justanime-gigi-sub',
      'justanime-gigi-dub',
      'justanime-calm-sub',
      'justanime-revo-sub',
      'justanime-revo-dub',
      'justanime-veda-hindi',
    ]);

    // The catalog is cached: the second call only asks for the flags.
    await provider.fetchEpisodeServers('16498/1', SubOrDub.SUB);
    expect(callsTo(get, `${API}/servers`)).toHaveLength(1);
  });

  it('rejects a bad episode id and an episode with no server as not-found', async () => {
    const { provider } = justAnime(
      site({
        [`${API}/watch/16498/episode/2/servers`]: () => ({
          anilistId: 16498,
          episode: 2,
          servers: { momo: { sub: false, dub: false }, tara: { hindi: false } },
        }),
      })
    );

    await expect(provider.fetchEpisodeServers('16498', SubOrDub.SUB)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
    await expect(provider.fetchEpisodeServers('16498/0', SubOrDub.SUB)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
    await expect(provider.fetchEpisodeServers('16498/2', SubOrDub.SUB)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
  });
});

describe('JustAnime sources', () => {
  it('maps an HLS server: headers, subtitles without the storyboard, intro and outro', async () => {
    const { head, provider } = justAnime();

    const sources = await provider.fetchEpisodeSources('16498/1', 'justanime-momo-sub');

    expectSources(sources);
    expect(sources.sources).toEqual([
      {
        url: expect.stringMatching(/^https:\/\/fetch1\.nexabloom\.top\/anime\/.+master\.m3u8\?token=/),
        quality: 'auto',
        isM3U8: true,
      },
    ]);
    expect(sources.headers).toEqual({ Referer: 'https://megaplay.buzz/' });
    expect(sources.intro).toEqual({ start: 138, end: 215 });
    expect(sources.outro).toEqual({ start: 1452, end: 1542 });
    expect(sources.subtitles?.map((subtitle) => subtitle.lang)).toEqual([
      'English',
      'English 2',
      'English (- (Crunchyroll))',
      'Portuguese',
      'Spanish',
    ]);
    expect(sources.subtitles?.every((subtitle) => /\.vtt$/.test(subtitle.url))).toBe(true);
    expect(head).not.toHaveBeenCalled();
  });

  it('picks the named audio by default or raw server id', async () => {
    const { get, provider } = justAnime();

    await provider.fetchEpisodeSources('16498/1');
    expect(callsTo(get, `${API}/watch/16498/episode/1/momo`)).toHaveLength(1);

    const dub = await provider.fetchEpisodeSources('16498/1', undefined, SubOrDub.DUB);
    expectSources(dub);
    expect(dub.sources[0]!.url).toMatch(/^https:\/\//);
    expect(callsTo(get, `${API}/watch/16498/episode/1/momo`)).toHaveLength(1);

    const prefixed = await provider.fetchEpisodeSources('16498/1', 'justanime-momo', SubOrDub.DUB);
    expect(prefixed.sources[0]!.url).toMatch(/^https:\/\//);

    const hindi = await provider.fetchEpisodeSources('16498/1', 'tara');
    expectSources(hindi);
    expect(hindi.headers).toEqual({ Referer: 'https://ravok.buzz/' });
    expect(hindi.subtitles).toBeUndefined();
    expect(hindi.intro).toEqual({ start: 137, end: 234 });
    expect(hindi.outro).toEqual({ start: 1452, end: 1542 });
  });

  it('resolves gigi MP4 redirects with HEAD and keeps its Referer', async () => {
    const { get, head, provider } = justAnime();

    const sources = await provider.fetchEpisodeSources('16498/1', 'justanime-gigi-sub');

    expectSources(sources);
    expect(sources.sources).toEqual([
      {
        url: 'https://s189.vidcache.net:8166/play/a20261230fecUCp4ZImB/video.mp4?&cid=1544043',
        quality: '360p',
        isM3U8: false,
      },
    ]);
    expect(sources.headers).toEqual({ Referer: 'https://www.animegg.org/' });
    expect(sources.subtitles).toBeUndefined();
    expect(sources.intro).toBeUndefined();
    expect(head).toHaveBeenCalledWith(
      'https://www.animegg.org/play/67942/video.mp4',
      expect.objectContaining({
        headers: expect.objectContaining({
          Referer: 'https://www.animegg.org/',
          'User-Agent': expect.any(String),
        }),
      })
    );
    expect(get).toHaveBeenCalledWith(`${API}/watch/16498/episode/1/gigi`, expect.any(Object));
  });

  it('keeps a player URL when HEAD fails', async () => {
    const mock = site();
    mock.head.mockRejectedValue(new Error('network down'));
    const { provider } = justAnime(mock);

    const sources = await provider.fetchEpisodeSources('16498/1', 'justanime-gigi-sub');

    expectSources(sources);
    expect(sources.sources[0]!.url).toBe('https://www.animegg.org/play/67942/video.mp4');
  });

  it('keeps calm Origin and Referer, and revo subtitle URLs with their query', async () => {
    const { provider } = justAnime();

    const calm = await provider.fetchEpisodeSources('16498/1', 'justanime-calm-sub');
    expectSources(calm);
    expect(calm.headers).toEqual({
      Referer: 'https://krussdomi.com/',
      Origin: 'https://krussdomi.com',
    });
    expect(calm.subtitles?.map((subtitle) => subtitle.lang)).toEqual(['English']);
    expect(calm.sources.every((source) => source.isM3U8)).toBe(true);
    expect(calm.intro).toBeUndefined();

    const revo = await provider.fetchEpisodeSources('16498/1', 'justanime-revo-sub');
    expectSources(revo);
    expect(revo.headers).toEqual({ Referer: 'https://flixcloud.cc/' });
    expect(revo.subtitles?.length).toBeGreaterThan(0);
    for (const subtitle of revo.subtitles!) {
      expect(subtitle.url).toMatch(/^https:\/\/core\.justanime\.to\/api\/hls\/sub\.vtt\?u=.*&e=.*&s=/);
    }
    expect(revo.intro).toBeDefined();
    expect(revo.outro).toBeDefined();
  });

  it('caches the server flags and the watch response between calls', async () => {
    const { get, provider } = justAnime();

    await provider.fetchEpisodeServers('16498/1', SubOrDub.SUB);
    await provider.fetchEpisodeSources('16498/1', 'justanime-momo-sub');
    await provider.fetchEpisodeSources('16498/1', 'justanime-momo-dub');

    expect(callsTo(get, `${API}/watch/16498/episode/1/servers`)).toHaveLength(1);
    expect(callsTo(get, `${API}/watch/16498/episode/1/momo`)).toHaveLength(1);
    expect(callsTo(get, `${API}/servers`)).toHaveLength(1);
  });

  it('fails as not-found when the server is not on the episode, the audio is null, or the track has no source', async () => {
    const momo = body('watch-16498-1-momo');
    const { provider } = justAnime(
      site({
        [`${API}/watch/16498/episode/1/momo`]: () => ({ sub: null, dub: momo.dub, exp: momo.exp }),
        [`${API}/watch/16498/episode/1/veda`]: () => ({
          hindi: { sources: [], headers: { Referer: 'https://play.zephyrix.org/' } },
          exp: momo.exp,
        }),
        [`${API}/watch/16498/episode/1/tara`]: () => {
          throw httpError(404, { error: 'Not available on this server' });
        },
      })
    );

    await expect(
      provider.fetchEpisodeSources('21/1', 'justanime-tara-hindi')
    ).rejects.toMatchObject({ name: 'ProviderError', kind: 'not-found' });
    await expect(provider.fetchEpisodeSources('16498/1', 'justanime-momo-sub')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
    await expect(provider.fetchEpisodeSources('16498/1', 'justanime-veda-hindi')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
    await expect(provider.fetchEpisodeSources('16498/1', 'justanime-nonexistent-sub')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
  });

  it('wraps a 404 from the watch endpoint as not-found', async () => {
    const { provider } = justAnime(
      site({
        [`${API}/watch/16498/episode/1/tara`]: () => {
          throw httpError(404, { error: 'Not available on this server' });
        },
      })
    );

    await expect(provider.fetchEpisodeSources('16498/1', 'justanime-tara-hindi')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      status: 404,
    });
  });
});
