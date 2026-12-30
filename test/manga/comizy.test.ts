import axios from 'axios';
import { MANGA } from '../../src/providers';
import { expectChapterPages, expectMangaInfo, expectMangaSearch } from '../unit/helpers/manga-contract';

jest.setTimeout(120000);

// run: LIVE_TESTS=1 npx jest test/manga/comizy.test.ts

const comizy = new MANGA.Comizy();
const SLUG = 'solo-leveling';
const REFERER = { Referer: 'https://comizy.io/' };

test('search finds the title and follows the contract', async () => {
  const data = await comizy.search('solo leveling');

  expectMangaSearch(data);
  expect(data.currentPage).toBe(1);
  expect(data.hasNextPage).toBe(true);
  expect(data.results).toContainEqual(expect.objectContaining({ id: SLUG, title: 'Solo Leveling' }));
});

test('search pages through results', async () => {
  const first = await comizy.search('solo leveling');
  const second = await comizy.search('solo leveling', 2);

  expectMangaSearch(second, 2, new Set(first.results.map((result) => result.id)));
  expect(second.currentPage).toBe(2);
});

test('search with no match returns no results', async () => {
  const data = await comizy.search('zzzzqqqxxnf');

  // The contract helper requires results, so an empty page is checked directly.
  expect(data).toEqual({ currentPage: 1, hasNextPage: false, results: [], totalResults: 0 });
});

test('info lists chapters in reading order and follows the contract', async () => {
  const info = await comizy.fetchMangaInfo(SLUG);

  expectMangaInfo(info);
  expect(info.id).toBe(SLUG);
  expect(info.title).toBe('Solo Leveling');
  expect(info.chapters!.length).toBeGreaterThan(200);
  expect(info.chapters![0]!.id).toMatch(/^solo-leveling\//);
  const numbers = info.chapters!
    .map((chapter) => chapter.chapterNumber)
    .filter((number): number is number => typeof number === 'number');
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  expect(
    info.chapters!.every((chapter) => !chapter.releaseDate || !Number.isNaN(Date.parse(chapter.releaseDate)))
  ).toBe(true);
});

test('pages of a chapter follow the contract and the image CDN needs the Referer', async () => {
  const pages = await comizy.fetchChapterPages(`${SLUG}/chapter-202`);

  expectChapterPages(pages);
  expect(pages[0]!.headerForImage).toEqual(REFERER);
  const image = await axios.get(pages[0]!.img, {
    headers: pages[0]!.headerForImage,
    responseType: 'arraybuffer',
  });
  expect(image.headers['content-type']).toMatch(/^image\//);
});

test('an unknown title rejects with not-found', async () => {
  await expect(comizy.fetchMangaInfo('does-not-exist-xyz')).rejects.toMatchObject({ kind: 'not-found' });
});
