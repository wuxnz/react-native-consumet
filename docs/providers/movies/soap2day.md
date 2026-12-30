<h1>Soap2day</h1>

```ts
const soap2day = new MOVIES.Soap2day();
```

The constructor takes an optional provider context and base URL, `new MOVIES.Soap2day(ctx?, customBaseURL?)`. See the [movies guide](../../guides/movies.md).

Soap2day (soap2dayhd.net and its mirrors) is a movie site with a plain JSON catalogue but a browser-only player: an in-page script builds a `ployan.live` embed (AES-GCM keyed on the viewer's Cloudflare region) whose player then fetches the HLS. That handshake can't be reproduced outside a browser, so **sources are captured with the app's hidden WebView** — the film page is loaded, play is clicked, and the `.m3u8` the player fetches is taken. That path needs the native `getStreamWithWebView` (Android; iOS pending), so **playback runs only inside the app**, never in Node.

- **search** — `/searching?q=<query>&limit=48&offset=0` returns `{ data: [{ t, s, d, y }] }`; `d` is `m` for a movie, `t` for a series. Only movies are returned.
- **info** — `/film/<slug>/`, read for its Open Graph title, poster and synopsis. A movie is its own single episode.
- **servers** — one entry pointing the WebView capture at the film page.
- **sources** — the film page is opened in the hidden WebView, play is clicked, and the player's `.m3u8` is captured and handed over with the `ployan.live` referer its CDN expects.

Ids are the site's own film slug: `movie/<slug>` (`movie/inception-2756`); a movie's episode id is its media id.

Movies only for now: the site keeps each season of a show as its own `-season-N-` film entry with an in-page episode picker, left for a later version.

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
| page (optional) | `number` | page number (default 1); `/searching` answers one page, so later pages are empty |

```ts
soap2day.search('Inception').then((data) => console.log(data));
```

returns a promise which resolves into an array of movies. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: 'movie/inception-2756',
      title: 'Inception',
      url: 'https://soap2dayhd.net/film/inception-2756/',
      type: 'Movie',
      releaseDate: '2010'
    }
    // ...
  ]
}
```

### fetchMediaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                               |
| --------- | -------- | ----------------------------------------- |
| mediaId   | `string` | a search result's id (`movie/<slug>`)     |

```ts
soap2day.fetchMediaInfo('movie/inception-2756').then((data) => console.log(data));
```

returns a promise which resolves into the title with its single episode. (_[`Promise<IMovieInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'movie/inception-2756',
  title: 'Inception',
  url: 'https://soap2dayhd.net/film/inception-2756/',
  image: 'https://img.icdn.my.id/cover/w_1280/h_720/inception-2756.jpg',
  description: 'Cobb is a skilled thief who steals corporate secrets ...',
  type: 'Movie',
  episodes: [
    { id: 'movie/inception-2756', title: 'Inception', url: 'https://soap2dayhd.net/film/inception-2756/', number: 1 }
  ]
}
```

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type     | Description                         |
| --------- | -------- | ----------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo` |

```ts
soap2day.fetchEpisodeServers('movie/inception-2756').then((data) => console.log(data));
```

returns a promise which resolves into the one server the WebView capture reads. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[{ name: 'soap2day-ployan', url: 'https://soap2dayhd.net/film/inception-2756/', label: 'Soap2day' }]
```

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type     | Description                         |
| --------- | -------- | ----------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo` |

```ts
soap2day.fetchEpisodeSources('movie/inception-2756').then((data) => console.log(data));
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    { url: 'https://.../index.m3u8', isM3U8: true, quality: 'auto' }
  ],
  headers: { Referer: 'https://ployan.live/' }
}
```

The film page is opened in the app's hidden WebView, play is clicked, and the first `.m3u8` the player fetches is captured. This runs only on a device (Android for now): there is no stream in a Node environment.

<p align="end">(<a href="../../guides/movies.md">back to movies providers list</a>)</p>
