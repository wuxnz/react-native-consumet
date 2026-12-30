import { Animegg } from '../../src/providers/anime/animegg/animegg';
import { MediaStatus, SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const animegg = new Animegg();
/** Attack on Titan: 26 episodes, and its last one is filed under the show's English slug. */
const ATTACK_ON_TITAN = 'attack-on-titan';
const ONE_PIECE_FIRST = 'one-piece-episode-1';

test('search finds the title', async () => {
  const data = await animegg.search('Attack on Titan');

  expectMediaSearch(data);
  const found = data.results.find((result) => result.id === ATTACK_ON_TITAN);
  expect(found).toBeDefined();
  expect(found!.title).toBe('Attack on Titan');
  expect(found!.totalEpisodes).toBe(26);
  expect(found!.status).toBe(MediaStatus.COMPLETED);
  expect(found!.url).toBe('https://www.animegg.org/series/attack-on-titan');
  expect(found!.image).toMatch(/^https:\/\//);
});

test('fetchAnimeInfo lists every episode the page renders, oldest first', async () => {
  const info = await animegg.fetchAnimeInfo(ATTACK_ON_TITAN);
  expectMediaInfo(info);

  expect(info.title).toBe('Attack on Titan');
  expect(info.synonyms).toContain('Shingeki no Kyojin');
  expect(info.status).toBe(MediaStatus.COMPLETED);
  expect(info.genres).toEqual(expect.arrayContaining(['Action', 'Fantasy']));
  expect(info.description).toContain('giants');
  expect(info.totalEpisodes).toBe(26);

  // The page renders its list newest first, and the last episode's slug is the English title's.
  expect(info.episodes).toHaveLength(26);
  expect(info.episodes![0]!.id).toBe('shingeki-no-kyojin-episode-1');
  expect(info.episodes![0]!.number).toBe(1);
  expect(info.episodes![0]!.url).toBe('https://www.animegg.org/shingeki-no-kyojin-episode-1');
  expect(info.episodes![25]!.id).toBe('attack-on-titan-episode-26');
  expect(info.episodes![25]!.number).toBe(26);

  // One episode has no dub yet.
  expect(info.hasSub).toBe(true);
  expect(info.hasDub).toBe(true);
  expect(info.sub).toBe(26);
  expect(info.dub).toBe(25);
});

test('servers and sources play', async () => {
  const servers = await animegg.fetchEpisodeServers(ONE_PIECE_FIRST, SubOrDub.SUB);
  expectServers(servers);
  expect(servers.map((server) => server.name)).toEqual(['animegg-subbed', 'animegg-dubbed']);
  expect(servers[0]!.url).toBe('https://www.animegg.org/embed/27657');
  expect(servers[1]!.isDub).toBe(true);

  const sources = await animegg.fetchEpisodeSources(ONE_PIECE_FIRST, servers[0]!.name);
  expectSources(sources);
  // One MP4 per quality, best first, each resolved to the host that serves it.
  expect(sources.sources.map((source) => source.quality)).toEqual(['1080p', '720p', '480p', '360p']);
  for (const source of sources.sources) expect(source.url).toMatch(/^https:\/\/s\d+\.vidcache\.net:\d+\/play\/.+\.mp4/);
  // The file host serves the file only to a client that names the site.
  expect(sources.headers).toEqual({ Referer: 'https://www.animegg.org/' });
  expect(sources.subtitles).toBeUndefined();

  const dubbed = await animegg.fetchEpisodeSources(ONE_PIECE_FIRST, 'animegg-dubbed');
  expectSources(dubbed);
  expect(dubbed.sources.length).toBeGreaterThan(0);
});
