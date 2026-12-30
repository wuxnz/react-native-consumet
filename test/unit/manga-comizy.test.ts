import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { MediaStatus } from '../../src/models';
import { Comizy } from '../../src/providers/manga/comizy';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { expectChapterPages, expectMangaInfo, expectMangaSearch } from './helpers/manga-contract';

/** A recorded api.comizy.io response (trimmed; `note` says how), keyed by its request. */
type Fixture = { request: string; recordedAt: string; note: string; status: number; body: any };

const API = 'https://api.comizy.io';
const dir = join(__dirname, 'fixtures/manga/comizy');
const fixtures: Fixture[] = readdirSync(dir).map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')));
const fixture = (name: string): Fixture => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
const url = (f: Fixture) => f.request.replace(/^GET /, '');

const REFERER = { Referer: 'https://comizy.io/' };

const DETAIL_URL = `${API}/titles/by-slug/solo-leveling?include=details`;
const CHAPTERS_URL = `${API}/titles/4N90moOv/chapters`;
const CHAPTER_202_URL = `${API}/titles/by-slug/solo-leveling/chapters/chapter-202?include=details`;

/**
 * A provider whose context axios answers each GET with the fixture recorded for that URL (extra
 * routes map other URLs to a fixture). Error statuses reject the way axios does.
 */
const provider = (routes: Record<string, Fixture> = {}, customBaseURL?: string) => {
  const byUrl = new Map<string, Fixture>([...fixtures.map((f) => [url(f), f] as const), ...Object.entries(routes)]);
  const get = jest.fn(async (requested: string) => {
    const f = byUrl.get(requested);
    if (!f) throw new Error(`no fixture for ${requested}`);
    if (f.status >= 400)
      throw Object.assign(new Error(`Request failed with status code ${f.status}`), {
        response: { status: f.status, data: f.body },
      });
    return { status: f.status, data: f.body };
  });
  return { comizy: new Comizy({ ...createProviderContext(), axios: { get } as any }, customBaseURL), get };
};
const requested = (get: jest.Mock) => get.mock.calls.map(([requestUrl]) => requestUrl);

describe('Comizy search', () => {
  it('follows the contract and maps the API fields', async () => {
    const { comizy, get } = provider();

    const search = await comizy.search('solo leveling');

    expectMangaSearch(search);
    expect(requested(get)).toEqual([`${API}/titles/search?q=solo%20leveling&page=1`]);
    expect(search.currentPage).toBe(1);
    expect(search.hasNextPage).toBe(true);
    expect(search.totalResults).toBe(677);
    expect(search.results).toHaveLength(2);
    expect(search.results[0]).toMatchObject({
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['Na Honjaman Level-Up', '나 혼자만 레벨업'],
      image: 'https://rx.comizy.io/covers/c8ccb9d017d6.webp',
      url: 'https://comizy.io/solo-leveling',
      status: MediaStatus.COMPLETED,
      genres: ['Action', 'Adventure', 'Fantasy', 'Drama'],
      type: 'manhwa',
    });
    // The summary is plain text, and the site names inside `<…>` in its markdown links are kept.
    expect(search.results[0]!.description).toContain(
      'Official English Translation [<Pocket Comics>](https://www.pocketcomics.com/comic/320)'
    );
    expect(search.results[0]!.description).not.toContain('\r');
    expect(search.results[0]).not.toHaveProperty('releaseDate');
    expect(search.results[1]).toMatchObject({
      id: 'solo-leveling-ragnarok',
      title: 'Solo Leveling: Ragnarok',
      altTitles: ['나 혼자만 레벨업 : 라그나로크', 'Upando Sozinho: Ragnarok'],
      image: 'https://rx.comizy.io/covers/391dc7f9fa27.webp',
      url: 'https://comizy.io/solo-leveling-ragnarok',
      status: MediaStatus.ONGOING,
      genres: ['Action', 'Adventure', 'Comedy', 'Drama'],
      type: 'manhwa',
    });
  });

  it('pages by page number and reads pagination', async () => {
    const { comizy, get } = provider();

    const first = await comizy.search('solo leveling');
    const second = await comizy.search('solo leveling', 2);

    expect(requested(get)).toEqual([
      `${API}/titles/search?q=solo%20leveling&page=1`,
      `${API}/titles/search?q=solo%20leveling&page=2`,
    ]);
    expectMangaSearch(second, 2, new Set(first.results.map((result) => result.id)));
    expect(second.currentPage).toBe(2);
    expect(second.hasNextPage).toBe(true);
    expect(second.totalResults).toBe(677);
    expect(second.results.map((result) => result.id)).toEqual(['solo-dps', 'motae-solo']);
    // A title with no genres leaves the field out.
    expect(second.results[0]).not.toHaveProperty('genres');
    expect(second.results[0]).toMatchObject({ status: MediaStatus.COMPLETED, type: 'other' });
    expect(second.results[1]!.genres).toEqual(['Action', 'Comedy', 'Drama']);
  });

  it('trims the query and returns no results when nothing matches', async () => {
    const { comizy, get } = provider();

    const search = await comizy.search('  zzzzqqqxxnf  ');

    expect(requested(get)).toEqual([`${API}/titles/search?q=zzzzqqqxxnf&page=1`]);
    expect(search).toEqual({ currentPage: 1, hasNextPage: false, results: [], totalResults: 0 });
  });

  it('returns nothing for an empty query without a request', async () => {
    const { comizy, get } = provider();

    expect(await comizy.search('   ')).toEqual({ currentPage: 1, hasNextPage: false, results: [] });
    expect(await comizy.search('', 3)).toEqual({ currentPage: 3, hasNextPage: false, results: [] });
    expect(get).not.toHaveBeenCalled();
  });

  it('caps a long query at the API limit', async () => {
    const { comizy, get } = provider({
      [`${API}/titles/search?q=${'a'.repeat(200)}&page=1`]: fixture('search-empty'),
    });

    await comizy.search('a'.repeat(250));

    expect(requested(get)).toEqual([`${API}/titles/search?q=${'a'.repeat(200)}&page=1`]);
  });

  it('turns an HTML summary into plain text and drops repeated alt names', async () => {
    const page = fixture('search-solo-leveling');
    page.body.data.items[0].summary = '<p>First<br>second &amp; more</p>';
    page.body.data.items[0].alt_names = [
      { name: 'Solo Leveling' },
      { name: 'Na Honjaman Level-Up' },
      { name: 'Na Honjaman Level-Up' },
      { name: '  ' },
    ];
    page.body.data.items[0].alt_name = 'Only I Level up';
    const { comizy } = provider({ [url(page)]: page });

    const { results } = await comizy.search('solo leveling');

    expect(results[0]!.description).toBe('First\nsecond & more');
    expect(results[0]!.altTitles).toEqual(['Na Honjaman Level-Up', 'Only I Level up']);
  });

  it('rejects when the API answers with something other than JSON', async () => {
    const page: Fixture = {
      ...fixture('search-empty'),
      status: 200,
      body: '<!doctype html><title>Just a moment</title>',
    };
    const { comizy } = provider({ [`${API}/titles/search?q=solo%20leveling&page=1`]: page });

    await expect(comizy.search('solo leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'Comizy: the API answered with something other than JSON',
    });
  });
});

describe('Comizy fetchMangaInfo', () => {
  it('follows the contract, with the title fields the API lists', async () => {
    const { comizy, get } = provider();

    const info = await comizy.fetchMangaInfo('solo-leveling');

    expectMangaInfo(info);
    expect([...requested(get)].sort()).toEqual([CHAPTERS_URL, DETAIL_URL].sort());
    expect(info).toMatchObject({
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['Na Honjaman Level-Up', '나 혼자만 레벨업'],
      image: 'https://rx.comizy.io/covers/c8ccb9d017d6.webp',
      url: 'https://comizy.io/solo-leveling',
      status: MediaStatus.COMPLETED,
      releaseDate: 2018,
      genres: ['Action', 'Adventure', 'Fantasy', 'Drama'],
      authors: [
        'h-goon (현군)',
        '추공 (Chugong)',
        'Gi So-Ryeong (기소령)',
        'Jang Sung-Lak',
        'Gee So-Lyung',
      ],
      artists: ['Jang Sung-Rak (장성락)', 'REDICE Studio (레드아이스 스튜디오)'],
      type: 'manhwa',
    });
    expect(info.description).toContain('10 years ago, after “the Gate”');
    expect(info.description).toContain('[<Pocket Comics>](https://www.pocketcomics.com/comic/320)');
  });

  it('puts chapters in reading order, with unnumbered notices where the site lists them', async () => {
    const { comizy } = provider();

    const info = await comizy.fetchMangaInfo('solo-leveling');
    const chapters = info.chapters!;

    expect(chapters.map((chapter) => chapter.chapterNumber)).toEqual([
      0, 0.1, 1, 1.1, 2, 2.1, 120, 121, 122, 129, 129.1, 132, 154.1, 156, 156.4, 191, 194.1, 200.5,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, 201, 202,
    ]);
    expect(chapters[0]).toEqual({
      id: 'solo-leveling/chapter-0-prologue',
      title: 'Chapter 0: Prologue',
      chapterNumber: 0,
      releaseDate: '2019-12-20T00:37:12.000Z',
      url: 'https://comizy.io/solo-leveling/chapter-0-prologue',
    });
    expect(chapters[1]).toEqual({
      id: 'solo-leveling/chapter-0-1',
      title: 'Chapter 0.1',
      chapterNumber: 0.1,
      releaseDate: '2026-06-25T12:27:51.000Z',
      url: 'https://comizy.io/solo-leveling/chapter-0-1',
    });
    // The vol-2 chapters sort before 154.1 even though their internal number comes after it.
    expect(chapters[7]).toEqual({
      id: 'solo-leveling/vol-2-chapter-121',
      title: 'Vol.2 Chapter 121',
      chapterNumber: 121,
      volumeNumber: 2,
      releaseDate: '2020-10-02T03:35:12.000Z',
      url: 'https://comizy.io/solo-leveling/vol-2-chapter-121',
    });
    expect(chapters[13]!.chapterNumber).toBe(156);
    expect(chapters[18]).toEqual({
      id: 'solo-leveling/hitaus-156',
      title: 'Hitaus.156',
      releaseDate: '2022-08-20T05:58:12.000Z',
      url: 'https://comizy.io/solo-leveling/hitaus-156',
    });
    expect(chapters.slice(18, 26).map((chapter) => chapter.id)).toEqual([
      'solo-leveling/hitaus-156',
      'solo-leveling/chapter-announcement',
      'solo-leveling/notice',
      'solo-leveling/notice-sad-news',
      'solo-leveling/notice-abt-the-artist-late-upload',
      'solo-leveling/chapter-spoiler',
      'solo-leveling/chapter-side-story-1',
      'solo-leveling/chapter-notice-official-translation',
    ]);
    expect(chapters.slice(18, 26).map((chapter) => chapter.title)).toEqual([
      'Hitaus.156',
      'Chapter announcement',
      'Notice.',
      'Notice. : Sad News',
      'Notice. : Abt the Artist {Late Upload}',
      'Chapter spoiler',
      'Chapter side-story-1',
      'Chapter : Notice (official translation)',
    ]);
    expect(chapters.slice(26).map((chapter) => chapter.id)).toEqual([
      'solo-leveling/chapter-201',
      'solo-leveling/chapter-202',
    ]);
  });

  it('accepts a leading slash and trims the id', async () => {
    const { comizy, get } = provider();

    const info = await comizy.fetchMangaInfo('/solo-leveling/');

    expect([...requested(get)].sort()).toEqual([CHAPTERS_URL, DETAIL_URL].sort());
    expect(info.id).toBe('solo-leveling');
  });

  it.each(['../etc/passwd', 'Bad Slug', 'solo_leveling', ''])(
    'rejects an invalid id (%j) without a request',
    async (mangaId) => {
      const { comizy, get } = provider();

      await expect(comizy.fetchMangaInfo(mangaId)).rejects.toMatchObject({
        name: 'ProviderError',
        kind: 'not-found',
        message: `Comizy: invalid manga id "${mangaId}"`,
      });
      expect(get).not.toHaveBeenCalled();
    }
  );

  it("rejects with the API's error for an unknown title", async () => {
    const { comizy } = provider();

    await expect(comizy.fetchMangaInfo('does-not-exist-xyz')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'Comizy: Title not found (404)',
    });
  });

  it('rejects with a clear error when the API sends no title', async () => {
    const empty: Fixture = { ...fixture('title-solo-leveling'), body: { success: true, data: {} } };
    const { comizy } = provider({ [DETAIL_URL]: empty });

    await expect(comizy.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'Comizy: the API sent no title for "solo-leveling"',
    });
  });

  it('rejects when the title has no id or the chapter list is missing', async () => {
    const noId = fixture('title-solo-leveling');
    noId.body.data.title.id = '';
    const { comizy: comizyNoId } = provider({ [DETAIL_URL]: noId });
    await expect(comizyNoId.fetchMangaInfo('solo-leveling')).rejects.toThrow(
      'Comizy: the title for "solo-leveling" has no id'
    );

    const noChapters: Fixture = { ...fixture('chapters-solo-leveling'), body: { success: true, data: {} } };
    const { comizy } = provider({ [CHAPTERS_URL]: noChapters });
    await expect(comizy.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'Comizy: the API sent no chapter list for "solo-leveling"',
    });
  });

  it('rejects when the API answers with HTML', async () => {
    const page: Fixture = {
      ...fixture('title-solo-leveling'),
      status: 200,
      body: '<!doctype html><title>Just a moment</title>',
    };
    const { comizy } = provider({ [DETAIL_URL]: page });

    await expect(comizy.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'Comizy: the API answered with something other than JSON',
    });
  });

  it('reports a network failure as a network error', async () => {
    const get = jest.fn().mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    const comizy = new Comizy({ ...createProviderContext(), axios: { get } as any });

    await expect(comizy.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'network',
      message: 'Comizy: Network Error',
    });
  });

  it('derives the API and page URLs from a custom base URL', async () => {
    const detail = fixture('title-solo-leveling');
    const chapters = fixture('chapters-solo-leveling');
    const customDetail = 'https://api.mirror.example/titles/by-slug/solo-leveling?include=details';
    const customChapters = 'https://api.mirror.example/titles/4N90moOv/chapters';
    const { comizy, get } = provider(
      { [customDetail]: detail, [customChapters]: chapters },
      'https://mirror.example/'
    );

    const info = await comizy.fetchMangaInfo('solo-leveling');

    expect([...requested(get)].sort()).toEqual([customChapters, customDetail].sort());
    expect(info.url).toBe('https://mirror.example/solo-leveling');
    expect(info.chapters![0]!.url).toBe('https://mirror.example/solo-leveling/chapter-0-prologue');
  });
});

describe('Comizy fetchChapterPages', () => {
  it('follows the contract, numbering pages from 1 with the Referer the CDN needs', async () => {
    const { comizy, get } = provider();

    const pages = await comizy.fetchChapterPages('solo-leveling/chapter-202');

    expectChapterPages(pages);
    expect(requested(get)).toEqual([CHAPTER_202_URL]);
    expect(pages).toEqual([
      {
        page: 1,
        img: 'https://bx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhlRUlUKAAQGAVEFBVI.webp',
        headerForImage: REFERER,
      },
      {
        page: 2,
        img: 'https://cx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhkHVVILAlJcUVBXU1M.webp',
        headerForImage: REFERER,
      },
      {
        page: 3,
        img: 'https://dx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhlUAVYAUlZdDFwGBAE.webp',
        headerForImage: REFERER,
      },
    ]);
  });

  it('accepts leading and trailing slashes in the id', async () => {
    const { comizy, get } = provider();

    expectChapterPages(await comizy.fetchChapterPages('/solo-leveling/chapter-202/'));

    expect(requested(get)).toEqual([CHAPTER_202_URL]);
  });

  it('uses the custom base URL as the Referer', async () => {
    const customUrl = 'https://api.mirror.example/titles/by-slug/solo-leveling/chapters/chapter-202?include=details';
    const { comizy, get } = provider({ [customUrl]: fixture('chapter-solo-leveling-202') }, 'https://mirror.example/');

    const pages = await comizy.fetchChapterPages('solo-leveling/chapter-202');

    expect(requested(get)).toEqual([customUrl]);
    expect(pages[0]!.headerForImage).toEqual({ Referer: 'https://mirror.example/' });
  });

  it.each([
    'solo-leveling',
    'solo-leveling/',
    'solo-leveling/chapter-202/extra',
    'solo-leveling/Bad Slug',
    'solo-leveling/../x',
    '',
  ])('rejects an invalid chapter id (%j) without a request', async (chapterId) => {
    const { comizy, get } = provider();

    await expect(comizy.fetchChapterPages(chapterId)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: `Comizy: invalid chapter id "${chapterId}"`,
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects with the API error and kind for an unknown chapter', async () => {
    const missing: Fixture = {
      ...fixture('chapter-solo-leveling-202'),
      request: 'GET https://api.comizy.io/titles/by-slug/solo-leveling/chapters/chapter-999?include=details',
      status: 404,
      body: { success: false, message: 'Chapter not found', code: 'NOT_FOUND' },
    };
    const { comizy } = provider({ [url(missing)]: missing });

    await expect(comizy.fetchChapterPages('solo-leveling/chapter-999')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'Comizy: Chapter not found (404)',
    });
  });

  it('rejects when the API sends no chapter or no images', async () => {
    const empty: Fixture = { ...fixture('chapter-solo-leveling-202'), body: { success: true, data: {} } };
    const { comizy } = provider({ [CHAPTER_202_URL]: empty });
    await expect(comizy.fetchChapterPages('solo-leveling/chapter-202')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'Comizy: the API sent no chapter for "solo-leveling/chapter-202"',
    });

    const noImages: Fixture = {
      ...fixture('chapter-solo-leveling-202'),
      body: { success: true, data: { chapter: { slug: 'chapter-202', images: [] } } },
    };
    const { comizy: comizyNoImages } = provider({ [CHAPTER_202_URL]: noImages });
    await expect(comizyNoImages.fetchChapterPages('solo-leveling/chapter-202')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'Comizy: chapter has no pages',
    });
  });

  it('rejects when the API answers with HTML', async () => {
    const page: Fixture = {
      ...fixture('chapter-solo-leveling-202'),
      status: 200,
      body: '<!doctype html><title>Just a moment</title>',
    };
    const { comizy } = provider({ [CHAPTER_202_URL]: page });

    await expect(comizy.fetchChapterPages('solo-leveling/chapter-202')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'Comizy: the API answered with something other than JSON',
    });
  });
});
