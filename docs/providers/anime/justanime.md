<h1>JustAnime</h1>

```ts
const justanime = new ANIME.JustAnime();
```

The constructor takes an optional provider context and base URL, `new ANIME.JustAnime(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

JustAnime is an AniList-backed catalog at `justanime.to`, served by a JSON API at `core.justanime.to/api`. The API checks the request's `Origin` (`https://justanime.to` or `https://www.justanime.to`), which the provider sends on every call. There is no sign-in and no captcha. An episode has several physical servers (`momo`, `onyx`, `gigi`, `calm`, `revo`, `tara`, `veda`), each with the audio it has (sub, dub and Hindi), streaming HLS masters of their own or, for `gigi` (animegg), direct MP4 files. Subbed, dubbed and Hindi tracks are separate servers.

<details>
<summary>What the provider reads</summary>

| Step    | Request                                       | What it gives                                                                  |
| ------- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| search  | `GET /search?query=<query>&page=<n>`          | 24 results a page and the page info                                            |
| info    | `GET /anime/<id>` and `/anime/<id>/episodes?page=<n>` | the AniList details, 100 episodes a page                                |
| servers | `GET /servers`, `GET /watch/<id>/episode/<n>/servers` | the server catalog and which audio each server has for the episode      |
| sources | `GET /watch/<id>/episode/<n>/<server>`        | the stream, subtitles, intro and outro times and the track's headers           |

The API base is derived from the site URL: `https://justanime.to` becomes `https://core.justanime.to/api`. A title id is the AniList id the site uses, and an episode id is `<AniList id>/<episode number>`. The `/search` endpoint answers HTTP 503 when its upstream is unavailable, which the provider reports as a failure instead of an empty page. A blank query returns no results (the site's popular list is not searched).

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                          |
| --------- | -------- | ------------------------------------------------------------------------------------ |
| query     | `string` | query to search for. (_In this case, We're searching for `Frieren`_)                  |
| page      | `number` | optional, counts from 1                                                              |

```ts
justanime.search('Frieren').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalPages: 1,
  totalResults: 6,
  results: [
    {
      id: '154587',
      title: 'Frieren: Beyond Journey’s End',
      url: 'https://justanime.to/anime/154587/frieren-beyond-journeys-end',
      image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg',
      type: 'TV',
      releaseDate: '2023',
      totalEpisodes: 28
    }
    // ...
  ]
}
```

`/search?query=<query>&page=<n>` answers 24 results a page, with `pageInfo` mapped to `currentPage`, `hasNextPage`, `totalPages` (`lastPage`) and `totalResults` (`total`). A blank or whitespace query returns an empty page without making a request.

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                                |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter. (_the AniList id, found in the search results or the anime info object_) |

```ts
justanime.fetchAnimeInfo('16498').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: '16498',
  title: 'Attack on Titan',
  japaneseTitle: '進撃の巨人',
  synonyms: [ 'SnK', 'AoT', 'Ataque a los Titanes' ],
  url: 'https://justanime.to/anime/16498/attack-on-titan',
  image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498-buvcRTBx4NSm.jpg',
  cover: 'https://image.tmdb.org/t/p/w1280/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg',
  type: 'TV',
  status: 'Completed',
  description: 'Several hundred years ago, humans were nearly exterminated by titans...',
  totalEpisodes: 25,
  genres: [ 'Action', 'Drama', 'Fantasy', 'Mystery' ],
  startDate: { year: 2013, month: 4, day: 7 },
  endDate: { year: 2013, month: 9, day: 28 },
  duration: 24,
  malId: 16498,
  season: 'SPRING',
  isAdult: false,
  trailer: {
    id: 'LHtdKWJdif4',
    site: 'youtube',
    thumbnail: 'https://i.ytimg.com/vi/LHtdKWJdif4/hqdefault.jpg',
    url: 'https://www.youtube.com/watch?v=LHtdKWJdif4'
  },
  relations: [
    {
      id: '18397',
      title: 'Attack on Titan OVA',
      url: 'https://justanime.to/anime/18397/attack-on-titan-ova',
      type: 'OVA',
      relationType: 'OVA 1',
      releaseDate: '2013',
      image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx18397-AnpwhLkSjYL1.jpg'
    }
    // ...
  ],
  recommendations: [
    {
      id: '101348',
      title: 'Vinland Saga',
      url: 'https://justanime.to/anime/101348/vinland-saga',
      type: 'TV',
      releaseDate: '2019',
      totalEpisodes: 24,
      image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx101348-2fhDFPCuMNiz.jpg'
    }
    // ...
  ],
  hasSub: true,
  hasDub: true,
  episodes: [
    {
      id: '16498/1',
      number: 1,
      title: 'To You, in 2000 Years: The Fall of Shiganshina (1)',
      description: "After one hundred years of peace, humanity is suddenly reminded of the terror of being at the Titans' mercy.",
      image: 'https://image.tmdb.org/t/p/w300/e363TDn4uP8jP7kHAXQfHAs6HTR.jpg',
      releaseDate: '2013-04-07',
      url: 'https://justanime.to/watch/16498/attack-on-titan/episode/1'
    }
    // ...
  ]
}
```

The details come from `/anime/<id>` (an AniList title: English, then romaji, then native; HTML descriptions stripped to plain text; relations and recommendations kept when they are anime formats) and the episode list from `/anime/<id>/episodes?page=<n>`, 100 episodes a page, all pages read in order. Episodes are sorted oldest first. Placeholder titles the site writes when it has none (`Episode 101`) are left out. The episode's `url` uses the site's slug for the title (`attack-on-titan`) and its id is `<AniList id>/<episode number>`.

`hasSub` and `hasDub` come from the servers of the first episode (`hasDub` counts dub and Hindi servers). When that request fails, both are left out; the episode list is still returned.

An airing title carries `nextAiringEpisode: { episode, airingTime, timeUntilAiring }` from the API's `airingAt` (Unix seconds). Dates are kept partial when AniList only knows the year or month.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                              |
| --------- | ---------- | ---------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter. (_episode id can be found in the anime info object_) |
| subOrDub  | `SubOrDub` | accepted for the provider contract; the list holds every server and audio               |

```ts
justanime.fetchEpisodeServers('16498/1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'justanime-momo-sub',
    url: 'https://justanime.to/watch/16498/x/episode/1',
    label: 'Momo Sub',
    isDub: false
  },
  {
    name: 'justanime-momo-dub',
    url: 'https://justanime.to/watch/16498/x/episode/1',
    label: 'Momo Dub',
    isDub: true
  },
  // ... onyx, gigi, calm, revo ...
  {
    name: 'justanime-tara-hindi',
    url: 'https://justanime.to/watch/16498/x/episode/1',
    label: 'Tara Hindi',
    isDub: true
  },
  {
    name: 'justanime-veda-hindi',
    url: 'https://justanime.to/watch/16498/x/episode/1',
    label: 'Veda Hindi',
    isDub: true
  }
]
```

`/watch/<id>/episode/<n>/servers` lists each physical server and which of `sub`, `dub` and `hindi` it has. Each audio flag that is `true` becomes a server of its own, named `justanime-<server>-<audio>` (for example `justanime-momo-sub`, `justanime-tara-hindi`); `isDub` is `true` for dub and Hindi servers. Servers are listed in the catalog's order (`momo`, `onyx`, `gigi`, `calm`, `revo`, `tara`, `veda`) and, within a server, sub then dub then Hindi. An episode with no available audio throws a not-found error.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                                     |
| --------- | ---------- | ----------------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter                                                              |
| server    | `string`   | optional, a server name from `fetchEpisodeServers`, the start of one, or a raw server id (`momo`, `tara`); when omitted, the sub server (or the dub server for `SubOrDub.DUB`) |
| subOrDub  | `SubOrDub` | picks the sub or dub audio when no server was named                                              |

In this example, we're getting the sources for the first episode of Attack on Titan from the `momo` server.

```ts
justanime.fetchEpisodeSources('16498/1', 'justanime-momo-sub').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      url: 'https://fetch1.nexabloom.top/anime/7f6ffaa6bb0b408017b62254211691b5/4c98bd2b033b2a58a229617d66fc5ede/master.m3u8?token=...',
      quality: 'auto',
      isM3U8: true
    }
  ],
  headers: { Referer: 'https://megaplay.buzz/' },
  subtitles: [
    {
      lang: 'English',
      url: 'https://qra5z.mysubsplay.com/anime/7f6ffaa6bb0b408017b62254211691b5/4c98bd2b033b2a58a229617d66fc5ede/subtitles/eng-2.vtt'
    },
    {
      lang: 'English 2',
      url: 'https://qra5z.mysubsplay.com/anime/7f6ffaa6bb0b408017b62254211691b5/4c98bd2b033b2a58a229617d66fc5ede/subtitles/eng-3.vtt'
    }
    // ...
  ],
  intro: { start: 138, end: 215 },
  outro: { start: 1452, end: 1542 }
}
```

`/watch/<id>/episode/<n>/<server>` answers one track per audio it has (`sub`, `dub`, `hindi`); a track can be `null`, and a request for an audio the episode doesn't have answers 404, both reported as not-found. The track carries its `sources` (`quality` and `isM3U8` mapped; best quality first), its `headers` (the CDN needs them: `Referer` for every server, and `Origin` too for `calm`, for example `{ Referer: 'https://krussdomi.com/', Origin: 'https://krussdomi.com' }`), its `subtitles` (the storyboard `thumbnails` track is skipped and duplicate URLs dropped; `label` becomes `lang`) and its `intro`/`outro` times when it has them. Servers without subtitles or times leave those fields out.

Most servers return an HLS master and their URL is passed through as it is. `gigi` serves MP4 files (`isM3U8: false`) from `animegg.org/play/...`, which answer a `302` to `vidcache.net`; the provider resolves the redirect with a `HEAD` request (sending the track's headers) and hands over the host's URL, keeping the player URL when the `HEAD` fails. Those MP4 files are listed from best quality first.

If the requested server isn't on the episode, its audio track is `null`, or the track names no source, the call throws a not-found error. Server availability and each server's watch answer are cached for five minutes, so `fetchEpisodeServers` followed by `fetchEpisodeSources` (and switching audio on the same server) reuses them.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
