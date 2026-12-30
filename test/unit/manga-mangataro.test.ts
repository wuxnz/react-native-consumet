import { createHash } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { MediaStatus } from '../../src/models';
import { MangaTaro } from '../../src/providers/manga/mangataro';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { expectChapterPages, expectMangaInfo, expectMangaSearch } from './helpers/manga-contract';

/** A recorded mangataro.org response (trimmed; `note` says how), keyed by its request. */
type Fixture = {
  request: string;
  recordedAt?: string;
  note?: string;
  status: number;
  body: any;
  headers?: Record<string, string>;
};

const BASE = 'https://mangataro.org';
const SEARCH_URL = `${BASE}/wp-json/manga/v1/search`;
// The chapter fixtures were recorded with this timestamp, so every chapter-list URL has its token.
const NOW = 1798647414 * 1000;
const dir = join(__dirname, 'fixtures/manga/mangataro');
const fixtures: Fixture[] = readdirSync(dir).map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')));
const fixture = (name: string): Fixture => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
const clone = (f: Fixture, patch: Partial<Fixture> = {}): Fixture => ({ ...JSON.parse(JSON.stringify(f)), ...patch });

const md5 = (value: string) => createHash('md5').update(value).digest('hex');
const tokenAt = (ts: number) => {
  const hour = new Date(ts * 1000).toISOString().slice(0, 13).replace(/[-T:]/g, '');
  return md5(`${ts}mng_ch_${hour}`).slice(0, 16);
};
const TS = Math.floor(NOW / 1000);
const TOKEN = tokenAt(TS);
const chaptersUrl = (mangaId: number, offset = 0, base = BASE) =>
  `${base}/auth/manga-chapters?manga_id=${mangaId}&offset=${offset}&limit=500&order=ASC&_t=${TOKEN}&_ts=${TS}`;

const respond = (f: Fixture) => {
  if (f.status >= 400)
    throw Object.assign(new Error(`Request failed with status code ${f.status}`), {
      response: { status: f.status, data: f.body, headers: f.headers },
    });
  return { status: f.status, data: f.body, headers: f.headers };
};

/**
 * A provider whose context axios answers each GET and POST with the fixture recorded for that
 * request (routes map other URLs, or `POST <url> <json body>`, to a fixture). Error statuses reject
 * the way axios does, with the response's headers.
 */
const provider = (routes: Record<string, Fixture> = {}, customBaseURL?: string) => {
  const getRoutes = new Map<string, Fixture>();
  const postRoutes = new Map<string, Fixture>();
  for (const f of fixtures) {
    if (f.request.startsWith('GET ')) getRoutes.set(f.request.slice(4), f);
    else if (f.request.startsWith('POST ')) postRoutes.set(f.request, f);
  }
  const get = jest.fn(async (requested: string) => {
    const f = routes[requested] ?? getRoutes.get(requested);
    if (!f) throw new Error(`no fixture for ${requested}`);
    return respond(f);
  });
  const post = jest.fn(async (requested: string, body: unknown) => {
    const key = `POST ${requested} ${JSON.stringify(body)}`;
    const f = routes[key] ?? routes[requested] ?? postRoutes.get(key);
    if (!f) throw new Error(`no fixture for ${key}`);
    return respond(f);
  });
  const mangataro = new MangaTaro({ ...createProviderContext(), axios: { get, post } as any }, customBaseURL);
  return { mangataro, get, post };
};
const requested = (get: jest.Mock) => get.mock.calls.map(([requestUrl]) => requestUrl);

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('MangaTaro search', () => {
  it('follows the contract and maps the search API fields', async () => {
    const { mangataro, get, post } = provider();

    const search = await mangataro.search('solo leveling');

    expectMangaSearch(search);
    expect(get).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(SEARCH_URL, { query: 'solo leveling' }, {
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
    });
    expect(search.currentPage).toBe(1);
    expect(search.hasNextPage).toBe(false);
    expect(search).not.toHaveProperty('totalResults');
    expect(search.results).toHaveLength(4);
    expect(search.results[0]).toMatchObject({
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['나 혼자만 레벨업', 'Na Honjaman Level Up', 'I Level Up Alone'],
      image: 'https://mangataro.org/content/media/222295l.webp',
      url: 'https://mangataro.org/manga/solo-leveling',
      status: MediaStatus.COMPLETED,
      authors: ['Chugong', 'Jang', 'Sung-rak', 'Disciples'],
      type: 'manhwa',
    });
    expect(search.results[0]!.description).toContain('Ten years ago, "the Gate" appeared');
    expect(search.results[1]).toMatchObject({
      id: 'solo-leveling-arise',
      title: 'Solo Leveling: Arise',
      status: MediaStatus.ONGOING,
      type: 'manhwa',
    });
    // The API sends HTML entities in some summaries.
    expect(search.results[1]!.description).toContain('based on the game "Solo Leveling: Arise", this spin-off');
    // An alternative name that only repeats the title is not carried.
    expect(search.results[3]).toMatchObject({ id: 'solo-leveling-ragnarok', title: 'Solo Leveling: Ragnarok' });
    expect(search.results[3]).not.toHaveProperty('altTitles');
  });

  it('returns the same single page for any page number', async () => {
    const { mangataro, post } = provider();

    const first = await mangataro.search('solo leveling');
    const second = await mangataro.search('solo leveling', 2);

    expect(post).toHaveBeenCalledTimes(2);
    expect(second.currentPage).toBe(2);
    expect(second.hasNextPage).toBe(false);
    expect(second.results.map((result) => result.id)).toEqual(first.results.map((result) => result.id));
  });

  it('normalizes an invalid page number to 1', async () => {
    const { mangataro } = provider();

    expect((await mangataro.search('solo leveling', 0)).currentPage).toBe(1);
    expect((await mangataro.search('solo leveling', Number.NaN)).currentPage).toBe(1);
  });

  it('trims the query and returns no results when nothing matches', async () => {
    const { mangataro, post } = provider();

    const search = await mangataro.search('  zzzzqqqxxnf  ');

    expect(post).toHaveBeenCalledWith(SEARCH_URL, { query: 'zzzzqqqxxnf' }, expect.anything());
    expect(search).toEqual({ currentPage: 1, hasNextPage: false, results: [] });
  });

  it('returns nothing for an empty query without a request', async () => {
    const { mangataro, post } = provider();

    expect(await mangataro.search('   ')).toEqual({ currentPage: 1, hasNextPage: false, results: [] });
    expect(await mangataro.search('', 3)).toEqual({ currentPage: 3, hasNextPage: false, results: [] });
    expect(post).not.toHaveBeenCalled();
  });

  it('caps a long query at the API limit', async () => {
    const { mangataro, post } = provider({ [SEARCH_URL]: fixture('search-empty') });

    await mangataro.search('a'.repeat(250));

    expect(post).toHaveBeenCalledWith(SEARCH_URL, { query: 'a'.repeat(200) }, expect.anything());
  });

  it('turns HTML summaries into plain text and drops repeated names', async () => {
    const page = clone(fixture('search-solo-leveling'));
    const item = page.body[0];
    item.description = '<p>First<br>second &amp; more</p>\r\n<p>Next</p>';
    item.alt_titles = ['Solo Leveling', 'Na Honjaman Level-Up', 'Na Honjaman Level-Up', '  ', 'alt 2', 'Alt 2'];
    item.authors = ['Chugong', 'Chugong', ' ', 'Jang'];
    const { mangataro } = provider({ [SEARCH_URL]: page });

    const { results } = await mangataro.search('solo leveling');

    expect(results[0]!.description).toBe('First\nsecond & more\n\nNext');
    expect(results[0]!.altTitles).toEqual(['Na Honjaman Level-Up', 'alt 2']);
    expect(results[0]!.authors).toEqual(['Chugong', 'Jang']);
  });

  it('skips malformed items and fills in what the API leaves out', async () => {
    const page: Fixture = {
      request: `POST ${SEARCH_URL} {"query":"x"}`,
      status: 200,
      body: [
        null,
        'text',
        42,
        { slug: 'Bad Slug', title: 'Bad' },
        { slug: 'no-title' },
        {
          slug: 'valid-one',
          title: '  Valid   One  ',
          alt_titles: 'not-a-list',
          authors: ['A', 'A', ' ', 'B'],
          thumbnail: '/media/cover.webp',
        },
      ],
    };
    const { mangataro } = provider({ [SEARCH_URL]: page });

    const search = await mangataro.search('x');

    expect(search.results).toEqual([
      {
        id: 'valid-one',
        title: 'Valid One',
        image: 'https://mangataro.org/media/cover.webp',
        url: 'https://mangataro.org/manga/valid-one',
        authors: ['A', 'B'],
      },
    ]);
  });

  it('rejects when the API answers with something other than JSON', async () => {
    const page: Fixture = { request: `POST ${SEARCH_URL} {"query":"solo leveling"}`, status: 200, body: '<!doctype html>' };
    const { mangataro } = provider({ [SEARCH_URL]: page });

    await expect(mangataro.search('solo leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the API answered with something other than JSON',
    });
  });

  it('rejects when the API sends JSON that is not a result list', async () => {
    const page: Fixture = { request: `POST ${SEARCH_URL} {"query":"solo leveling"}`, status: 200, body: { error: 'nope' } };
    const { mangataro } = provider({ [SEARCH_URL]: page });

    await expect(mangataro.search('solo leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the API answered with something other than a result list',
    });
  });

  it("reports a failed search with the API's message and status", async () => {
    const page: Fixture = {
      request: `POST ${SEARCH_URL} {"query":"solo leveling"}`,
      status: 503,
      body: { success: false, message: 'Service unavailable' },
    };
    const { mangataro } = provider({ [SEARCH_URL]: page });

    await expect(mangataro.search('solo leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'blocked',
      message: 'MangaTaro: Service unavailable (503)',
    });
  });

  it('reports a network failure as a network error', async () => {
    const post = jest.fn().mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    const mangataro = new MangaTaro({ ...createProviderContext(), axios: { post } as any });

    await expect(mangataro.search('solo leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'network',
      message: 'MangaTaro: Network Error',
    });
  });
});

describe('MangaTaro fetchMangaInfo', () => {
  it('follows the contract and reads the title page and its chapters', async () => {
    const { mangataro, get } = provider();

    const info = await mangataro.fetchMangaInfo('solo-leveling');

    expectMangaInfo(info);
    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling`, chaptersUrl(9066)]);
    expect(TOKEN).toBe('fc84092a52822573');
    expect(info).toMatchObject({
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['나 혼자만 레벨업', 'Na Honjaman Level Up', 'I Level Up Alone'],
      image: 'https://mangataro.org/content/media/222295l.webp',
      url: 'https://mangataro.org/manga/solo-leveling',
      status: MediaStatus.COMPLETED,
      releaseDate: 2018,
      authors: ['Chugong', 'Jang', 'Sung-rak', 'Disciples'],
      genres: ['Action', 'Adult Cast', 'Adventure', 'Fantasy'],
      type: 'manhwa',
    });
    expect(info.description).toContain('Ten years ago, “the Gate” appeared');
    expect(info.description).toContain('[Written by MAL Rewrite]');
    expect(info.description).not.toMatch(/<\/?p>/);
    expect(info.chapters).toHaveLength(5);
    expect(info.chapters![0]).toEqual({
      id: '9069',
      title: 'Chapter 0',
      chapterNumber: 0,
      language: 'en',
      url: 'https://mangataro.org/read/solo-leveling/ch0-9069',
    });
    expect(info.chapters!.map((chapter) => chapter.chapterNumber)).toEqual([0, 1, 2, 199, 200]);
    expect(info.chapters![3]).toMatchObject({ id: '9353', title: 'Side Story 20', chapterNumber: 199 });
    expect(info.chapters![4]).toMatchObject({ id: '9355', title: 'Side Story 21 [END]', chapterNumber: 200 });
    expect(info.chapters!.every((chapter) => !('releaseDate' in chapter))).toBe(true);
  });

  it('pages through the chapter list until has_more is false', async () => {
    const { mangataro, get } = provider();

    const info = await mangataro.fetchMangaInfo('one-piece');

    expectMangaInfo(info);
    expect(requested(get)).toEqual([`${BASE}/manga/one-piece`, chaptersUrl(47, 0), chaptersUrl(47, 2)]);
    // "ONE PIECE" differs from the title only in case, so it is not carried as an alternative.
    expect(info).not.toHaveProperty('altTitles');
    expect(info).toMatchObject({
      id: 'one-piece',
      title: 'One Piece',
      image: 'https://mangataro.org/content/media/one-piece.jpg',
      status: MediaStatus.ONGOING,
      releaseDate: 1997,
      authors: ['Oda', 'Eiichiro'],
      genres: ['Action', 'Adventure', 'Fantasy', 'Shounen'],
      type: 'manga',
    });
    expect(info.chapters).toHaveLength(4);
    expect(info.chapters!.map((chapter) => chapter.id)).toEqual(['50', '52', '53', '54']);
    expect(info.chapters!.map((chapter) => chapter.title)).toEqual([
      'Romance Dawn',
      'They call him "Straw Hat Luffy"',
      'Pirate Hunter Zoro Enters',
      'The Great Captain Morgan',
    ]);
    expect(info.chapters!.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3, 4]);
  });

  it('lists text chapters of a novel and keeps them in order', async () => {
    const { mangataro, get } = provider();

    const info = await mangataro.fetchMangaInfo('solo-leveling-novel');

    expectMangaInfo(info);
    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling-novel`, chaptersUrl(326085)]);
    expect(info).toMatchObject({
      id: 'solo-leveling-novel',
      title: 'Solo Leveling (Novel)',
      status: MediaStatus.COMPLETED,
      releaseDate: 2016,
      authors: ['Chugong', 'Jang Sung-Lak', '추공'],
      type: 'novel',
    });
    expect(info.altTitles).toHaveLength(8);
    expect(info.altTitles).toContain('I Alone Level-Up');
    expect(info.genres).toContain('Action');
    // "Novel" is the type badge repeated as a tag.
    expect(info.genres).not.toContain('Novel');
    expect(info.chapters).toEqual([
      {
        id: '326087',
        title: 'Prologue',
        chapterNumber: 1,
        language: 'en',
        url: 'https://mangataro.org/read/solo-leveling-novel/ch1-326087',
      },
      {
        id: '326088',
        title: 'Chapter 2',
        chapterNumber: 2,
        language: 'en',
        url: 'https://mangataro.org/read/solo-leveling-novel/ch2-326088',
      },
      {
        id: '326089',
        title: 'Chapter 3',
        chapterNumber: 3,
        language: 'en',
        url: 'https://mangataro.org/read/solo-leveling-novel/ch3-326089',
      },
    ]);
  });

  it('maps chapter fields, skips invalid or repeated ids and keeps the listed order', async () => {
    const page: Fixture = {
      request: `GET ${chaptersUrl(9066)}`,
      status: 200,
      body: {
        success: true,
        has_more: false,
        chapters: [
          { id: '1', chapter: '10', title: 'N/A', language: 'EN', group_name: 'Group', url: '/read/x/ch10-1' },
          { id: '2', chapter: 'Vol.2 Ch. 11', title: 'Named Chapter', language: 'en' },
          { id: '2', chapter: '11', title: 'Duplicate' },
          { id: '', chapter: '12' },
          { id: 'abc', chapter: '13' },
          { id: '3', chapter: 'Extra', title: 'Bonus' },
        ],
      },
    };
    const { mangataro } = provider({ [chaptersUrl(9066)]: page });

    const info = await mangataro.fetchMangaInfo('solo-leveling');

    expect(info.chapters).toEqual([
      {
        id: '1',
        title: 'Chapter 10',
        chapterNumber: 10,
        language: 'en',
        scanlator: 'Group',
        url: 'https://mangataro.org/read/x/ch10-1',
      },
      { id: '2', title: 'Named Chapter', chapterNumber: 11, volumeNumber: 2, language: 'en' },
      { id: '3', title: 'Bonus' },
    ]);
  });

  it('accepts leading and trailing slashes in the id', async () => {
    const { mangataro, get } = provider();

    const info = await mangataro.fetchMangaInfo('/solo-leveling/');

    expect(info.id).toBe('solo-leveling');
    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling`, chaptersUrl(9066)]);
  });

  it.each(['../etc/passwd', 'Bad Slug', 'solo_leveling', ''])(
    'rejects an invalid id (%j) without a request',
    async (mangaId) => {
      const { mangataro, get } = provider();

      await expect(mangataro.fetchMangaInfo(mangaId)).rejects.toMatchObject({
        name: 'ProviderError',
        kind: 'not-found',
        message: `MangaTaro: invalid manga id "${mangaId}"`,
      });
      expect(get).not.toHaveBeenCalled();
    }
  );

  it('rejects an unknown title as not-found', async () => {
    const { mangataro, get } = provider();

    await expect(mangataro.fetchMangaInfo('does-not-exist-xyz')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: manga "does-not-exist-xyz" not found (404)',
    });
    expect(requested(get)).toEqual([`${BASE}/manga/does-not-exist-xyz`]);
  });

  it('rejects a page without a title or a manga id', async () => {
    const page = fixture('title-solo-leveling');
    const noTitle: Fixture = {
      ...page,
      body: page.body.replace(/(<h1[^>]*>)[^<]*(<\/h1>)/, '$1$2'),
    };
    const { mangataro: missingTitle } = provider({ [`${BASE}/manga/solo-leveling`]: noTitle });
    await expect(missingTitle.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the page for "solo-leveling" has no title',
    });

    const noId: Fixture = {
      ...page,
      body: page.body.replace('data-manga-id="9066"', 'data-manga-id=""'),
    };
    const { mangataro: missingId, get } = provider({ [`${BASE}/manga/solo-leveling`]: noId });
    await expect(missingId.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the page for "solo-leveling" has no manga id',
    });
    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling`]);
  });

  it('rejects an empty title page', async () => {
    const empty: Fixture = { request: `GET ${BASE}/manga/solo-leveling`, status: 200, body: '   ' };
    const { mangataro } = provider({ [`${BASE}/manga/solo-leveling`]: empty });

    await expect(mangataro.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the site sent an empty page for "solo-leveling"',
    });
  });

  it('rejects when the chapter list is missing, refused or not JSON', async () => {
    const noList: Fixture = { request: `GET ${chaptersUrl(9066)}`, status: 200, body: { success: true } };
    const { mangataro: missing } = provider({ [chaptersUrl(9066)]: noList });
    await expect(missing.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the API sent no chapter list for "solo-leveling"',
    });

    const refused: Fixture = {
      request: `GET ${chaptersUrl(9066)}`,
      status: 200,
      body: { success: false, message: 'Invalid request' },
    };
    const { mangataro: refusedProvider } = provider({ [chaptersUrl(9066)]: refused });
    await expect(refusedProvider.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: Invalid request',
    });

    const html: Fixture = { request: `GET ${chaptersUrl(9066)}`, status: 200, body: '<!doctype html>' };
    const { mangataro: htmlProvider } = provider({ [chaptersUrl(9066)]: html });
    await expect(htmlProvider.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the API answered with something other than JSON',
    });
  });

  it('retries the chapter list once with the server time when the device clock is off', async () => {
    const serverTs = Date.UTC(2026, 11, 30, 17, 30, 0) / 1000;
    const retryUrl = `${BASE}/auth/manga-chapters?manga_id=9066&offset=0&limit=500&order=ASC&_t=${tokenAt(serverTs)}&_ts=${serverTs}`;
    const stale: Fixture = {
      request: `GET ${chaptersUrl(9066)}`,
      status: 403,
      headers: { date: 'Wed, 30 Dec 2026 17:30:00 GMT' },
      body: { success: false, message: 'Invalid request' },
    };
    const { mangataro, get } = provider({
      [chaptersUrl(9066)]: stale,
      [retryUrl]: fixture('chapters-solo-leveling-page-1'),
    });

    const info = await mangataro.fetchMangaInfo('solo-leveling');

    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling`, chaptersUrl(9066), retryUrl]);
    expect(info.chapters!.map((chapter) => chapter.id)).toEqual(['9069', '9070', '9071', '9353', '9355']);
  });

  it('rejects a 403 without a usable Date header and does not retry', async () => {
    const stale: Fixture = {
      request: `GET ${chaptersUrl(9066)}`,
      status: 403,
      body: { success: false, message: 'Invalid request' },
    };
    const { mangataro, get } = provider({ [chaptersUrl(9066)]: stale });

    await expect(mangataro.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'blocked',
      message: 'MangaTaro: Invalid request (403)',
    });
    expect(requested(get)).toEqual([`${BASE}/manga/solo-leveling`, chaptersUrl(9066)]);
  });

  it('reports a network failure as a network error', async () => {
    const get = jest.fn().mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }));
    const mangataro = new MangaTaro({ ...createProviderContext(), axios: { get } as any });

    await expect(mangataro.fetchMangaInfo('solo-leveling')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'network',
      message: 'MangaTaro: Network Error',
    });
  });

  it('derives the page and API URLs from a custom base URL', async () => {
    const base = 'https://mirror.example';
    const { mangataro, get } = provider(
      {
        [`${base}/manga/solo-leveling`]: fixture('title-solo-leveling'),
        [chaptersUrl(9066, 0, base)]: fixture('chapters-solo-leveling-page-1'),
      },
      `${base}/`
    );

    const info = await mangataro.fetchMangaInfo('solo-leveling');

    expect(requested(get)).toEqual([`${base}/manga/solo-leveling`, chaptersUrl(9066, 0, base)]);
    expect(info.url).toBe(`${base}/manga/solo-leveling`);
  });
});

describe('MangaTaro fetchChapterPages', () => {
  it('follows the contract and lists the chapter images without image headers', async () => {
    const { mangataro, get } = provider();

    const pages = await mangataro.fetchChapterPages('9069');

    expectChapterPages(pages);
    expect(requested(get)).toEqual([`${BASE}/auth/chapter-content?chapter_id=9069`]);
    expect(pages).toHaveLength(20);
    expect(pages[0]).toEqual({
      page: 1,
      img: 'https://mangataro.yachts/storage/chapters/6c5a18dbfeabda4aa88cd682790343cd/001.webp',
    });
    expect(pages[19]).toEqual({
      page: 20,
      img: 'https://mangataro.yachts/storage/chapters/6c5a18dbfeabda4aa88cd682790343cd/020.webp',
    });
    expect(pages.every((page) => !('headerForImage' in page))).toBe(true);
  });

  it('accepts whitespace around the chapter id', async () => {
    const { mangataro, get } = provider();

    await mangataro.fetchChapterPages(' 9069 ');

    expect(requested(get)).toEqual([`${BASE}/auth/chapter-content?chapter_id=9069`]);
  });

  it('rejects a text chapter (a novel chapter) as having no page images', async () => {
    const { mangataro } = provider();

    await expect(mangataro.fetchChapterPages('326087')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: chapter "326087" is a text chapter and has no page images',
    });
  });

  it.each(['', 'abc', '0', '0123', '../x', '9'.repeat(14), '9069/1'])(
    'rejects an invalid chapter id (%j) without a request',
    async (chapterId) => {
      const { mangataro, get } = provider();

      await expect(mangataro.fetchChapterPages(chapterId)).rejects.toMatchObject({
        name: 'ProviderError',
        kind: 'not-found',
        message: `MangaTaro: invalid chapter id "${chapterId}"`,
      });
      expect(get).not.toHaveBeenCalled();
    }
  );

  it('rejects an unknown chapter with the API error', async () => {
    const { mangataro } = provider();

    await expect(mangataro.fetchChapterPages('999999999')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: Chapter not found (404)',
    });
  });

  it('rejects a refused chapter response and one without images', async () => {
    const url = `${BASE}/auth/chapter-content?chapter_id=9069`;
    const refused: Fixture = { request: `GET ${url}`, status: 200, body: { success: false, message: 'Chapter not found' } };
    const { mangataro: refusedProvider } = provider({ [url]: refused });
    await expect(refusedProvider.fetchChapterPages('9069')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: Chapter not found',
    });

    const silent: Fixture = { request: `GET ${url}`, status: 200, body: { success: false } };
    const { mangataro: silentProvider } = provider({ [url]: silent });
    await expect(silentProvider.fetchChapterPages('9069')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: the API sent no chapter',
    });

    const noImages: Fixture = {
      request: `GET ${url}`,
      status: 200,
      body: { success: true, chapter_type: 'media', images: [] },
    };
    const { mangataro: emptyProvider } = provider({ [url]: noImages });
    await expect(emptyProvider.fetchChapterPages('9069')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: 'MangaTaro: chapter "9069" has no page images',
    });
  });

  it('resolves relative image paths and skips entries that are not usable URLs', async () => {
    const url = `${BASE}/auth/chapter-content?chapter_id=9069`;
    const body: Fixture = {
      request: `GET ${url}`,
      status: 200,
      body: {
        success: true,
        chapter_type: 'media',
        images: ['/storage/a.jpg', '//cdn.example/b.webp', 'javascript:alert(1)', 42, 'https://other.example/c.png'],
      },
    };
    const { mangataro } = provider({ [url]: body });

    const pages = await mangataro.fetchChapterPages('9069');

    expectChapterPages(pages);
    expect(pages.map((page) => page.img)).toEqual([
      'https://mangataro.org/storage/a.jpg',
      'https://cdn.example/b.webp',
      'https://other.example/c.png',
    ]);
  });

  it('rejects when the API answers with something other than JSON or fails', async () => {
    const url = `${BASE}/auth/chapter-content?chapter_id=9069`;
    const html: Fixture = { request: `GET ${url}`, status: 200, body: '<!doctype html>' };
    const { mangataro } = provider({ [url]: html });
    await expect(mangataro.fetchChapterPages('9069')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: the API answered with something other than JSON',
    });

    const broken: Fixture = {
      request: `GET ${url}`,
      status: 500,
      body: { message: 'Something broke' },
    };
    const { mangataro: brokenProvider } = provider({ [url]: broken });
    await expect(brokenProvider.fetchChapterPages('9069')).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'parse',
      message: 'MangaTaro: Something broke (500)',
    });
  });
});
