<h1>AniZone</h1>

```ts
const anizone = new ANIME.AniZone();
```

The constructor takes an optional provider context and base URL, `new ANIME.AniZone(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

AniZone is a Laravel site at `anizone.to` with a Livewire catalogue and Alpine pages. It needs no sign-in and no captcha, serves soft subtitles, seek-bar previews and the intro and outro times of each episode, and streams from its own CDN (`seiryuu.vid-cdn.xyz`, `suzaku.xin-cdn.xyz`). The CDN answers any client: no `Referer`, no particular `User-Agent`.

<details>
<summary>What the provider reads</summary>

| Step    | Request                                | What it gives                                                                       |
| ------- | -------------------------------------- | ----------------------------------------------------------------------------------- |
| search  | `GET /anime?search=<query>`             | one page of 24 cards                                                                |
| info    | `GET /anime/<slug>`                     | the title's names, its poster and backdrop, its facts and its episode list           |
| servers | `GET /anime/<slug>/<episode>`           | the episode page's player payload, which names the HLS master                        |
| sources | the master, `subtitles/*`, `storyboard.vtt`, `chapters.vtt` | the stream, one subtitle per language, the seek-bar sprites and the skip times |

The pages are server-rendered, and each one writes the data behind it into the markup as `key: JSON.parse('<JavaScript string>')`. The provider reads those payloads rather than the DOM: the title heading is `<h1 x-text="displayAnimeTitle">`, which Alpine fills in the browser, so the served page has it empty.

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                         |
| --------- | -------- | ----------------------------------------------------------------------------------- |
| query     | `string` | query to search for. (_In this case, We're searching for `Attack on Titan`_)         |
| page      | `number` | optional, counts from 1. The site answers one page, so every page past the first is empty |

```ts
anizone.search('Attack on Titan').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalResults: 8,
  results: [
    {
      id: 'rwft8nfc',
      title: 'Shingeki no Kyojin',
      japaneseTitle: '進撃の巨人 attack on titan',
      url: 'https://anizone.to/anime/rwft8nfc',
      image: 'https://anizone.to/images/anime/a7f030ea-9676-43fe-a68d-660c4c710442.jpg',
      type: 'TV',
      status: 'Completed',
      releaseDate: '2013',
      totalEpisodes: 25,
      genres: [ 'Manga', 'Shounen', 'Violence', 'Fantasy', 'Action', 'Adventure' /* ... */ ]
    },
    {
      id: 'muqv2udt',
      title: 'Shingeki no Kyojin OAD',
      japaneseTitle: '進撃の巨人 OAD',
      url: 'https://anizone.to/anime/muqv2udt',
      image: 'https://anizone.to/images/anime/07256f29-7bdc-4000-a162-a183902c62b5.jpg',
      type: 'OVA',
      status: 'Completed',
      releaseDate: '2013',
      totalEpisodes: 8,
      genres: [ 'Manga', 'Shounen', 'Violence', 'Fantasy', 'Action', 'Dark Fantasy' /* ... */ ]
    }
    // ...
  ]
}
```

`/anime?search=` matches a substring of any of a title's names, so the answer also holds the OAD, the seasons and the compilation films. The site's "load more" is a Livewire call that needs the session cookie its own page sets, which a React Native `fetch` can't read back, so the provider asks for one page and reports `hasNextPage: false`.

A card's `title` is the site's **main title** (its romaji name), while `fetchAnimeInfo` returns the name the site displays on the title's own page. See [fetchAnimeInfo](#fetchanimeinfo).

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                                |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter. (_the title slug, found in the search results or the anime info object_) |

```ts
anizone.fetchAnimeInfo('rwft8nfc').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'rwft8nfc',
  title: 'Attack on Titan',
  japaneseTitle: '進撃の巨人 attack on titan',
  synonyms: [ "L`attaque des Titans", 'Atak Tytanów', 'Útok Titánů' /* ... */ ],
  url: 'https://anizone.to/anime/rwft8nfc',
  image: 'https://anizone.to/images/anime/a7f030ea-9676-43fe-a68d-660c4c710442.jpg',
  cover: 'https://anizone.to/images/anime/22b4632a-8e99-4023-9dc0-f0a27deadb56.jpg',
  type: 'TV',
  status: 'Completed',
  description: 'Several hundred years ago, humans were nearly exterminated by titans. Titans are typically several stories tall...',
  totalEpisodes: 25,
  startDate: { year: 2013, month: 4, day: 7 },
  duration: 25, // minutes
  sub: 25,
  dub: 0,
  hasSub: true,
  hasDub: false,
  episodes: [
    {
      id: 'rwft8nfc/1',
      number: 1,
      title: 'To You, 2000 Years in the Future: The Fall of Zhiganshina (1)',
      description: 'After 100 years, peace is broken by the appearance of a fifty meter tall Titan.',
      image: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/snapshot.webp',
      releaseDate: '2013-04-07',
      url: 'https://anizone.to/anime/rwft8nfc/1'
    },
    {
      id: 'rwft8nfc/2',
      number: 2,
      title: 'That Day: The Fall of Zhiganshina (2)',
      description: 'As Titans continue to rampage, the townspeople gather at the inner gate...',
      image: 'https://seiryuu.vid-cdn.xyz/40a268cd-6376-46f0-b546-5a432b6433bc/snapshot.webp',
      releaseDate: '2013-04-14',
      url: 'https://anizone.to/anime/rwft8nfc/2'
    },
    // ...
    {
      id: 'rwft8nfc/25',
      number: 25,
      url: 'https://anizone.to/anime/rwft8nfc/25'
    }
  ]
}
```

The episode id is `<title slug>/<episode slug>`, the site's own path, so it is reversible: `fetchEpisodeServers` and `fetchEpisodeSources` read both back out of it.

The site keeps a title's names under language ids (`1` English, `5` romaji, `8` Japanese and so on) and shows the first of them unless the visitor picked a language. A search card carries the site's separate main title, so the two can differ: the card for `rwft8nfc` reads "Shingeki no Kyojin" and its page "Attack on Titan". The provider reports what each surface shows, and puts the rest in `synonyms`.

`startDate` is the first episode's air date, which is the title's own premiere; the year is the fallback for a title whose episodes carry no date.

#### Episodes past the site's page

The detail page renders at most **24** episodes and then waits for its "load more", which needs the session cookie. Measured on One Piece (1184 planned), Naruto (220), Bleach (366) and Shippuden's 500, every title longer than 24 stops at 24. The page does print the title's planned total, and an episode's slug is its number (`1`, `2`, `3`…), so when a page fills and its slugs are exactly `1..24`, the provider names the rest from the total: One Piece gets 1184 entries, Shingeki no Kyojin 25 (the 24 it renders plus one).

That total is the **planned** count, not the published one, so the last few synthesised episodes can answer 404: One Piece is planned for 1184 and its last published episode is 1180. Detective Conan's numbering is sparse (`1, 2, 1136, 1138…`), so its slugs aren't a `1..n` run and the list is left exactly as the page renders it.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                              |
| --------- | ---------- | ---------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter. (_episode id can be found in the anime info object_) |
| subOrDub  | `SubOrDub` | accepted for the provider contract; the master lists the audio languages itself           |

```ts
anizone.fetchEpisodeServers('rwft8nfc/1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'anizone-hls',
    url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/master.m3u8',
    label: 'HLS'
  }
]
```

An episode has one server: the site's own HLS master, which no embed hides. There's nothing for an extractor to read, so the provider is registered with `isSourceDirect: true` and `haveMultiServers: false`.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                                     |
| --------- | ---------- | ----------------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter                                                              |
| server    | `string`   | optional, a server name from `fetchEpisodeServers` (or the start of one); the only server when omitted |
| subOrDub  | `SubOrDub` | accepted for the provider contract                                                               |

In this example, we're getting the sources for the first episode of Attack on Titan.

```ts
anizone.fetchEpisodeSources('rwft8nfc/1', 'anizone-hls').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/master.m3u8',
      isM3U8: true,
      quality: 'auto'
    }
  ],
  subtitles: [
    {
      lang: 'en',
      url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/subtitles/0_en.ass'
    },
    {
      lang: 'es-419',
      url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/subtitles/16_es-419.ass'
    },
    {
      lang: 'pt-BR',
      url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/subtitles/17_pt-BR.ass'
    },
    {
      lang: 'thumbnails',
      url: 'https://seiryuu.vid-cdn.xyz/e9153625-ba5a-4be3-a275-10eebc1575ab/storyboard.vtt'
    }
  ],
  intro: { start: 0.033, end: 123.021 },
  outro: { start: 1435.001, end: 1524.961 }
}
```

The master lists its audio as separate renditions (`#EXT-X-MEDIA:TYPE=AUDIO` with a `URI`: Japanese, and English where the site has a dub), so `sources` holds the master alone: a player given one of its video variants would play without sound. The player picks the quality and the audio language from the master itself.

Because the dub is an audio rendition of the same stream rather than a second server, `hasDub` is `false`: asking for `SubOrDub.DUB` returns the same master, whose default audio is Japanese. A viewer switches to the dub in the player's audio-track menu.

The site lists several subtitle tracks per language (a full one and a signs-and-songs one, sometimes several releases of each). The provider keeps one per language, preferring the track the site marks `default`, then a full track over a signs-and-songs one. The files are `.ass` (or `.srt`): Android's player reads both, **iOS's player reads only WebVTT**, so subtitles don't show on iOS.

The `thumbnails` entry is the seek-bar storyboard, a WebVTT file whose cues point at sprite images with `#xywh=`. It isn't a subtitle: apps that know the convention (uwumi does) read it as the seek-bar previews and drop it from the subtitle list.

`intro` and `outro` come from the episode's `chapters.vtt`, whose cues the site names: the opening is `Intro`, and the ending is `ED`, `Ending 01 - …` or `Credits`. An episode whose chapter list names neither gets neither.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
