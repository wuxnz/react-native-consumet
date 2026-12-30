import { AniZone } from '../../src/providers/anime/anizone/anizone';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const anizone = new AniZone();
/** Shingeki no Kyojin: the site plans 25 episodes and renders 24 of them. */
const ATTACK_ON_TITAN = 'rwft8nfc';

test('search finds the title', async () => {
  const data = await anizone.search('Shingeki no Kyojin');

  expectMediaSearch(data);
  const found = data.results.find((result) => result.id === ATTACK_ON_TITAN);
  expect(found).toBeDefined();
  // The card carries the site's main title, which is the romaji name here.
  expect(found!.title).toBe('Shingeki no Kyojin');
  expect(found!.totalEpisodes).toBe(25);
});

test('fetchAnimeInfo names the episodes the page does not render', async () => {
  const info = await anizone.fetchAnimeInfo(ATTACK_ON_TITAN);
  expectMediaInfo(info);

  // The site's own display name is the first of its title list, which is English here.
  expect(info.title).toBe('Attack on Titan');
  expect(info.japaneseTitle).toContain('進撃の巨人');
  expect(info.type).toBe('TV');
  expect(info.startDate).toEqual({ year: 2013, month: 4, day: 7 });
  expect(info.image).toMatch(/^https:\/\/.+\.(webp|jpg|png)$/);
  expect(info.description).toContain('Titan');

  // 24 episodes are rendered and the page prints a planned 25, so the list is completed from the
  // count: the slugs are the numbers 1..25.
  expect(info.totalEpisodes).toBe(25);
  expect(info.episodes).toHaveLength(25);
  expect(info.episodes![0]!.id).toBe('rwft8nfc/1');
  expect(info.episodes![0]!.title).toBe('To You, 2000 Years in the Future: The Fall of Zhiganshina (1)');
  expect(info.duration).toBe(25);
  expect(info.episodes![23]!.number).toBe(24);
  expect(info.episodes![24]!.id).toBe('rwft8nfc/25');
  expect(info.episodes![24]!.url).toBe('https://anizone.to/anime/rwft8nfc/25');
});

test('servers and sources play', async () => {
  const servers = await anizone.fetchEpisodeServers(`${ATTACK_ON_TITAN}/1`, SubOrDub.SUB);
  expectServers(servers);
  expect(servers).toHaveLength(1);
  expect(servers[0]!.name).toBe('anizone-hls');
  expect(servers[0]!.url).toMatch(/^https:\/\/.+\/master\.m3u8$/);

  const sources = await anizone.fetchEpisodeSources(`${ATTACK_ON_TITAN}/1`, servers[0]!.name);
  expectSources(sources);
  // The master lists its audio as separate renditions, so it is handed over whole.
  expect(sources.sources).toHaveLength(1);
  expect(sources.sources[0]!.isM3U8).toBe(true);
  expect(sources.sources[0]!.url).toBe(servers[0]!.url);

  // One track per language, plus the seek-bar storyboard.
  const languages = sources.subtitles!.map((subtitle) => subtitle.lang);
  expect(languages.filter((lang) => lang === 'en')).toHaveLength(1);
  expect(languages).toEqual(expect.arrayContaining(['en', 'thumbnails']));
  expect(sources.subtitles!.find((subtitle) => subtitle.lang === 'thumbnails')!.url).toMatch(/\/storyboard\.vtt$/);

  // The chapter list names the opening and the ending.
  expect(sources.intro).toBeDefined();
  expect(sources.intro!.start).toBeLessThan(5);
  expect(sources.intro!.end).toBeGreaterThan(60);
  expect(sources.outro).toBeDefined();
  expect(sources.outro!.start).toBeGreaterThan(sources.intro!.end);
  expect(sources.outro!.end).toBeGreaterThan(sources.outro!.start);
});
