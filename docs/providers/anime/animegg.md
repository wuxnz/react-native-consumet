<h1>Animegg</h1>

```ts
const animegg = new ANIME.Animegg();
```

The constructor takes an optional provider context and base URL, `new ANIME.Animegg(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

Animegg is a server-rendered site at `animegg.org` (Bootstrap and jQuery), with no sign-in and no captcha. Its pages need nothing but a `User-Agent`. It streams direct MP4 files from its own host (`vidcache.net`), one per quality, subbed and dubbed as separate mirrors.

<details>
<summary>What the provider reads</summary>

| Step    | Request                          | What it gives                                                          |
| ------- | -------------------------------- | ---------------------------------------------------------------------- |
| search  | `GET /search/?q=<query>`         | every match on one page                                                |
| info    | `GET /series/<slug>`             | the cover, the facts the page prints, the genres and the episode list   |
| servers | `GET /<episode slug>`            | one `/embed/<id>` mirror per audio                                     |
| sources | `GET /embed/<id>`, then each `/play/<id>/video.mp4` | the MP4 files, one per quality, resolved to the host that serves them |

The pages are plain HTML. A series page prints its facts as `<p class="infoami"><span>Episodes: 26</span>…`, and an embed page names its files in a script tag, `var videoSources = [{file: "/play/240624/video.mp4?for=…", label: "480p", bk: "…", isBk: false}]` (the keys are unquoted). The `bk` entry is an mp4upload mirror of the same file, which the provider ignores.

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                  |
| --------- | -------- | -------------------------------------------------------------------------------------------- |
| query     | `string` | query to search for. (_In this case, We're searching for `Attack on Titan`_)                  |
| page      | `number` | optional, counts from 1. The site answers every match on one page, so the rest are empty      |

```ts
animegg.search('Attack on Titan').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalResults: 15,
  results: [
    {
      id: 'attack-on-titan',
      title: 'Attack on Titan',
      url: 'https://www.animegg.org/series/attack-on-titan',
      image: 'https://vidcache.net:8161/static/5d585bb6ac6ea3e128eee2cf022ea9eb75afd7d5/jpeg',
      status: 'Completed',
      totalEpisodes: 26
    },
    {
      id: 'shingeki-no-kyojin-specials',
      title: 'Attack on Titan Special',
      url: 'https://www.animegg.org/series/shingeki-no-kyojin-specials',
      image: 'https://vidcache.net:8161/static/71d083639f54667f328b167d34302a1a76c32179/jpeg',
      status: 'Completed',
      totalEpisodes: 6
    }
    // ...
  ]
}
```

`/search/?q=` matches a substring of the title or of one of its alternate names, and answers all of them at once: `one piece` answers 78 cards, `naruto` 55, `solo` 10. The page takes no page number, so the provider asks for one page and reports `hasNextPage: false`.

A card prints its facts in a `<p>` holding `<div>`s, which a browser's parser lifts out of it; the provider reads them from the card's own text.

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                                |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter. (_the title slug, found in the search results or the anime info object_) |

```ts
animegg.fetchAnimeInfo('attack-on-titan').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'attack-on-titan',
  title: 'Attack on Titan',
  synonyms: [ 'Shingeki no Kyojin', '進撃の巨人' ],
  url: 'https://www.animegg.org/series/attack-on-titan',
  image: 'https://vidcache.net:8161/static/5d585bb6ac6ea3e128eee2cf022ea9eb75afd7d5/jpeg',
  status: 'Completed',
  description: 'Several hundred years ago, humans were nearly exterminated by giants. Giants are typically several stories tall...',
  totalEpisodes: 26,
  genres: [ 'Action', 'Drama', 'Fantasy', 'Super Power' ],
  hasSub: true,
  hasDub: true,
  sub: 26,
  dub: 25,
  episodes: [
    {
      id: 'shingeki-no-kyojin-episode-1',
      number: 1,
      title: 'To You, in 2,000 Years: The Fall of Shiganshina, Part 1',
      url: 'https://www.animegg.org/shingeki-no-kyojin-episode-1'
    },
    {
      id: 'shingeki-no-kyojin-episode-2',
      number: 2,
      title: 'That Day: The Fall of Shiganshina, Part 2',
      url: 'https://www.animegg.org/shingeki-no-kyojin-episode-2'
    },
    // ...
    {
      id: 'attack-on-titan-episode-26',
      number: 26,
      title: 'Beast Titan',
      url: 'https://www.animegg.org/attack-on-titan-episode-26'
    }
  ]
}
```

An episode id is the site's own episode page slug, so it is reversible: `fetchEpisodeServers` and `fetchEpisodeSources` open `https://www.animegg.org/<id>`.

The site files an episode under the name it was added with, which can differ from the series slug: Attack on Titan's episodes 1–25 are `shingeki-no-kyojin-episode-<n>` while episode 26 is `attack-on-titan-episode-26`. Its specials can repeat a number with a suffix (`shingeki-no-kyojin-episode-18-1`), which the provider reads as episode 18.

The page renders every episode it has, newest first; the provider sorts them by number. One Piece lists 1168 episodes, so nothing is synthesised from the printed total: the rendered list is the truth (the page prints 1169 and its episode 1176 is genuinely missing).

A film is a series page too: it prints `Episodes: 0`, renders no list and has no player, so `episodes` is empty and `totalEpisodes` is `undefined`.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                              |
| --------- | ---------- | ---------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter. (_episode id can be found in the anime info object_) |
| subOrDub  | `SubOrDub` | accepted for the provider contract; the page lists the audio it has as servers            |

```ts
animegg.fetchEpisodeServers('one-piece-episode-1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'animegg-subbed',
    url: 'https://www.animegg.org/embed/27657',
    label: 'Subbed',
    isDub: false
  },
  {
    name: 'animegg-dubbed',
    url: 'https://www.animegg.org/embed/27658',
    label: 'Dubbed',
    isDub: true
  }
]
```

An episode page lists a tab per audio it has, each an `/embed/<id>` iframe: subbed always, dubbed when the site has one, and raw for the shows it offers one for. Each tab is a server of its own, so the provider is registered with `isDubAvailableSeparately: true`, `isSourceDirect: true` and `haveMultiServers: true`.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                                     |
| --------- | ---------- | ----------------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter                                                              |
| server    | `string`   | optional, a server name from `fetchEpisodeServers` (or the start of one); the subbed one when omitted |
| subOrDub  | `SubOrDub` | picks the dubbed mirror when the episode has one and no server was named                          |

In this example, we're getting the sources for the first episode of One Piece.

```ts
animegg.fetchEpisodeSources('one-piece-episode-1', 'animegg-subbed').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      url: 'https://s249.vidcache.net:8166/play/a2026123034OAtUgbhlq/video.mp4?&cid=2234136',
      quality: '1080p'
    },
    {
      url: 'https://s188.vidcache.net:8166/play/a20261230gDmt1QgFlxf/video.mp4?&cid=2234159',
      quality: '720p'
    },
    {
      url: 'https://s127.vidcache.net:8166/play/a20261230uo2QdvD6zje/video.mp4?&cid=2234127',
      quality: '480p'
    },
    {
      url: 'https://s121.vidcache.net:8166/play/a2026123084y41z2P3sL/video.mp4?&cid=741981',
      quality: '360p'
    }
  ],
  headers: { Referer: 'https://www.animegg.org/' }
}
```

An embed page names three or four MP4 files, one per quality (360p to 1080p), and the provider lists them best first. Each is an `/play/<id>/video.mp4` that answers a `302` to `vidcache.net`, whose URL serves the file only to a client that sends a `Referer` naming the site and refuses one without it. So the provider resolves each redirect with a `HEAD` request and hands over the host's own URL, and reports the `Referer` too: a player that ends up on the `/play` URL (because a `HEAD` failed) still plays.

The site has no subtitles and no intro or outro times, so neither is reported.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
