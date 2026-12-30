"use strict";

var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all) __defProp(target, name, {
    get: all[name],
    enumerable: true
  });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    var _loop = function (key) {
      if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
        get: () => from[key],
        enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
      });
    };
    for (var key of __getOwnPropNames(from)) {
      _loop(key);
    }
  }
  return to;
};
var __toCommonJS = mod => __copyProps(__defProp({}, "__esModule", {
  value: true
}), mod);

// src/providers/movies/vidplay/create-vidplay.ts
var create_vidplay_exports = {};
__export(create_vidplay_exports, {
  createVidplay: () => createVidplay
});
module.exports = __toCommonJS(create_vidplay_exports);

// src/providers/common/errors.ts
var NETWORK_CODES = /* @__PURE__ */new Set(["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "TIMEOUT"]);
var BLOCKED_STATUSES = /* @__PURE__ */new Set([401, 403, 429, 451, 503]);
var GATEWAY_STATUSES = /* @__PURE__ */new Set([502, 504, 520, 521, 522, 523, 524]);
function errorStatus(error) {
  var failure = error;
  var status = failure?.response?.status ?? failure?.status;
  return typeof status === "number" ? status : void 0;
}
function isProviderError(error) {
  var failure = error;
  return failure?.name === "ProviderError" && typeof failure.kind === "string";
}
function errorKind(error) {
  var depth = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 0;
  if (isProviderError(error)) return error.kind;
  var status = errorStatus(error);
  if (status !== void 0) {
    if (status === 404 || status === 410) return "not-found";
    if (BLOCKED_STATUSES.has(status)) return "blocked";
    if (GATEWAY_STATUSES.has(status)) return "network";
    return "parse";
  }
  var failure = error;
  if (typeof failure?.code === "string" && NETWORK_CODES.has(failure.code)) return "network";
  if (failure?.message === "Network request failed") return "network";
  if (failure?.cause !== void 0 && depth < 4) return errorKind(failure.cause, depth + 1);
  return "parse";
}
function providerError(message) {
  var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
  var {
    cause,
    provider
  } = options;
  return Object.assign(new Error(message), {
    name: "ProviderError",
    kind: options.kind ?? (cause === void 0 ? "parse" : errorKind(cause)),
    provider,
    status: errorStatus(cause),
    cause
  });
}

// src/providers/common/search.ts
function emptySearch() {
  var page = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : 1;
  return {
    currentPage: page,
    hasNextPage: false,
    results: []
  };
}

// src/providers/common/web-view.ts
async function resolveWithWebView(ctx, url) {
  var options = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : {};
  var match = options.match ?? "\\.m3u8";
  var {
    stream,
    cookies
  } = await ctx.NativeConsumet.getStreamWithWebView(url, options.headers ?? {}, match, options.clickSelector ?? "");
  if (!stream) {
    throw providerError("[WebView] The page produced no stream", {
      kind: "not-found"
    });
  }
  var headers = {};
  if (options.referer) headers.Referer = options.referer;
  if (cookies) headers.Cookie = cookies;
  return {
    sources: [{
      url: stream,
      isM3U8: options.isM3U8 ?? /\.m3u8(?:$|\?)/i.test(stream),
      quality: "auto"
    }],
    ...(Object.keys(headers).length ? {
      headers
    } : {})
  };
}

// src/providers/movies/vidplay/create-vidplay.ts
var MOVIE_ID = /^movie\/([A-Za-z0-9-]+)$/;
var TV_ID = /^tv\/([A-Za-z0-9-]+?)(?:\$s(\d{1,3})-e(\d{1,4}))?$/;
var SLUG_YEAR = /-(\d{4})-online$/;
function createVidplay(ctx, customBaseURL) {
  var {
    axios,
    load,
    enums,
    createCustomBaseUrl,
    USER_AGENT
  } = ctx;
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://vidplay.top", customBaseURL);
  var config = {
    name: "VidPlay",
    languages: "en",
    classPath: "MOVIES.VidPlay",
    logo: `${baseUrl}/fav-192.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Referer": `${baseUrl}/`
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var movieUrl = slug => `${baseUrl}/movie/${slug}`;
  var seriesUrl = slug => `${baseUrl}/watchseries/${slug}`;
  var episodeUrl = (slug, season, episode) => `${seriesUrl(slug)}/season/${season}/episode/${episode}`;
  var idFromHref = href => {
    var movie = /\/movie\/([A-Za-z0-9-]+)/.exec(href);
    if (movie) return `movie/${movie[1]}`;
    var series = /\/watchseries\/([A-Za-z0-9-]+?)(?:\/|$)/.exec(href);
    if (series && !/\/season\//.test(href)) return `tv/${series[1]}`;
    return "";
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.trim();
    if (!wanted || page > 1) return emptySearch(page);
    var {
      data
    } = await axios.get(`${baseUrl}/index.php?menu=search&query=${encodeURIComponent(wanted)}`, {
      headers: pageHeaders
    });
    var $ = load(String(data));
    var results = [];
    var seen = /* @__PURE__ */new Set();
    $("img.hoverZoomLink").each((_, img) => {
      var anchor = $(img).closest("a");
      var href = text(anchor.attr("href"));
      var id = idFromHref(href);
      if (!id || seen.has(id)) return;
      var title = text($(img).attr("alt")) || text(anchor.attr("title")).replace(/^\s*Watch\s+/i, "").replace(/\s*\(\d{4}\)\s*$/, "");
      if (!title) return;
      seen.add(id);
      var isMovie = id.startsWith("movie/");
      var year = isMovie ? SLUG_YEAR.exec(href)?.[1] : void 0;
      var poster = text($(img).attr("data-src")) || text($(img).attr("src"));
      results.push({
        id,
        title,
        url: isMovie ? movieUrl(id.slice("movie/".length)) : seriesUrl(id.slice("tv/".length)),
        image: /^https?:\/\//.test(poster) ? poster : void 0,
        type: isMovie ? TvTypeEnum.MOVIE : TvTypeEnum.TVSERIES,
        releaseDate: year
      });
    });
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      results
    };
  };
  var metadataOf = ($, fallback) => ({
    title: text($('meta[property="og:title"]').attr("content")).replace(/^\s*Watch\s+/i, "").replace(/\s+Free Online.*$/i, "").replace(/\s+\(\d{4}\).*$/, "").replace(/\s+Online Streaming.*$/i, "") || fallback,
    image: $('meta[property="og:image"]').attr("content") || void 0,
    description: text($(".ploting").text()) || text($('meta[property="og:description"]').attr("content")) || void 0
  });
  var fetchMediaInfo = async mediaId => {
    var id = text(mediaId);
    var movie = MOVIE_ID.exec(id);
    if (movie) {
      var slug2 = movie[1];
      var url2 = movieUrl(slug2);
      var $2 = load(String((await axios.get(url2, {
        headers: pageHeaders
      })).data));
      var meta2 = metadataOf($2, slug2.replace(SLUG_YEAR, "").replace(/^\d+-watch-/, "").replace(/-/g, " "));
      return {
        id,
        title: meta2.title,
        url: url2,
        image: meta2.image,
        description: meta2.description,
        type: TvTypeEnum.MOVIE,
        releaseDate: SLUG_YEAR.exec(slug2)?.[1],
        episodes: [{
          id,
          title: meta2.title,
          url: url2,
          number: 1
        }]
      };
    }
    var tv = TV_ID.exec(id);
    if (!tv) {
      throw providerError(`[VidPlay] Not a media id: ${mediaId} (expected movie/<slug> or tv/<slug>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var slug = tv[1];
    var url = seriesUrl(slug);
    var $ = load(String((await axios.get(url, {
      headers: pageHeaders
    })).data));
    var meta = metadataOf($, slug.replace(/-online-free$/, "").replace(/-/g, " "));
    var episodes = [];
    var seen = /* @__PURE__ */new Set();
    $("a.dynamic-ep-link[href]").each((_, el) => {
      var season = Number($(el).attr("data-season"));
      var number = Number($(el).attr("data-episode"));
      if (!season || !number) return;
      var episodeId = `tv/${slug}$s${String(season).padStart(2, "0")}-e${String(number).padStart(2, "0")}`;
      if (seen.has(episodeId)) return;
      seen.add(episodeId);
      episodes.push({
        id: episodeId,
        season,
        number,
        title: text($(el).find(".tv_episode_name").text()).replace(/^\d{4}-\d{2}-\d{2}\s*-\s*/, "") || `Episode ${number}`,
        url: episodeUrl(slug, season, number)
      });
    });
    return {
      id,
      title: meta.title,
      url,
      image: meta.image,
      description: meta.description,
      type: TvTypeEnum.TVSERIES,
      episodes
    };
  };
  var watchUrlOf = episodeId => {
    var id = text(episodeId);
    var movie = MOVIE_ID.exec(id);
    if (movie) return movieUrl(movie[1]);
    var tv = TV_ID.exec(id);
    if (tv && tv[2] && tv[3]) return episodeUrl(tv[1], Number(tv[2]), Number(tv[3]));
    throw providerError(`[VidPlay] Not an episode id: ${episodeId}`, {
      kind: "not-found",
      provider: config.name
    });
  };
  var fetchEpisodeServers = async episodeId => [{
    name: "vidplay-vplay",
    url: watchUrlOf(episodeId),
    label: "VidPlay"
  }];
  var fetchEpisodeSources = async episodeId => resolveWithWebView(ctx, watchUrlOf(episodeId), {
    match: "\\.m3u8",
    clickSelector: ".ajaxlink_vplay",
    referer: `${baseUrl}/`
  });
  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeServers,
    fetchEpisodeSources
  };
}