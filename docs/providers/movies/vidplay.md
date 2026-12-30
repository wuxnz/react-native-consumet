<h1>VidPlay</h1>

```ts
const vidplay = new MOVIES.VidPlay();
```

The constructor takes an optional provider context and base URL, `new MOVIES.VidPlay(ctx?, customBaseURL?)`. See the [movies guide](../../guides/movies.md).

VidPlay (vidplay.top and its mirrors vidplay.tv, vidplay.org) is a server-rendered movie and TV site with a browser-only player: clicking a server runs an in-page ajax that injects an embed, and the embed's own JavaScript fetches the HLS. That can't be reproduced outside a browser, so **sources are captured with the app's hidden WebView** (`resolveWithWebView`) — the watch page is loaded, a server is started, and the `.m3u8` the player fetches is taken. That needs the native `getStreamWithWebView` (Android; iOS pending), so **playback runs only inside the app**, never in Node.

- **search** — `/index.php?menu=search&query=<query>`, parsing the poster cards (`img.hoverZoomLink`); movie cards link to `/movie/<slug>`, series cards to `/watchseries/<slug>`.
- **info** — `/movie/<slug>` (a movie is its own single episode) or `/watchseries/<slug>` (episodes from `a.dynamic-ep-link`, which carry `data-season`/`data-episode`).
- **servers** — one entry pointing the WebView capture at the watch page.
- **sources** — the watch page is opened in the hidden WebView, the first VidPlay server is started, and its player's `.m3u8` is captured and handed over with the vidplay referer.

Ids are the site's own paths: `movie/<slug>` (`movie/52422-watch-inception-2010-online`), `tv/<slug>` (`tv/from-online-free`) for a series, and `tv/<slug>$sNN-eNN` for an episode.

<h2>Methods</h2>

- [search](#search)
- [fetchMediaInfo](#fetchmediainfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                              |
| --------------- | -------- | ------------------------------------------------------------------------ |
| query           | `string` | query to search for (_e.g. `Inception`_)                                 |
| page (optional) | `number` | page number (default 1); search answers one page, so later pages are empty |

```ts
vidplay.search('Inception').then((data) => console.log(data));
```

returns a promise which resolves into an array of movies and series. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: 'movie/52422-watch-inception-2010-online',
      title: 'Inception',
      url: 'https://vidplay.top/movie/52422-watch-inception-2010-online',
      image: 'https://image.tmdb.org/t/p/w342/oYuLEt3zVCKq57qu2F8dT7NIa6f.jpg',
      type: 'Movie',
      releaseDate: '2010'
    }
    // ...
  ]
}
```

### fetchMediaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                              |
| --------- | -------- | -------------------------------------------------------- |
| mediaId   | `string` | a search result's id (`movie/<slug>` or `tv/<slug>`)     |

```ts
vidplay.fetchMediaInfo('tv/from-online-free').then((data) => console.log(data));
```

returns a promise which resolves into the title with its episodes. (_[`Promise<IMovieInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'tv/from-online-free',
  title: 'From',
  url: 'https://vidplay.top/watchseries/from-online-free',
  image: 'https://image.tmdb.org/t/p/w342/pnrv8tfOcWxu4CrB8N7xK0jYJsR.jpg',
  type: 'TV Series',
  episodes: [
    {
      id: 'tv/from-online-free$s01-e01',
      season: 1,
      number: 1,
      title: "Long Day's Journey Into Night",
      url: 'https://vidplay.top/watchseries/from-online-free/season/1/episode/1'
    }
    // ...
  ]
}
```

A movie's `episodes` holds its single playable entry, whose id is the media id.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type     | Description                         |
| --------- | -------- | ----------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo` |

```ts
vidplay.fetchEpisodeServers('movie/52422-watch-inception-2010-online').then((data) => console.log(data));
```

returns a promise which resolves into the one server the WebView capture reads. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[{ name: 'vidplay-vplay', url: 'https://vidplay.top/movie/52422-watch-inception-2010-online', label: 'VidPlay' }]
```

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type     | Description                         |
| --------- | -------- | ----------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo` |

```ts
vidplay.fetchEpisodeSources('movie/52422-watch-inception-2010-online').then((data) => console.log(data));
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    { url: 'https://.../index.m3u8', isM3U8: true, quality: 'auto' }
  ],
  headers: { Referer: 'https://vidplay.top/' }
}
```

The watch page is opened in the app's hidden WebView, the first VidPlay server is started, and the first `.m3u8` the player fetches is captured. This runs only on a device (Android for now): there is no stream in a Node environment.

<p align="end">(<a href="../../guides/movies.md">back to movies providers list</a>)</p>
