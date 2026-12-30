import type { ISource, ProviderContext } from '../../models';
import { providerError } from './errors';

/**
 * How a browser-resolved embed is captured: the page is loaded in the app's hidden WebView, its own
 * JavaScript builds and fetches the stream (past any in-page encryption), and the first request
 * whose URL matches `match` is taken as the stream. Needs the app's native `getStreamWithWebView`
 * (Android; iOS pending), so it runs only in the app, not in Node or the Jest environment.
 */
export interface WebViewResolveOptions {
  /** A RegExp source matched case-insensitively against each request URL. Default: `\.m3u8`. */
  match?: string;
  /** A CSS selector clicked once the page has loaded, to start playback (e.g. a play button). */
  clickSelector?: string;
  /** The `Referer` the captured stream's CDN expects, returned so the player can send it. */
  referer?: string;
  /** Whether the captured URL is an HLS playlist. Default: inferred from a `.m3u8` in the URL. */
  isM3U8?: boolean;
  /** Headers for the initial page load; the WebView keeps its own User-Agent when none is given. */
  headers?: Record<string, string>;
}

/**
 * Loads `url` in the app's hidden WebView and returns the stream its player fetches, as an ISource.
 * The embed's JavaScript does the work, so sites whose streams resolve only in a browser (an
 * encrypted handshake, a player that fetches the playlist itself) play without reproducing any of it.
 *
 * @param ctx the provider context (its `NativeConsumet.getStreamWithWebView` does the capture)
 */
export async function resolveWithWebView(
  ctx: ProviderContext,
  url: string,
  options: WebViewResolveOptions = {}
): Promise<ISource> {
  const match = options.match ?? '\\.m3u8';
  const { stream, cookies } = await ctx.NativeConsumet.getStreamWithWebView(
    url,
    options.headers ?? {},
    match,
    options.clickSelector ?? ''
  );
  if (!stream) {
    throw providerError('[WebView] The page produced no stream', { kind: 'not-found' });
  }
  const headers: Record<string, string> = {};
  if (options.referer) headers.Referer = options.referer;
  if (cookies) headers.Cookie = cookies;
  return {
    sources: [{ url: stream, isM3U8: options.isM3U8 ?? /\.m3u8(?:$|\?)/i.test(stream), quality: 'auto' }],
    ...(Object.keys(headers).length ? { headers } : {}),
  };
}
