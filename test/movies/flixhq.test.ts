import { FlixHQ } from '../../src/providers/movies/flixhq/flixhq';
import { TvType } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const flixhq = new FlixHQ();

test('search finds a movie and a series', async () => {
  const movies = await flixhq.search('The Hunger Games');
  expectMediaSearch(movies);
  const hg = movies.results.find((r) => r.id === 'movie/the-hunger-games-2012-watch-online');
  expect(hg).toBeDefined();
  expect(hg!.title).toBe('The Hunger Games');
  expect(hg!.type).toBe(TvType.MOVIE);
  expect(hg!.releaseDate).toBe('2012');

  const series = await flixhq.search('Breaking Bad');
  const bb = series.results.find((r) => r.id === 'series/breaking-bad-2008-watch-online');
  expect(bb).toBeDefined();
  expect(bb!.type).toBe(TvType.TVSERIES);
});

test('a punctuation-stripped title (as consumet searches) still matches', async () => {
  // consumet searches with the title's punctuation turned to spaces; /livesearch matches literal
  // substrings, so the provider falls back to shorter prefixes until the real title surfaces.
  const reaping = await flixhq.search('the hunger games sunrise on the reaping');
  expect(reaping.results.some((r) => r.id === 'movie/the-hunger-games-sunrise-on-the-reaping-2026-watch-online')).toBe(
    true
  );

  const dune = await flixhq.search('dune part two');
  expect(dune.results.some((r) => /dune-part-two/.test(r.id))).toBe(true);
});

test('a movie plays end to end', async () => {
  const info = await flixhq.fetchMediaInfo('movie/the-hunger-games-2012-watch-online');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.MOVIE);
  expect(info.episodes).toHaveLength(1);

  const servers = await flixhq.fetchEpisodeServers('movie/the-hunger-games-2012-watch-online');
  expectServers(servers);
  expect(servers.length).toBeGreaterThan(0);

  const sources = await flixhq.fetchEpisodeSources('movie/the-hunger-games-2012-watch-online');
  expectSources(sources);
  expect(sources.sources.length).toBeGreaterThan(0);
  expect(sources.sources.some((s) => s.isM3U8)).toBe(true);
  expect(sources.sources[0]!.url).toMatch(/^https?:\/\/.+\.m3u8/);
});

test('a series lists its episodes and plays one', async () => {
  const info = await flixhq.fetchMediaInfo('series/breaking-bad-2008-watch-online');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.TVSERIES);
  expect(info.episodes!.length).toBeGreaterThan(50);
  const ep1 = info.episodes!.find((e) => e.season === 1 && e.number === 1)!;
  expect(ep1).toBeDefined();
  expect(ep1.id).toBe('series/breaking-bad-2008-watch-online$s01-e01');
  expect(ep1.url).toMatch(/\/episode\/breaking-bad-2008-watch-online\/s01-e01\/$/);
  expect(info.episodes!.some((e) => (e.season ?? 0) > 1)).toBe(true);

  // A series episode's servers come from /ajax/ajax.php keyed `players_show` (not `players`).
  const servers = await flixhq.fetchEpisodeServers(ep1.id!);
  expectServers(servers);
  const sources = await flixhq.fetchEpisodeSources(ep1.id!);
  expectSources(sources);
  expect(sources.sources.some((s) => s.isM3U8)).toBe(true);
});
