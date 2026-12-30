import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MediaFormat, MediaStatus, SubOrDub } from '../../src/models';
import type { createYenime as CreateYenime } from '../../src/providers/anime/yenime/create-yenime';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from './helpers/media-contract';

// Recorded api.tenrai.org, yenime.net and player.yenime.net responses, kept as `{status, json}`.
type Fixture = { status: number; json: any };
type Route = () => unknown;

const fixture = (name: string): Fixture =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures/anime/yenime', `${name}.json`), 'utf8'));
const body = (name: string) => fixture(name).json;
const recorded = (name: string): Route => () => {
  const entry = fixture(name);
  if (entry.status >= 400) throw httpError(entry.status, entry.json);
  return entry.json;
};

const httpError = (status: number, data: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });

const API = 'https://api.tenrai.org/v1';
const SITE = 'https://yenime.net';
const PLAYER = 'https://player.yenime.net';

/** Answers each recorded request; anything else fails the test. */
function site(overrides: Record<string, Route> = {}) {
  const routes: Record<string, Route> = {
    [`${API}/anime?q=Cowboy%20Bebop&page=1`]: recorded('search-cowboy-bebop'),
    [`${API}/anime?q=naruto&page=1`]: recorded('search-naruto-p1'),
    [`${API}/anime?q=naruto&page=2`]: recorded('search-naruto-p2'),
    [`${API}/anime/1`]: recorded('info-1'),
    [`${API}/anime/999999999`]: recorded('info-notfound'),
    [`${SITE}/api/episodes/1`]: recorded('episodes-1'),
    [`${SITE}/api/episodes/999999999`]: recorded('episodes-notfound'),
    [`${PLAYER}/anime-src/mal/1/1`]: recorded('player-1-1'),
    [`${PLAYER}/anime-src/mal/1/999`]: recorded('player-1-999'),
    ...overrides,
  };
  const get = jest.fn(async (url: string) => {
    const route = routes[url];
    if (!route) throw new Error(`unexpected request ${url}`);
    return { status: 200, data: route() };
  });
  return { get };
}

/** A provider on the recorded site, from a fresh module (its source cache is module-level). */
function yenime(mock = site(), baseURL?: string) {
  let createYenime!: typeof CreateYenime;
  jest.isolateModules(() => {
    ({ createYenime } = require('../../src/providers/anime/yenime/create-yenime'));
  });
  const ctx = createProviderContext();
  const provider = createYenime({ ...ctx, axios: { get: mock.get } as any }, baseURL);
  return { ...mock, provider };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Yenime search', () => {
  it('maps the results from the MAL metadata', async () => {
    const { provider } = yenime();

    const page = await provider.search('Cowboy Bebop');

    expectMediaSearch(page);
    const bebop = page.results.find((result) => result.id === '1');
    expect(bebop).toEqual({
      id: '1',
      title: 'Cowboy Bebop',
      japaneseTitle: 'カウボーイビバップ',
      url: 'https://yenime.net/anime/1',
      image: 'https://cdn.myanimelist.net/images/anime/4/19644l.jpg',
      type: MediaFormat.TV,
      status: MediaStatus.COMPLETED,
      rating: 8.75,
      releaseDate: '1998',
      totalEpisodes: 26,
    });
  });

  it('reads pagination and a second page', async () => {
    const { provider } = yenime();

    const first = await provider.search('naruto', 1);
    expectMediaSearch(first);
    expect(first.currentPage).toBe(1);
    expect(first.hasNextPage).toBe(true);
    expect(first.results).toHaveLength(25);
    expect(first.results[0]!.id).toBe('20');
    expect(first.results[0]!.title).toBe('Naruto');

    const second = await provider.search('naruto', 2);
    expectMediaSearch(second, 2);
    expect(second.currentPage).toBe(2);
    expect(second.hasNextPage).toBe(false);
  });

  it('answers a blank query without a request', async () => {
    const { get, provider } = yenime();

    const page = await provider.search('   ');

    expect(page.results).toHaveLength(0);
    expect(page.hasNextPage).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('Yenime fetchAnimeInfo', () => {
  it('maps the details and the episode list', async () => {
    const { provider } = yenime();

    const info = await provider.fetchAnimeInfo('1');

    expectMediaInfo(info);
    expect(info.id).toBe('1');
    expect(info.malId).toBe(1);
    expect(info.title).toBe('Cowboy Bebop');
    expect(info.japaneseTitle).toBe('カウボーイビバップ');
    expect(info.synonyms).toEqual(['カウボーイビバップ']);
    expect(info.type).toBe(MediaFormat.TV);
    expect(info.status).toBe(MediaStatus.COMPLETED);
    expect(info.rating).toBe(8.75);
    expect(info.season).toBe('SPRING');
    expect(info.startDate).toEqual({ year: 1998, month: 4, day: 3 });
    expect(info.endDate).toEqual({ year: 1999, month: 4, day: 24 });
    // Genres fold in MAL's themes and demographics.
    expect(info.genres).toEqual(['Action', 'Award Winning', 'Sci-Fi', 'Adult Cast', 'Space']);
    expect(info.studios).toEqual(['Sunrise']);

    expect(info.hasSub).toBe(true);
    expect(info.hasDub).toBe(true);
    expect(info.sub).toBe(26);
    expect(info.dub).toBe(26);
    expect(info.totalEpisodes).toBe(26);
    expect(info.episodes).toHaveLength(26);
    expect(info.episodes![0]).toMatchObject({
      id: '1/1',
      number: 1,
      title: 'Asteroid Blues',
      isFiller: false,
      url: 'https://yenime.net/anime/1/1',
    });
    expect(info.episodes![0]!.image).toMatch(/^https:\/\//);
    expect(info.episodes![25]!.id).toBe('1/26');
    expect(info.episodes![25]!.number).toBe(26);
  });

  it('rejects a title the API does not have', async () => {
    const { provider } = yenime();

    await expect(provider.fetchAnimeInfo('999999999')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
  });

  it('opens a title the episode service has not indexed, with no episodes', async () => {
    const { provider } = yenime(
      site({
        [`${API}/anime/1`]: recorded('info-1'),
        [`${SITE}/api/episodes/1`]: recorded('episodes-notfound'),
      })
    );

    const info = await provider.fetchAnimeInfo('1');

    expect(info.episodes).toHaveLength(0);
    expect(info.hasSub).toBe(false);
    expect(info.hasDub).toBe(false);
    // Falls back to MAL's planned episode count.
    expect(info.totalEpisodes).toBe(26);
  });
});

describe('Yenime servers and sources', () => {
  it('lists the subbed stream and unwraps it to the direct origin', async () => {
    const { provider } = yenime();

    const servers = await provider.fetchEpisodeServers('1/1', SubOrDub.SUB);
    expectServers(servers);
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ name: 'yenime-sub', label: 'Japanese', isDub: false });
    // The neonflix proxy URL is decoded to the origin CDN path it wraps.
    expect(servers[0]!.url).not.toContain('neonflix');
    expect(servers[0]!.url).toMatch(/^https:\/\/.+\.m3u8$/);

    const sources = await provider.fetchEpisodeSources('1/1', 'yenime-sub', SubOrDub.SUB);
    expectSources(sources);
    expect(sources.sources).toHaveLength(1);
    expect(sources.sources[0]!.isM3U8).toBe(true);
    expect(sources.sources[0]!.url).toBe(servers[0]!.url);
    // The CDN gates the stream on this referer, which the player sends with every request.
    expect(sources.headers).toEqual({ Referer: 'https://megaplay.buzz/' });

    expect(sources.intro).toEqual({ start: 49, end: 144 });
    expect(sources.outro).toEqual({ start: 1357, end: 1451 });
  });

  it('keeps one subtitle per language, as an ISO code and a direct file', async () => {
    const { provider } = yenime();

    const sources = await provider.fetchEpisodeSources('1/1', undefined, SubOrDub.SUB);

    // Six tracks (four English, two German) collapse to one per language.
    const languages = sources.subtitles!.map((subtitle) => subtitle.lang);
    expect(languages).toEqual(['en', 'de']);
    // The default full English track wins over the signs-and-songs and alternate ones.
    const english = sources.subtitles!.find((subtitle) => subtitle.lang === 'en')!;
    expect(english.url).toContain('track_0_English_5.1');
    // Every file is the direct host, not the proxy.
    expect(sources.subtitles!.every((subtitle) => /^https:\/\//.test(subtitle.url))).toBe(true);
    expect(sources.subtitles!.some((subtitle) => subtitle.url.includes('neonflix'))).toBe(false);
  });

  it('offers the dubbed stream apart from the subbed one', async () => {
    const { provider } = yenime();

    const servers = await provider.fetchEpisodeServers('1/1', SubOrDub.DUB);
    expect(servers[0]).toMatchObject({ name: 'yenime-dub', label: 'English', isDub: true });

    const sources = await provider.fetchEpisodeSources('1/1', undefined, SubOrDub.DUB);
    expectSources(sources);
    expect(sources.sources[0]!.isM3U8).toBe(true);
  });

  it('rejects an episode the player service has no stream for', async () => {
    const { provider } = yenime();

    await expect(provider.fetchEpisodeServers('1/999', SubOrDub.SUB)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
  });

  it('rejects an id that is not <mal id>/<episode number>', async () => {
    const { provider } = yenime();

    await expect(provider.fetchEpisodeSources('not-an-id')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
    });
  });
});
