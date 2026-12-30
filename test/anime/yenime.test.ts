import { Yenime } from '../../src/providers/anime/yenime/yenime';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const yenime = new Yenime();
/** Cowboy Bebop: a finished 26-episode TV title with both a Japanese and an English stream. */
const COWBOY_BEBOP = '1';

test('search finds the title', async () => {
  const data = await yenime.search('Cowboy Bebop');

  expectMediaSearch(data);
  const found = data.results.find((result) => result.id === COWBOY_BEBOP);
  expect(found).toBeDefined();
  expect(found!.title).toBe('Cowboy Bebop');
  expect(found!.type).toBe('TV');
  expect(found!.totalEpisodes).toBe(26);
  expect(found!.image).toMatch(/^https:\/\/.+\.(jpg|webp|png)$/);
});

test('fetchAnimeInfo lists the episodes', async () => {
  const info = await yenime.fetchAnimeInfo(COWBOY_BEBOP);
  expectMediaInfo(info);

  expect(info.title).toBe('Cowboy Bebop');
  expect(info.japaneseTitle).toContain('カウボーイ');
  expect(info.type).toBe('TV');
  expect(info.status).toBe('Completed');
  expect(info.startDate!.year).toBe(1998);
  expect(info.image).toMatch(/^https:\/\/.+\.(jpg|webp|png)$/);
  expect(info.description).toContain('bounty');
  expect(info.genres).toEqual(expect.arrayContaining(['Action']));

  expect(info.hasSub).toBe(true);
  expect(info.hasDub).toBe(true);
  expect(info.totalEpisodes).toBe(26);
  expect(info.episodes).toHaveLength(26);
  expect(info.episodes![0]!.id).toBe('1/1');
  expect(info.episodes![0]!.number).toBe(1);
  expect(info.episodes![0]!.title).toBe('Asteroid Blues');
  expect(info.episodes![25]!.id).toBe('1/26');
});

test('subbed servers and sources play', async () => {
  const servers = await yenime.fetchEpisodeServers('1/1', SubOrDub.SUB);
  expectServers(servers);
  expect(servers).toHaveLength(1);
  expect(servers[0]!.name).toBe('yenime-sub');
  expect(servers[0]!.isDub).toBe(false);
  expect(servers[0]!.url).toMatch(/\.m3u8(?:$|\?)/);

  const sources = await yenime.fetchEpisodeSources('1/1', servers[0]!.name, SubOrDub.SUB);
  expectSources(sources);
  expect(sources.sources).toHaveLength(1);
  expect(sources.sources[0]!.isM3U8).toBe(true);
  // The origin stream is handed over direct, behind the referer the CDN gates it on, not the proxy.
  expect(sources.sources[0]!.url).not.toContain('neonflix');
  expect(sources.headers!.Referer).toMatch(/^https?:\/\//);

  // One subtitle per language, English among them, each a direct file (not the proxy).
  const languages = sources.subtitles!.map((subtitle) => subtitle.lang);
  expect(languages).toEqual(expect.arrayContaining(['en']));
  expect(languages.filter((lang) => lang === 'en')).toHaveLength(1);
  expect(sources.subtitles!.every((subtitle) => /^https?:\/\//.test(subtitle.url))).toBe(true);
  expect(sources.subtitles!.some((subtitle) => subtitle.url.includes('neonflix'))).toBe(false);

  // The player service names the opening and the ending.
  expect(sources.intro).toBeDefined();
  expect(sources.intro!.end).toBeGreaterThan(sources.intro!.start);
  expect(sources.outro).toBeDefined();
  expect(sources.outro!.start).toBeGreaterThan(sources.intro!.end);
});

test('a dubbed stream is offered apart', async () => {
  const servers = await yenime.fetchEpisodeServers('1/1', SubOrDub.DUB);
  expectServers(servers);
  expect(servers[0]!.name).toBe('yenime-dub');
  expect(servers[0]!.isDub).toBe(true);

  const sources = await yenime.fetchEpisodeSources('1/1', undefined, SubOrDub.DUB);
  expectSources(sources);
  expect(sources.sources[0]!.isM3U8).toBe(true);
});
