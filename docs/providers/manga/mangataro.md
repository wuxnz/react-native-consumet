<h1> MangaTaro </h1>

```ts
const mangataro = new MANGA.MangaTaro();
```

The constructor takes an optional provider context, `new MANGA.MangaTaro(ctx?)`, whose axios makes every request (default: `createProviderContext()`), and an optional custom base URL, `new MANGA.MangaTaro(ctx, customBaseURL?)`. See the [manga guide](../../guides/manga.md).

The provider reads [mangataro.org](https://mangataro.org), a manga, manhwa and novel reader on a WordPress theme. Search uses the site's public WordPress search endpoint, title pages are server-rendered HTML, and the chapter list and chapter pages come from the theme's JSON endpoints. Results follow the shape every manga provider returns ([What every manga provider returns](../../guides/manga.md#what-every-manga-provider-returns)):

- Title ids are the site's slug (`solo-leveling`).
- Chapter ids are the site's numeric chapter ids (`9069`).
- The search endpoint returns a single page of results (at most 20) and does not page, so `hasNextPage` is always `false` and every page number returns the same results.
- Title pages give the type badge (`Manhwa`, `Manga`, `Novel`), status (`Completed`, `Ongoing`), year and tags. Genres are the page's tags with the type tag removed (`Manhwa` or `Manga` repeated as a tag is left out). Authors are split on commas and de-duplicated where the site repeats a name. `type` is the badge in lower case.
- Chapters come oldest first, with `chapterNumber` (including decimals such as `179.6`), `language`, the chapter `url` and the `scanlator` when the site names a group. A chapter's `title` is the site's name, or `Chapter 12` when the name is `N/A`. The chapter list only gives relative dates (`2 years ago`), which are left out.
- Novels list their text chapters alongside media chapters. `fetchChapterPages` returns page images only, so a text chapter rejects as `not-found`.
- The chapter-list endpoint requires a token built from the unix time and its UTC hour. A device whose clock is off by an hour or more gets an HTTP 403; the provider retries once using the server's `Date` response header.
- Chapter page images (`mangataro.yachts`) need no headers, so no page carries `headerForImage`.

<h2>Methods</h2>

- [search](#search)
- [fetchMangaInfo](#fetchmangainfo)
- [fetchChapterPages](#fetchchapterpages)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                                |
| --------------- | -------- | -------------------------------------------------------------------------- |
| query           | `string` | query to search for. (_In this case, we're searching for `solo leveling`_) |
| page (optional) | `number` | page number (default: 1); the site's search has a single page              |

Queries longer than 200 characters are cut at the limit, and an empty query returns no results without a request.

```ts
mangataro.search('solo leveling').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into a page of manga. (_[`Promise<ISearch<IMangaResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: 'solo-leveling',
      title: 'Solo Leveling',
      altTitles: ['나 혼자만 레벨업', 'Na Honjaman Level Up', 'I Level Up Alone'],
      image: 'https://mangataro.org/content/media/222295l.webp',
      url: 'https://mangataro.org/manga/solo-leveling',
      description: 'Ten years ago, "the Gate" appeared and connected the real world with the realm of magic and monsters, ...',
      status: 'Completed', // MediaStatus.COMPLETED
      authors: ['Chugong', 'Jang', 'Sung-rak', 'Disciples'],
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
mangataro.fetchMangaInfo('solo-leveling').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an manga info object (including the chapters). (_[`Promise<IMangaInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'solo-leveling',
  title: 'Solo Leveling',
  altTitles: ['나 혼자만 레벨업', 'Na Honjaman Level Up', 'I Level Up Alone'],
  image: 'https://mangataro.org/content/media/222295l.webp',
  url: 'https://mangataro.org/manga/solo-leveling',
  description: 'Ten years ago, "the Gate" appeared and connected the real world with the realm of magic and monsters, ...',
  status: 'Completed', // MediaStatus.COMPLETED
  releaseDate: 2018,
  genres: ['Action', 'Adult Cast', 'Adventure', 'Fantasy'],
  authors: ['Chugong', 'Jang', 'Sung-rak', 'Disciples'],
  type: 'manhwa',
  chapters: [
    {
      id: '9069',
      title: 'Chapter 0',
      chapterNumber: 0,
      language: 'en',
      url: 'https://mangataro.org/read/solo-leveling/ch0-9069'
    },
    {
      id: '9070',
      title: 'Chapter 1',
      chapterNumber: 1,
      language: 'en',
      url: 'https://mangataro.org/read/solo-leveling/ch1-9070'
    },
    {...},
    {
      id: '9353',
      title: 'Side Story 20',
      chapterNumber: 199,
      language: 'en',
      url: 'https://mangataro.org/read/solo-leveling/ch199-9353'
    }
  ]
}
```

An unknown slug rejects with `MangaTaro: manga "does-not-exist-xyz" not found (404)`, as a `ProviderError` of kind `not-found`.

### fetchChapterPages

<h4>Parameters</h4>

| Parameter | Type     | Description                                   |
| --------- | -------- | --------------------------------------------- |
| chapterId | `string` | chapter id (_can be found in the manga info_) |

```ts
mangataro.fetchChapterPages('9069').then((data) => {
  console.log(data);
});
```

returns an array of pages, counted from 1. (_[`Promise<IMangaChapterPage[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    page: 1,
    img: 'https://mangataro.yachts/storage/chapters/6c5a18dbfeabda4aa88cd682790343cd/001.webp'
  },
  {
    page: 2,
    img: 'https://mangataro.yachts/storage/chapters/6c5a18dbfeabda4aa88cd682790343cd/002.webp'
  },
  {...}
]
```

A text chapter (a novel chapter) rejects with `MangaTaro: chapter "326087" is a text chapter and has no page images`, as a `ProviderError` of kind `not-found`.

<p align="end">(<a href="../../guides/manga.md">Back to Providers List</a>)</p>
