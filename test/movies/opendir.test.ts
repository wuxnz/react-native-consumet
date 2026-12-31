import { OpenDir } from '../../src/providers/movies/opendir/opendir';
import { TvType } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const opendir = new OpenDir();

test('search finds a movie by title', async () => {
  const res = await opendir.search('500 Days of Summer');
  expectMediaSearch(res);
  const movie = res.results.find((r) => r.id === 'movie/(500) Days of Summer (2009)');
  expect(movie).toBeDefined();
  expect(movie!.type).toBe(TvType.MOVIE);
  expect(movie!.releaseDate).toBe('2009');
});

test('search finds a series by title', async () => {
  const res = await opendir.search('Breaking Bad');
  expectMediaSearch(res);
  const show = res.results.find((r) => r.id === 'tv/Breaking Bad');
  expect(show).toBeDefined();
  expect(show!.type).toBe(TvType.TVSERIES);
});

test('a movie resolves to direct files via the proxy', async () => {
  const id = 'movie/(500) Days of Summer (2009)';
  const info = await opendir.fetchMediaInfo(id);
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.MOVIE);
  expect(info.episodes).toHaveLength(1);

  const servers = await opendir.fetchEpisodeServers();
  expectServers(servers);

  const src = await opendir.fetchEpisodeSources(id);
  expect(src.sources.length).toBeGreaterThan(0);
  // Files are served through the Cloudflare-fronted proxy; cf_clearance is added on-device by the WebView.
  expect(src.sources[0]!.url).toMatch(/^https:\/\/p\.111477\.xyz\/bulk\?u=/);
  // The proxy reads u= verbatim, so the file URL stays literal (scheme and slashes unencoded). A fully
  // percent-encoded u= (https%3A%2F%2F…) is refused with "Lease error".
  expect(src.sources[0]!.url).toContain('bulk?u=https://a.111477.xyz/');
  expect(src.sources[0]!.url).not.toContain('%3A%2F%2F');
  expect(src.headers?.['User-Agent']).toBeTruthy();
});

test('a series lists its episodes with seasons', async () => {
  let info;
  try {
    info = await opendir.fetchMediaInfo('tv/Breaking Bad');
  } catch (e: any) {
    // The host rate-limits bursts; a 429 here is live-infra throttling, not a provider bug.
    if (/429/.test(e.message)) {
      console.warn('OpenDir rate-limited (429); skipping the live episode-list assertion');
      return;
    }
    throw e;
  }
  expectMediaInfo(info);
  expect(info.type).toBe(TvType.TVSERIES);
  expect(info.episodes!.length).toBeGreaterThan(30);
  const s1e1 = info.episodes!.find((e) => e.season === 1 && e.number === 1)!;
  expect(s1e1).toBeDefined();
  expect(s1e1.id).toBe('tv/Breaking Bad$s01-e01');
  expect(info.episodes!.some((e) => (e.season ?? 0) > 1)).toBe(true);

  const src = await opendir.fetchEpisodeSources('tv/Breaking Bad$s01-e01');
  expect(src.sources.length).toBeGreaterThan(0);
  expect(src.sources[0]!.url).toContain('p.111477.xyz/bulk');
});
