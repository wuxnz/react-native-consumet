<h1>FlixHQ</h1>

```ts
const flixhq = new MOVIES.FlixHQ();
```

The constructor takes an optional provider context and base URL, `new MOVIES.FlixHQ(ctx?, customBaseURL?)`. See the [movies guide](../../guides/movies.md).

FlixHQ (flixhqz.net and its rotating mirrors) is a server-rendered movie and TV site. It needs no sign-in, and its player resolves server-side:

- **search** — `/livesearch?q=<query>`, the autocomplete, which answers the query (the path-based `/search/<query>` ignores it and returns a generic grid).
- **info** — `/watch-movie/<slug>/` (a movie is its own single episode) or `/watch-series/<slug>/` (its episodes link to `/episode/<slug>/sNN-eNN/`).
- **servers** — every watch and episode page carries a `data-token`; `POST`-ing it to `/ajax/ajax.php` as `players=<token>` returns a JSON server list. The provider keeps the **Vidmoly** (`kaembed`) embeds, whose JWPlayer page names its HLS in a plain `sources:[{file:"…m3u8"}]`; the site's own `/e/` player (listed as `FlixHQ`) only redirects through client-side JavaScript, and videasy resolves in a browser, so both are left out rather than listed as servers that can't play.
- **sources** — the Vidmoly embed is read to its HLS master and subtitles. The origin CDN gates the stream on the embed's referer, returned in `headers`.

Ids are the site's own paths: `movie/<slug>` and `series/<slug>` for a title, and `series/<slug>$sNN-eNN` for an episode (a movie's episode id is its media id).

> **Series note.** The site currently serves streams for **movies** only; every series episode's `/ajax/ajax.php` answers `No playable sources`, so `fetchEpisodeSources` reports not-found for a series until the site populates it. Series still list their seasons and episodes, and play through the same resolver once sources appear.

<h2>Methods</h2>

- [search](#search)
- [fetchMediaInfo](#fetchmediainfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                              |
| --------------- | -------- | ------------------------------------------------------------------------ |
| query           | `string` | query to search for (_e.g. `The Hunger Games`_)                          |
| page (optional) | `number` | page number (default 1); `/livesearch` answers one page, so later pages are empty |

```ts
flixhq.search('The Hunger Games').then((data) => console.log(data));
```

returns a promise which resolves into an array of movies and series. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: 'movie/the-hunger-games-2012-watch-online',
      title: 'The Hunger Games',
      url: 'https://flixhqz.net/watch-movie/the-hunger-games-2012-watch-online/',
      image: 'https://image.tmdb.org/t/p/w92/yXCbOiVDCxO71zI7cuwBRXdftq8.jpg',
      type: 'Movie',
      releaseDate: '2012'
    }
    // ...
  ]
}
```

### fetchMediaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                     |
| --------- | -------- | --------------------------------------------------------------- |
| mediaId   | `string` | a search result's id (`movie/<slug>` or `series/<slug>`)        |

```ts
flixhq.fetchMediaInfo('series/breaking-bad-2008-watch-online').then((data) => console.log(data));
```

returns a promise which resolves into the title with its episodes. (_[`Promise<IMovieInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'series/breaking-bad-2008-watch-online',
  title: 'Breaking Bad',
  url: 'https://flixhqz.net/watch-series/breaking-bad-2008-watch-online/',
  image: 'https://image.tmdb.org/t/p/.../breaking-bad.jpg',
  type: 'TV Series',
  releaseDate: '2008',
  episodes: [
    {
      id: 'series/breaking-bad-2008-watch-online$s01-e01',
      season: 1,
      number: 1,
      title: 'Pilot',
      url: 'https://flixhqz.net/episode/breaking-bad-2008-watch-online/s01-e01/'
    }
    // ...
  ]
}
```

A movie's `episodes` holds its single playable entry, whose id is the media id.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type     | Description                                   |
| --------- | -------- | --------------------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo`           |

```ts
flixhq.fetchEpisodeServers('movie/the-hunger-games-2012-watch-online').then((data) => console.log(data));
```

returns a promise which resolves into the episode's servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[{ name: 'flixhq-vidmoly', url: 'https://kaembed.net/embed-rn1qvceosd3v.html?...', label: 'Vidmoly' }]
```

The page's `data-token` is posted to `/ajax/ajax.php`; only the resolvable Vidmoly embeds are returned (the site's own `/e/` player and videasy resolve in a browser and are left to other extensions).

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                 |
| --------- | -------- | --------------------------------------------------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo`                                         |
| _mediaId  | `string` | unused; the episode id names the title                                      |
| server    | `string` | optional, a server name from `fetchEpisodeServers`; the first that plays when omitted |

```ts
flixhq.fetchEpisodeSources('movie/the-hunger-games-2012-watch-online').then((data) => console.log(data));
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    { url: 'https://prx-de-w-3.vmptp.online/hls2/.../master.m3u8?t=...', isM3U8: true, quality: 'auto' }
  ],
  subtitles: [ /* { url, lang } where the embed lists captions */ ],
  headers: { Referer: 'https://kaembed.net/' }
}
```

The provider tries each server in turn: a file host that fails to read leaves the others to play. The stream is an HLS master, handed over whole with the referer its CDN gates it on.

<p align="end">(<a href="../../guides/movies.md">back to movies providers list</a>)</p>
