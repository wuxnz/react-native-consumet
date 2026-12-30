import { Soap2day } from '../../src/providers/movies/soap2day/soap2day';
import { TvType } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const soap2day = new Soap2day();

test('search finds a movie by title', async () => {
  const movies = await soap2day.search('Inception');
  expectMediaSearch(movies);
  const inception = movies.results.find((r) => r.id === 'movie/inception-2756');
  expect(inception).toBeDefined();
  expect(inception!.title).toBe('Inception');
  expect(inception!.type).toBe(TvType.MOVIE);
  expect(inception!.releaseDate).toBe('2010');
  // The catalogue is movies only for now; no series ids leak through.
  expect(movies.results.every((r) => /^movie\//.test(r.id))).toBe(true);
});

test('a movie page carries its metadata and one episode', async () => {
  const info = await soap2day.fetchMediaInfo('movie/inception-2756');
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.MOVIE);
  // og:title is "Watch Inception in 1080p on Soap2day"; the provider strips the chrome.
  expect(info.title).toBe('Inception');
  expect(info.image).toMatch(/^https?:\/\//);
  expect(info.description).toMatch(/Cobb/);
  expect(info.episodes).toHaveLength(1);
  expect(info.episodes![0]!.id).toBe('movie/inception-2756');

  // A movie's one server points the WebView capture at the film page.
  const servers = await soap2day.fetchEpisodeServers('movie/inception-2756');
  expectServers(servers);
  expect(servers).toHaveLength(1);
  expect(servers[0]!.url).toBe('https://soap2dayhd.net/film/inception-2756/');
  // fetchEpisodeSources is not exercised here: the stream is captured by the native hidden WebView
  // (getStreamWithWebView, Android), which only exists on a device.
});
