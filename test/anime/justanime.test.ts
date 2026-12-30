import { MediaFormat, MediaStatus, SubOrDub } from '../../src/models';
import { JustAnime } from '../../src/providers/anime/justanime/justanime';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const justanime = new JustAnime();
/** Attack on Titan: 25 episodes, every server has sub and dub except tara and veda (Hindi only). */
const ATTACK_ON_TITAN = '16498';
const ONE_PIECE = '21';

test('search finds the title', async () => {
  const data = await justanime.search('Frieren');

  expectMediaSearch(data);
  const found = data.results.find((result) => result.id === '154587');
  expect(found).toBeDefined();
  expect(found!.title).toBe('Frieren: Beyond Journey’s End');
  expect(found!.type).toBe(MediaFormat.TV);
  expect(found!.totalEpisodes).toBe(28);
  expect(found!.releaseDate).toBe('2023');
  expect(found!.url).toBe('https://justanime.to/anime/154587/frieren-beyond-journeys-end');
  expect(found!.image).toMatch(/^https:\/\//);
  expect(data.currentPage).toBe(1);
  expect(data.hasNextPage).toBe(false);
  expect(data.totalResults).toBeGreaterThan(0);
});

test('search paginates and answers nothing for a blank query', async () => {
  const first = await justanime.search('One Piece', 1);
  expectMediaSearch(first);
  expect(first.hasNextPage).toBe(true);
  expect(first.totalPages).toBeGreaterThan(1);

  const second = await justanime.search('One Piece', 2);
  expectMediaSearch(second, 2);
  expect(second.currentPage).toBe(2);
  expect(second.results[0]!.id).not.toBe(first.results[0]!.id);

  const blank = await justanime.search('   ', 2);
  expect(blank).toEqual({ currentPage: 2, hasNextPage: false, results: [] });
});

test('fetchAnimeInfo returns the details and every episode, oldest first', async () => {
  const info = await justanime.fetchAnimeInfo(ATTACK_ON_TITAN);
  expectMediaInfo(info);

  expect(info.title).toBe('Attack on Titan');
  expect(info.synonyms).toContain('SnK');
  expect(info.status).toBe(MediaStatus.COMPLETED);
  expect(info.genres).toEqual(expect.arrayContaining(['Action', 'Drama']));
  expect(info.description).toContain('titans');
  expect(info.totalEpisodes).toBe(25);
  expect(info.hasSub).toBe(true);
  expect(info.hasDub).toBe(true);
  expect(info.trailer).toEqual({
    id: 'LHtdKWJdif4',
    site: 'youtube',
    thumbnail: 'https://i.ytimg.com/vi/LHtdKWJdif4/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=LHtdKWJdif4',
  });
  expect(info.relations).toEqual(expect.arrayContaining([expect.objectContaining({ id: '18397', type: MediaFormat.OVA })]));
  expect(info.recommendations?.length).toBeGreaterThan(0);
  expect(info.episodes).toHaveLength(25);
  expect(info.episodes![0]).toMatchObject({
    id: '16498/1',
    number: 1,
    title: 'To You, in 2000 Years: The Fall of Shiganshina (1)',
    url: 'https://justanime.to/watch/16498/attack-on-titan/episode/1',
  });
  expect(info.episodes![24]!.number).toBe(25);
});

test('fetchAnimeInfo reads every page of a long episode list', async () => {
  const info = await justanime.fetchAnimeInfo(ONE_PIECE);

  expectMediaInfo(info);
  expect(info.episodes!.length).toBeGreaterThan(100);
  expect(info.episodes![0]!.number).toBe(1);
  expect(info.episodes![100]!.number).toBe(101);
  // Placeholder titles ("Episode 101") are left out.
  expect(info.episodes![100]!.title).toBeUndefined();
  const numbers = info.episodes!.map((episode) => episode.number);
  expect(numbers).toEqual([...numbers].sort((left, right) => left - right));
  expect(new Set(numbers).size).toBe(numbers.length);
});

test('servers and sources play', async () => {
  const servers = await justanime.fetchEpisodeServers(`${ATTACK_ON_TITAN}/1`, SubOrDub.SUB);
  expectServers(servers);
  expect(servers.map((server) => server.name)).toEqual([
    'justanime-momo-sub',
    'justanime-momo-dub',
    'justanime-onyx-sub',
    'justanime-onyx-dub',
    'justanime-gigi-sub',
    'justanime-gigi-dub',
    'justanime-calm-sub',
    'justanime-calm-dub',
    'justanime-revo-sub',
    'justanime-revo-dub',
    'justanime-tara-hindi',
    'justanime-veda-hindi',
  ]);
  expect(servers[0]).toMatchObject({
    url: 'https://justanime.to/watch/16498/x/episode/1',
    label: 'Momo Sub',
    isDub: false,
  });
  expect(servers[1]!.isDub).toBe(true);

  const momo = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-momo-sub');
  expectSources(momo);
  expect(momo.sources[0]!.url).toMatch(/^https:\/\//);
  expect(momo.headers).toEqual({ Referer: 'https://megaplay.buzz/' });
  expect(momo.subtitles?.length).toBeGreaterThan(0);
  expect(momo.subtitles!.every((subtitle) => subtitle.url.endsWith('.vtt'))).toBe(true);
  expect(momo.intro).toBeDefined();
  expect(momo.outro).toBeDefined();

  const dub = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, undefined, SubOrDub.DUB);
  expectSources(dub);
  expect(dub.sources.length).toBeGreaterThan(0);

  const gigi = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-gigi-sub');
  expectSources(gigi);
  for (const source of gigi.sources) expect(source.url).toMatch(/^https:\/\//);
  expect(gigi.headers).toEqual({ Referer: 'https://www.animegg.org/' });
  expect(gigi.subtitles).toBeUndefined();

  const onyx = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-onyx-sub');
  expectSources(onyx);
  expect(onyx.sources.every((source) => source.isM3U8)).toBe(true);

  const calm = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-calm-sub');
  expectSources(calm);
  expect(calm.headers).toMatchObject({ Referer: 'https://krussdomi.com/', Origin: 'https://krussdomi.com' });

  const revo = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-revo-sub');
  expectSources(revo);
  expect(revo.subtitles?.length).toBeGreaterThan(0);

  const tara = await justanime.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, 'justanime-tara-hindi');
  expectSources(tara);
  expect(tara.headers).toEqual({ Referer: 'https://ravok.buzz/' });
  expect(tara.subtitles).toBeUndefined();
});

test("a server the episode doesn't have fails as not-found", async () => {
  await expect(justanime.fetchEpisodeSources(`${ONE_PIECE}/1`, 'justanime-tara-hindi')).rejects.toMatchObject({
    name: 'ProviderError',
    kind: 'not-found',
  });
  await expect(justanime.fetchAnimeInfo('99999999')).rejects.toMatchObject({
    name: 'ProviderError',
    kind: 'not-found',
  });
});
