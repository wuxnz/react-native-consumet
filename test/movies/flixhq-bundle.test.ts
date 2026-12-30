import { loadProvider } from '../unit/helpers/flows';
import { createProviderContext } from '../../src/utils/create-provider-context';

jest.setTimeout(180000);

// Runs the PUBLISHED flixhq bundle through ProviderManager against the live site (real axios),
// i.e. the exact code path the app runs, to tell a bundle/runtime bug from a device-only issue.
test('the shipped bundle resolves a movie end to end', async () => {
  const ctx = createProviderContext();
  const provider = await loadProvider('flixhq', { axios: ctx.axios } as any);

  const search = await provider.search('inception');
  const movie = search.results.find((r: any) => /inception/i.test(String(r.title)));
  console.log('BUNDLE search ->', movie?.id, movie?.title, movie?.releaseDate, movie?.type);
  expect(movie).toBeDefined();

  const info = await provider.fetchMediaInfo(movie.id);
  console.log('BUNDLE info ->', info.title, 'episodes', info.episodes?.length);

  const servers = await provider.fetchEpisodeServers(info.episodes[0].id);
  console.log('BUNDLE servers ->', servers.map((s: any) => s.name + '|' + s.label));

  const sources = await provider.fetchEpisodeSources(info.episodes[0].id);
  console.log('BUNDLE sources ->', sources.sources?.length, sources.sources?.[0]?.url?.slice(0, 80), 'headers', JSON.stringify(sources.headers));
  expect(sources.sources.some((s: any) => s.isM3U8)).toBe(true);
});
