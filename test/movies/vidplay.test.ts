import { VidPlay } from '../../src/providers/movies/vidplay/vidplay';
import { TvType } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const vidplay = new VidPlay();

// The live site rate-limits rapid searches (returning an empty page), so retry a search that comes
// back empty. In the app a search is one request per query, not a burst, so this is test-only.
const searchResilient = async (query: string) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await vidplay.search(query);
    if (result.results.length) return result;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return vidplay.search(query);
};

test('search finds a movie by title', async () => {
  const movies = await searchResilient('Inception');
  expectMediaSearch(movies);
  const inception = movies.results.find((r) => /^movie\/\d+-watch-inception-2010-online$/.test(r.id));
  expect(inception).toBeDefined();
  expect(inception!.title.toLowerCase()).toContain('inception');
  expect(inception!.type).toBe(TvType.MOVIE);
  expect(inception!.releaseDate).toBe('2010');
});

test('search finds a series by title', async () => {
  const shows = await searchResilient('From');
  expectMediaSearch(shows);
  const from = shows.results.find((r) => r.id === 'tv/from-online-free');
  expect(from).toBeDefined();
  expect(from!.type).toBe(TvType.TVSERIES);
});

test('a movie page carries its metadata and one episode', async () => {
  const info = await vidplay.fetchMediaInfo('movie/52422-watch-inception-2010-online');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.MOVIE);
  expect(info.title.toLowerCase()).toContain('inception');
  expect(info.episodes).toHaveLength(1);
  expect(info.episodes![0]!.id).toBe('movie/52422-watch-inception-2010-online');

  const servers = await vidplay.fetchEpisodeServers('movie/52422-watch-inception-2010-online');
  expectServers(servers);
  expect(servers[0]!.url).toBe('https://vidplay.top/movie/52422-watch-inception-2010-online');
  // fetchEpisodeSources is not exercised here: the stream is captured by the native hidden WebView
  // (getStreamWithWebView, Android), which only exists on a device.
});

test('a series lists its episodes with seasons', async () => {
  const info = await vidplay.fetchMediaInfo('tv/from-online-free');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.TVSERIES);
  expect(info.episodes!.length).toBeGreaterThan(10);
  const s1e1 = info.episodes!.find((e) => e.season === 1 && e.number === 1)!;
  expect(s1e1).toBeDefined();
  expect(s1e1.id).toBe('tv/from-online-free$s01-e01');
  expect(s1e1.url).toBe('https://vidplay.top/watchseries/from-online-free/season/1/episode/1');
  expect(info.episodes!.some((e) => (e.season ?? 0) > 1)).toBe(true);
});
