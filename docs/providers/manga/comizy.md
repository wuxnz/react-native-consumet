<h1> Comizy </h1>

```ts
const comizy = new MANGA.Comizy();
```

The constructor takes an optional provider context, `new MANGA.Comizy(ctx?)`, whose axios makes every request (default: `createProviderContext()`). See the [manga guide](../../guides/manga.md).

The provider reads [comizy.io](https://comizy.io) through the JSON API its Next.js pages use, on the `api.` subdomain of the site's base URL (`https://api.comizy.io`). Results follow the shape every manga provider returns ([What every manga provider returns](../../guides/manga.md#what-every-manga-provider-returns)):

- Title ids are the site's slug (`solo-leveling`).
- Chapter ids are `<title slug>/<chapter slug>` (`solo-leveling/chapter-202`, `solo-leveling/vol-2-chapter-121`).
- Chapters come first to last, with `chapterNumber`, `volumeNumber` where the name gives one, an ISO `releaseDate` and the chapter's `url`. A chapter's `title` is its name, or `Chapter 12` when it has none.
- The API lists chapters newest first by an internal number that puts some older-volume chapters out of chapter order and mixes unnumbered notices among them. Numbered chapters sort by their chapter number; an unnumbered chapter stays after the numbered chapter the API listed before it. When every chapter carries a volume, chapters sort by volume first.
- `comizy.io` statuses (`Completed`, `Ongoing`) map to `MediaStatus`, and the release year comes through as `releaseDate` (a number when the API gives only a year).
- Besides the shared fields, results carry `type` (`manhwa`, `manga`, …).
- The page CDN refuses requests without the site as `Referer` (HTTP 403), so every page carries `headerForImage: { Referer: 'https://comizy.io/' }`; send it with the image request. Covers (`rx.comizy.io`) need no Referer.
- Descriptions are plain text. Some summaries name sites inside markdown links (`[<Pocket Comics>](…)`), which are kept as written.

<h2>Methods</h2>

- [search](#search)
- [fetchMangaInfo](#fetchmangainfo)
- [fetchChapterPages](#fetchchapterpages)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                                    |
| --------------- | -------- | ------------------------------------------------------------------------------ |
| query           | `string` | query to search for. (_In this case, we're searching for `solo leveling`_)     |
| page (optional) | `number` | page number, 20 results per page (default: 1)                                  |

Queries longer than 200 characters are cut at the limit, and an empty query returns no results without a request.

```ts
comizy.search('solo leveling').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into a page of manga. (_[`Promise<ISearch<IMangaResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: true,
  totalResults: 677,
  results: [
    {
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['Na Honjaman Level-Up', '나 혼자만 레벨업'],
      image: 'https://rx.comizy.io/covers/c8ccb9d017d6.webp',
      url: 'https://comizy.io/solo-leveling',
      description: '10 years ago, after “the Gate” that connected the real world with the monster world opened, ...',
      status: 'Completed', // MediaStatus.COMPLETED
      genres: ['Action', 'Adventure', 'Fantasy', 'Drama'],
      type: 'manhwa'
    },
    {...}
  ]
}
```

### fetchMangaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                           |
| --------- | -------- | ----------------------------------------------------- |
| mangaId   | `string` | manga id (_can be found in the manga search results_) |

```ts
comizy.fetchMangaInfo('solo-leveling').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an manga info object (including the chapters). (_[`Promise<IMangaInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'solo-leveling',
  title: 'Solo Leveling',
  altTitles: ['Na Honjaman Level-Up', '나 혼자만 레벨업'],
  image: 'https://rx.comizy.io/covers/c8ccb9d017d6.webp',
  url: 'https://comizy.io/solo-leveling',
  description: '10 years ago, after “the Gate” ...',
  status: 'Completed', // MediaStatus.COMPLETED
  releaseDate: 2018,
  genres: ['Action', 'Adventure', 'Fantasy', 'Drama'],
  authors: ['h-goon (현군)', '추공 (Chugong)', ...],
  artists: ['Jang Sung-Rak (장성락)', 'REDICE Studio (레드아이스 스튜디오)'],
  type: 'manhwa',
  chapters: [
    {
      id: 'solo-leveling/chapter-0-prologue',
      title: 'Chapter 0: Prologue',
      chapterNumber: 0,
      releaseDate: '2019-12-20T00:37:12.000Z',
      url: 'https://comizy.io/solo-leveling/chapter-0-prologue'
    },
    {
      id: 'solo-leveling/chapter-0-1',
      title: 'Chapter 0.1',
      chapterNumber: 0.1,
      releaseDate: '2026-06-25T12:27:51.000Z',
      url: 'https://comizy.io/solo-leveling/chapter-0-1'
    },
    {...},
    {
      id: 'solo-leveling/vol-2-chapter-121',
      title: 'Vol.2 Chapter 121',
      chapterNumber: 121,
      volumeNumber: 2,
      releaseDate: '2020-10-02T03:35:12.000Z',
      url: 'https://comizy.io/solo-leveling/vol-2-chapter-121'
    },
    {...},
    {
      id: 'solo-leveling/chapter-202',
      title: 'Chapter 202',
      chapterNumber: 202,
      releaseDate: '2025-01-10T14:29:04.000Z',
      url: 'https://comizy.io/solo-leveling/chapter-202'
    }
  ]
}
```

An unknown slug rejects with the API's own message, `Comizy: Title not found (404)`, as a `ProviderError` of kind `not-found`.

### fetchChapterPages

<h4>Parameters</h4>

| Parameter | Type     | Description                                   |
| --------- | -------- | --------------------------------------------- |
| chapterId | `string` | chapter id (_can be found in the manga info_) |

```ts
comizy.fetchChapterPages('solo-leveling/chapter-202').then((data) => {
  console.log(data);
});
```

returns an array of pages, counted from 1, each with the Referer the CDN needs. (_[`Promise<IMangaChapterPage[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    page: 1,
    img: 'https://bx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhlRUlUKAAQGAVEFBVI.webp',
    headerForImage: { Referer: 'https://comizy.io/' }
  },
  {
    page: 2,
    img: 'https://cx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhkHVVILAlJcUVBXU1M.webp',
    headerForImage: { Referer: 'https://comizy.io/' }
  },
  {
    page: 3,
    img: 'https://dx.cmzcdnb.site/e/E0BcDwYeBVVSUk0BAQAFBlNWXhlUAVYAUlZdDFwGBAE.webp',
    headerForImage: { Referer: 'https://comizy.io/' }
  },
  {...}
]
```

<p align="end">(<a href="../../guides/manga.md">Back to Providers List</a>)</p>
