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

// src/providers/movies/lookmovie/create-lookmovie.ts
var create_lookmovie_exports = {};
__export(create_lookmovie_exports, {
  createLookMovie: () => createLookMovie
});
module.exports = __toCommonJS(create_lookmovie_exports);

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

// src/providers/movies/lookmovie/create-lookmovie.ts
var PAGE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
var MOVIE_PREFIX = "movie/";
var TV_PREFIX = "tv/";
var https = url => url ? url.startsWith("//") ? `https:${url}` : url : void 0;
var widest = img => {
  if (!img) return void 0;
  var keys = Object.keys(img).filter(k => /^w\d+$/.test(k)).sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
  return https(img[keys[0] ?? ""]);
};
var qualityRank = q => Number(/(\d{3,4})/.exec(q)?.[1] ?? 0);
function createLookMovie(ctx, customBaseURL) {
  var {
    axios,
    enums,
    createCustomBaseUrl
  } = ctx;
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://lmscript.xyz", customBaseURL);
  var config = {
    name: "LookMovie",
    languages: "en",
    classPath: "MOVIES.LookMovie",
    logo: "https://www.lookmovie2.to/favicon.ico",
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var apiHeaders = {
    "User-Agent": PAGE_UA,
    "Referer": "https://www.lookmovie2.to/",
    "Accept": "application/json"
  };
  var get = async path => {
    try {
      var {
        data
      } = await axios.get(`${baseUrl}${path}`, {
        headers: apiHeaders
      });
      return data;
    } catch (cause) {
      throw providerError(`[LookMovie] request failed: ${path}`, {
        provider: config.name,
        cause
      });
    }
  };
  var toResult = (item, type) => ({
    id: `${type === TvTypeEnum.MOVIE ? MOVIE_PREFIX : TV_PREFIX}${item.slug}`,
    title: item.title,
    url: `https://www.lookmovie2.to/${type === TvTypeEnum.MOVIE ? "movies" : "shows"}/view/${item.slug}`,
    image: widest(item.poster) ?? widest(item.backdrop),
    releaseDate: item.year ? String(item.year) : void 0,
    type
  });
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var q = query.trim();
    if (!q) return emptySearch(page);
    var q4 = encodeURIComponent(q);
    var [movies, shows] = await Promise.all([get(`/v2/movies/search?q=${q4}&page=${page}`), get(`/v2/shows/search?q=${q4}&page=${page}`)]);
    var results = [...(movies.items ?? []).map(m => toResult(m, TvTypeEnum.MOVIE)), ...(shows.items ?? []).map(s => toResult(s, TvTypeEnum.TVSERIES))];
    if (!results.length) return emptySearch(page);
    var hasNextPage = (movies._meta?.currentPage ?? page) < (movies._meta?.pageCount ?? page) || (shows._meta?.currentPage ?? page) < (shows._meta?.pageCount ?? page);
    return {
      currentPage: page,
      hasNextPage,
      results
    };
  };
  var fetchMediaInfo = async mediaId => {
    if (mediaId.startsWith(MOVIE_PREFIX)) {
      var slug2 = mediaId.slice(MOVIE_PREFIX.length);
      var movie = await get(`/v2/movies/view?slug=${encodeURIComponent(slug2)}`);
      return {
        id: mediaId,
        title: movie.title,
        url: `https://www.lookmovie2.to/movies/view/${slug2}`,
        image: widest(movie.poster) ?? widest(movie.backdrop),
        description: movie.description,
        releaseDate: movie.year ? String(movie.year) : void 0,
        type: TvTypeEnum.MOVIE,
        episodes: [{
          id: mediaId,
          title: movie.title,
          number: 1,
          url: `https://www.lookmovie2.to/movies/view/${slug2}`
        }]
      };
    }
    if (!mediaId.startsWith(TV_PREFIX)) {
      throw providerError(`[LookMovie] Not a media id: ${mediaId}`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var slug = mediaId.slice(TV_PREFIX.length);
    var show = await get(`/v2/shows/view?slug=${encodeURIComponent(slug)}&expand=episodes`);
    var episodes = (show.episodes ?? []).map(e => ({
      id: `${TV_PREFIX}${slug}$${e.id}`,
      season: e.season,
      number: e.episode,
      title: e.title || `Episode ${e.episode}`,
      url: `https://www.lookmovie2.to/shows/view/${slug}`
    })).sort((a, b) => a.season - b.season || a.number - b.number);
    return {
      id: mediaId,
      title: show.title,
      url: `https://www.lookmovie2.to/shows/view/${slug}`,
      image: widest(show.poster) ?? widest(show.backdrop),
      description: show.description,
      releaseDate: show.year ? String(show.year) : void 0,
      type: TvTypeEnum.TVSERIES,
      episodes
    };
  };
  var fetchEpisodeServers = async () => [{
    name: "lookmovie-direct",
    url: baseUrl,
    label: "LookMovie"
  }];
  var toSource = view => {
    var streams = view.streams ?? {};
    var sources = Object.entries(streams).filter(_ref => {
      var [, url] = _ref;
      return !!url;
    }).sort((_ref2, _ref3) => {
      var [a] = _ref2;
      var [b] = _ref3;
      return qualityRank(b) - qualityRank(a);
    }).map(_ref4 => {
      var [quality, url] = _ref4;
      return {
        url,
        quality,
        isM3U8: true
      };
    });
    if (!sources.length) {
      throw providerError("[LookMovie] no stream in the response", {
        kind: "not-found",
        provider: config.name
      });
    }
    var subtitles = (view.subtitles ?? []).map(s => ({
      url: https(s.url) ?? "",
      lang: s.language || s.iso_code || "Unknown"
    })).filter(s => !!s.url);
    return {
      sources,
      subtitles: subtitles.length ? subtitles : void 0,
      // The HLS hosts (srvNNN.aeroyce.cfd) answer bare requests with open CORS; a UA is enough.
      headers: {
        "User-Agent": PAGE_UA
      }
    };
  };
  var fetchEpisodeSources = async episodeId => {
    if (episodeId.startsWith(MOVIE_PREFIX)) {
      var slug = episodeId.slice(MOVIE_PREFIX.length);
      var movie = await get(`/v2/movies/view?slug=${encodeURIComponent(slug)}&expand=streams,subtitles`);
      return toSource(movie);
    }
    var marker = episodeId.indexOf("$");
    if (!episodeId.startsWith(TV_PREFIX) || marker === -1) {
      throw providerError(`[LookMovie] Not an episode id: ${episodeId}`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var numericId = episodeId.slice(marker + 1);
    var episode = await get(`/v2/episodes/view?id=${encodeURIComponent(numericId)}&expand=streams,subtitles`);
    return toSource(episode);
  };
  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeServers,
    fetchEpisodeSources
  };
}