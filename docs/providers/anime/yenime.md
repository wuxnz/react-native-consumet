<h1>Yenime</h1>

```ts
const yenime = new ANIME.Yenime();
```

The constructor takes an optional provider context and base URL, `new ANIME.Yenime(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

Yenime (`yenime.net`) is keyed by **MyAnimeList ids** and reads from three JSON services, none of which needs a sign-in or a captcha:

- `api.tenrai.org/v1/anime` — a [Jikan](https://jikan.moe)-shaped MAL mirror, for search and a title's details.
- `yenime.net/api/episodes/<mal id>` — the title's episode list, with its own titles and artwork.
- `player.yenime.net/anime-src/mal/<mal id>/<episode number>` — the episode's streams: a **sub** (Japanese audio) and a **dub** (English audio), each with its own subtitle tracks and the episode's intro and outro times.

<details>
<summary>What the provider reads</summary>

| Step    | Request                                          | What it gives                                                            |
| ------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| search  | `GET api.tenrai.org/v1/anime?q=<query>&page=<n>` | a page of MAL titles and the pagination                                  |
| info    | `GET api.tenrai.org/v1/anime/<mal id>`           | the title's names, poster, facts, genres and synopsis                    |
| info    | `GET yenime.net/api/episodes/<mal id>`           | the episode list                                                         |
| servers | `GET player.yenime.net/anime-src/mal/<mal>/<ep>` | the sub and dub streams                                                  |
| sources | the same request                                 | the picked stream, its subtitles, the intro and outro times             |

</details>

The streams and subtitles the player service returns are wrapped in a neonflix proxy URL (`proxy2.neonflix.st/h/<token>/<base64>/master.m3u8`), whose base64 holds the referer on its first line and the origin URL after it. That proxy is unreliable (it answers `502` for whole stretches), while the origin is a **static CDN path gated only by a `Referer`**, so the provider unwraps both and hands them over direct with that referer as a header. See [fetchEpisodeSources](#fetchepisodesources).

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                       |
| --------- | -------- | ----------------------------------------------------------------- |
| query     | `string` | query to search for. (_In this case, we're searching for `Cowboy Bebop`_) |
| page      | `number` | optional, counts from 1                                           |

```ts
yenime.search('Cowboy Bebop').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: '1',
      title: 'Cowboy Bebop',
      japaneseTitle: 'カウボーイビバップ',
      url: 'https://yenime.net/anime/1',
      image: 'https://cdn.myanimelist.net/images/anime/4/19644l.jpg',
      type: 'TV',
      status: 'Completed',
      rating: 8.75,
      releaseDate: '1998',
      totalEpisodes: 26
    }
    // ...
  ]
}
```

The `id` is the title's MyAnimeList id. The API pages at 25 results; `hasNextPage` comes from its `pagination.has_next_page`. A blank query returns an empty result without a request.

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                 |
| --------- | -------- | --------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter (_the MAL id, found in the search results_) |

```ts
yenime.fetchAnimeInfo('1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: '1',
  malId: 1,
  title: 'Cowboy Bebop',
  japaneseTitle: 'カウボーイビバップ',
  synonyms: [ 'カウボーイビバップ' ],
  url: 'https://yenime.net/anime/1',
  image: 'https://cdn.myanimelist.net/images/anime/4/19644l.jpg',
  type: 'TV',
  status: 'Completed',
  rating: 8.75,
  description: 'Crime is timeless. By the year 2071, humanity has expanded across the galaxy...',
  genres: [ 'Action', 'Award Winning', 'Sci-Fi', 'Adult Cast', 'Space' ],
  studios: [ 'Sunrise' ],
  producers: [ 'Bandai Visual' ],
  season: 'SPRING',
  startDate: { year: 1998, month: 4, day: 3 },
  endDate: { year: 1999, month: 4, day: 24 },
  totalEpisodes: 26,
  hasSub: true,
  hasDub: true,
  sub: 26,
  dub: 26,
  episodes: [
    {
      id: '1/1',
      number: 1,
      title: 'Asteroid Blues',
      description: 'In a flashback, Spike Spiegel is shown waiting near a church...',
      image: 'https://img1.ak.crunchyroll.com/i/spire2-tmb/e3a45e86c597fe16...jpg',
      releaseDate: '1998-10-24T00:00:00+00:00',
      isFiller: false,
      url: 'https://yenime.net/anime/1/1'
    }
    // ...
  ]
}
```

`genres` folds in MAL's themes and demographics. The episode id is `<mal id>/<episode number>`, which `fetchEpisodeServers` and `fetchEpisodeSources` read back out.

The site serves nearly its whole catalogue with both a Japanese and an English stream, so `hasSub` and `hasDub` are both `true` whenever the title has episodes; the audio a viewer actually asks for is resolved at [fetchEpisodeSources](#fetchepisodesources), which says so when it is missing. A title the episode service has not indexed opens with no episodes and both flags `false`.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type       | Description                                                            |
| --------- | ---------- | --------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter (_found in the anime info object_) |
| subOrDub  | `SubOrDub` | which audio's stream to list; `SubOrDub.SUB` by default               |

```ts
yenime.fetchEpisodeServers('1/1', SubOrDub.SUB).then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'yenime-sub',
    url: 'https://fetch1.nexabloom.top/anime/02e74f10.../7534d1b5.../master.m3u8',
    label: 'Japanese',
    isDub: false
  }
]
```

An episode has one stream per audio: `SubOrDub.SUB` lists `yenime-sub` (Japanese), `SubOrDub.DUB` lists `yenime-dub` (English). The URL is the origin the proxy wraps, already unwrapped. The provider is registered with `isSourceDirect: true` and `haveMultiServers: false`.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                          |
| --------- | ---------- | ------------------------------------------------------------------------------------ |
| episodeId | `string`   | takes the episode id as a parameter                                                  |
| server    | `string`   | optional, a server name from `fetchEpisodeServers` (or the start of one)             |
| subOrDub  | `SubOrDub` | which audio to play; `SubOrDub.SUB` by default                                       |

```ts
yenime.fetchEpisodeSources('1/1', undefined, SubOrDub.SUB).then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      url: 'https://fetch1.nexabloom.top/anime/02e74f10.../7534d1b5.../master.m3u8',
      isM3U8: true,
      quality: 'auto'
    }
  ],
  subtitles: [
    { lang: 'en', url: 'https://ow13u.mysubsplay.com/anime/.../track_0_English_5.1__CBM_Hydes__eng.vtt' },
    { lang: 'de', url: 'https://ow13u.mysubsplay.com/anime/.../track_4_German__gerdhanse__ger.vtt' }
  ],
  intro: { start: 49, end: 144 },
  outro: { start: 1357, end: 1451 },
  headers: { Referer: 'https://megaplay.buzz/' }
}
```

The player service returns the stream behind a neonflix proxy, but that proxy is unreliable. The provider base64-decodes the proxy URL to the **origin** stream (the base64 holds the referer, then the origin), and returns the origin direct with `headers.Referer`. The origin CDN gates its master, variants and segments on that referer, and the subtitle host accepts it too, so the one header carries the whole playback. The subtitle `.vtt` files are likewise unwrapped to their direct host.

The service lists several subtitle tracks per language (a full one, a signs-and-songs one, a dubtitle, and sometimes several audio mixes). The provider keeps **one per language**, preferring the track the service marks `default`, then a full track over a signs-and-songs one, and reports the language as an ISO 639-1 code. The files are WebVTT, which both Android's and iOS's players read.

`intro` and `outro` are the skip times the player service names for the episode.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
