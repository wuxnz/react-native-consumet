import axios from 'axios';
import { MANGA } from '../../src/providers';
import { expectChapterPages, expectMangaInfo, expectMangaSearch } from '../unit/helpers/manga-contract';

jest.setTimeout(120000);

// run: LIVE_TESTS=1 npx jest test/manga/mangataro.test.ts

const mangataro = new MANGA.MangaTaro();
const SLUG = 'solo-leveling';

test('search finds the title and follows the contract', async () => {
  const data = await mangataro.search('solo leveling');

  expectMangaSearch(data);
  expect(data.currentPage).toBe(1);
  expect(data.hasNextPage).toBe(false);
  expect(data.results).toContainEqual(expect.objectContaining({ id: SLUG, title: 'Solo Leveling' }));
});

test('search with no match returns no results', async () => {
  const data = await mangataro.search('zzzzqqqxxnf');

  // The contract helper requires results, so an empty page is checked directly.
  expect(data).toEqual({ currentPage: 1, hasNextPage: false, results: [] });
});

test('search with a blank query returns no results', async () => {
  expect(await mangataro.search('   ')).toEqual({ currentPage: 1, hasNextPage: false, results: [] });
});

test('info lists chapters in reading order and follows the contract', async () => {
  const info = await mangataro.fetchMangaInfo(SLUG);

  expectMangaInfo(info);
  expect(info.id).toBe(SLUG);
  expect(info.title).toBe('Solo Leveling');
  expect(info.chapters!.length).toBeGreaterThan(150);
  expect(info.chapters![0]).toMatchObject({ id: '9069', chapterNumber: 0 });
  const numbers = info.chapters!
    .map((chapter) => chapter.chapterNumber)
    .filter((number): number is number => typeof number === 'number');
  expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
  // The chapter list only gives relative dates ("2 years ago"), which are left out.
  expect(info.chapters!.every((chapter) => !chapter.releaseDate)).toBe(true);
});

test('pages of a chapter follow the contract and the images need no headers', async () => {
  const pages = await mangataro.fetchChapterPages('9069');

  expectChapterPages(pages);
  expect(pages.every((page) => !page.headerForImage)).toBe(true);
  const image = await axios.get(pages[0]!.img, { responseType: 'arraybuffer' });
  expect(image.headers['content-type']).toMatch(/^image\//);
});

test('a text chapter (a novel) rejects as having no page images', async () => {
  const info = await mangataro.fetchMangaInfo('solo-leveling-novel');
  expectMangaInfo(info);
  const chapterId = info.chapters![0]!.id;

  await expect(mangataro.fetchChapterPages(chapterId)).rejects.toMatchObject({
    kind: 'not-found',
    message: expect.stringContaining('text chapter'),
  });
});

test('an unknown title rejects with not-found', async () => {
  await expect(mangataro.fetchMangaInfo('does-not-exist-xyz')).rejects.toMatchObject({ kind: 'not-found' });
});
