<h1>OpenDir</h1>

```ts
const opendir = new MOVIES.OpenDir();
```

The constructor takes an optional provider context and base URL, `new MOVIES.OpenDir(ctx?, customBaseURL?)`. See the [movies guide](../../guides/movies.md).

OpenDir reads the **a.111477.xyz** open directory of direct movie and TV files:

```
/movies/<Title> (<Year>)/<file>.{mp4,mkv}
/tvs/<Show>/Season <N>/<…SxxExx…>.{mp4,mkv}
```

- **search** — the `/movies/` and `/tvs/` top-level indexes are fetched once (gzipped) and cached, then filtered by title. Movies carry the year from their folder name.
- **info** — a movie's folder is one playable entry; a show's season folders are read (one at a time — the host rate-limits bursts) and episodes taken from the `SxxExx` in each filename.
- **sources** — the listing host (`a.111477.xyz`) is open, but the files 307-redirect to a Cloudflare-fronted proxy (`p.111477.xyz/bulk?u=…`). So playback needs a `cf_clearance` cookie: the app's hidden WebView solves the "Just a moment" managed challenge (`NativeConsumet.makeGetRequestWithWebView`), and the cookie plus the matching `User-Agent` are returned for the player. mp4 is preferred (plays on iOS and Android; mkv is Android-only), then 1080p, avoiding huge remuxes.

Ids are the directory paths: `movie/<folder>` (`movie/(500) Days of Summer (2009)`), `tv/<show>` (`tv/Breaking Bad`) and `tv/<show>$sNN-eNN` for an episode.

Only the catalogue and file lists are verifiable outside a device; the stream (behind Cloudflare) resolves only in the app, on the device whose WebView solved the challenge.

<p align="end">(<a href="../../guides/movies.md">back to movies providers list</a>)</p>
