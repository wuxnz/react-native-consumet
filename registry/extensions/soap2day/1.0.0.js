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

// src/providers/movies/soap2day/create-soap2day.ts
var create_soap2day_exports = {};
__export(create_soap2day_exports, {
  createSoap2day: () => createSoap2day
});
module.exports = __toCommonJS(create_soap2day_exports);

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

// src/providers/movies/soap2day/create-soap2day.ts
var MEDIA_ID = /^movie\/([a-z0-9-]+)$/i;
function createSoap2day(ctx, customBaseURL) {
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
  var baseUrl = createCustomBaseUrl("https://soap2dayhd.net", customBaseURL);
  var config = {
    name: "Soap2day",
    languages: "en",
    classPath: "MOVIES.Soap2day",
    logo: `${baseUrl}/icon/favicon-32x32.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE]);
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Referer": `${baseUrl}/`
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var filmUrl = slug => `${baseUrl}/film/${slug}/`;
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.trim();
    if (!wanted || page > 1) return emptySearch(page);
    var {
      data
    } = await axios.get(`${baseUrl}/searching?q=${encodeURIComponent(wanted)}&limit=48&offset=0`, {
      headers: {
        ...pageHeaders,
        "Accept": "application/json",
        "X-Requested-With": "XMLHttpRequest"
      }
    });
    var list = Array.isArray(data?.data) ? data.data : [];
    var results = [];
    var seen = /* @__PURE__ */new Set();
    for (var item of list) {
      if (item.d !== "m") continue;
      var slug = text(item.s);
      var title = text(item.t);
      if (!slug || !title) continue;
      var id = `movie/${slug}`;
      if (seen.has(id)) continue;
      seen.add(id);
      results.push({
        id,
        title,
        url: filmUrl(slug),
        type: TvTypeEnum.MOVIE,
        releaseDate: typeof item.y === "number" ? String(item.y) : void 0
      });
    }
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      results
    };
  };
  var parseId = mediaId => {
    var match = MEDIA_ID.exec(text(mediaId));
    if (!match) {
      throw providerError(`[Soap2day] Not a media id: ${mediaId} (expected movie/<slug>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return match[1];
  };
  var metadataOf = ($, slug) => ({
    title: text($('meta[property="og:title"]').attr("content")).replace(/^\s*Watch\s+/i, "").replace(/\s+(?:in \d+p\s+)?on Soap2day.*$/i, "") || slug.replace(/-\d+$/, "").replace(/-/g, " "),
    image: $('meta[property="og:image"]').attr("content") || void 0,
    description: text($('meta[property="og:description"]').attr("content")) || void 0
  });
  var fetchMediaInfo = async mediaId => {
    var slug = parseId(mediaId);
    var url = filmUrl(slug);
    var $ = load(String((await axios.get(url, {
      headers: pageHeaders
    })).data));
    var meta = metadataOf($, slug);
    return {
      id: mediaId,
      title: meta.title,
      url,
      image: meta.image,
      description: meta.description,
      type: TvTypeEnum.MOVIE,
      episodes: [{
        id: mediaId,
        title: meta.title,
        url,
        number: 1
      }]
    };
  };
  var fetchEpisodeServers = async episodeId => [{
    name: "soap2day-ployan",
    url: filmUrl(parseId(episodeId)),
    label: "Soap2day"
  }];
  var fetchEpisodeSources = async episodeId => resolveWithWebView(ctx, filmUrl(parseId(episodeId)), {
    match: "\\.m3u8",
    clickSelector: "#play-btn",
    referer: "https://ployan.live/"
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