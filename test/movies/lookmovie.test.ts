import { LookMovie } from '../../src/providers/movies/lookmovie/lookmovie';
import { TvType } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const lookmovie = new LookMovie();

test('search finds a movie and a series', async () => {
  const movies = await lookmovie.search('inception');
  expectMediaSearch(movies);
  const inception = movies.results.find((r) => r.id === 'movie/1375666-inception-2010');
  expect(inception).toBeDefined();
  expect(inception!.title).toBe('Inception');
  expect(inception!.type).toBe(TvType.MOVIE);
  expect(inception!.releaseDate).toBe('2010');

  const series = await lookmovie.search('breaking bad');
  const bb = series.results.find((r) => r.id === 'tv/0903747-breaking-bad-2008');
  expect(bb).toBeDefined();
  expect(bb!.type).toBe(TvType.TVSERIES);
});

test('a movie plays end to end, as a direct HLS', async () => {
  const info = await lookmovie.fetchMediaInfo('movie/1375666-inception-2010');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.MOVIE);
  expect(info.episodes).toHaveLength(1);

  const servers = await lookmovie.fetchEpisodeServers('movie/1375666-inception-2010');
  expectServers(servers);
  expect(servers.length).toBeGreaterThan(0);

  const sources = await lookmovie.fetchEpisodeSources('movie/1375666-inception-2010');
  expectSources(sources);
  expect(sources.sources.length).toBeGreaterThan(0);
  expect(sources.sources.every((s) => s.isM3U8)).toBe(true);
  expect(sources.sources[0]!.url).toMatch(/^https:\/\/.+\.m3u8/);
  // subtitles come straight from the API, as VTT
  expect((sources.subtitles ?? []).length).toBeGreaterThan(0);
});

test('a series lists its episodes and plays one', async () => {
  const info = await lookmovie.fetchMediaInfo('tv/0903747-breaking-bad-2008');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.TVSERIES);
  expect(info.episodes!.length).toBeGreaterThan(50);
  const ep = info.episodes!.find((e) => e.season === 1 && e.number === 1)!;
  expect(ep).toBeDefined();
  expect(ep.id).toMatch(/^tv\/0903747-breaking-bad-2008\$\d+$/);

  const sources = await lookmovie.fetchEpisodeSources(ep.id!);
  expectSources(sources);
  expect(sources.sources.length).toBeGreaterThan(0);
  expect(sources.sources[0]!.url).toMatch(/^https:\/\/.+\.m3u8/);
});
