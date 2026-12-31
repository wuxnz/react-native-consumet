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

// src/providers/movies/opendir/create-opendir.ts
var create_opendir_exports = {};
__export(create_opendir_exports, {
  createOpenDir: () => createOpenDir
});
module.exports = __toCommonJS(create_opendir_exports);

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

// src/providers/movies/opendir/create-opendir.ts
var LISTING_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
var PROXY_ROOT = "https://p.111477.xyz/";
var proxyUrl = rawUrl => `${PROXY_ROOT}bulk?u=${rawUrl}`;
var VIDEO = /\.(mp4|mkv|avi|webm|mov)$/i;
var SE = /[Ss](\d{1,2})[._ ]?[Ee](\d{1,3})/;
var norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
var indexCache = {};
var INDEX_TTL = 6 * 60 * 60 * 1e3;
var MOVIE_ID = /^movie\/(.+)$/;
var TV_ID = /^tv\/(.+?)(?:\$s(\d{1,3})-e(\d{1,4}))?$/;
function createOpenDir(ctx, customBaseURL) {
  var {
    axios,
    enums,
    createCustomBaseUrl
  } = ctx;
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://a.111477.xyz", customBaseURL);
  var config = {
    name: "OpenDir",
    languages: "en",
    classPath: "MOVIES.OpenDir",
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var pageHeaders = {
    "User-Agent": LISTING_UA,
    "Accept-Encoding": "gzip"
  };
  var deviceUserAgent;
  var fileUserAgent = async () => {
    if (deviceUserAgent) return deviceUserAgent;
    try {
      var ua = await ctx.NativeConsumet.getDefaultUserAgent();
      deviceUserAgent = ua.length > 0 ? ua : LISTING_UA;
    } catch {
      deviceUserAgent = LISTING_UA;
    }
    return deviceUserAgent;
  };
  var listing = async path => {
    var {
      data
    } = await axios.get(`${baseUrl}${path}`, {
      headers: pageHeaders
    });
    var html = String(data);
    var entries = [...html.matchAll(/data-url="([^"]+)"/g)].map(m => {
      var raw = m[1];
      var decoded;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
      return {
        raw,
        path: decoded
      };
    });
    var dirs = [];
    var files = [];
    for (var entry of entries) (entry.path.endsWith("/") ? dirs : files).push(entry);
    return {
      dirs,
      files
    };
  };
  var loadIndex = async kind => {
    var cached = indexCache[kind];
    if (cached && Date.now() - cached.at < INDEX_TTL) return cached.entries;
    var {
      dirs
    } = await listing(`/${kind}/`);
    var prefix = `/${kind}/`;
    var entries = dirs.map(dir => {
      var folder = dir.path.slice(prefix.length).replace(/\/$/, "");
      var yearMatch = /\((\d{4})\)\s*$/.exec(folder);
      var display = folder.replace(/\s*\(\d{4}\)\s*$/, "").trim();
      return {
        folder,
        title: norm(display),
        display,
        year: yearMatch?.[1]
      };
    });
    indexCache[kind] = {
      at: Date.now(),
      entries
    };
    return entries;
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = norm(query);
    if (!wanted || page > 1) return emptySearch(page);
    var [movies, tv] = await Promise.all([loadIndex("movies"), loadIndex("tvs")]);
    var hit = e => e.title === wanted || e.title.includes(wanted) || wanted.includes(e.title);
    var results = [];
    for (var e of movies.filter(hit).slice(0, 30)) {
      results.push({
        id: `movie/${e.folder}`,
        title: e.display,
        url: `${baseUrl}/movies/${encodeURIComponent(e.folder)}/`,
        type: TvTypeEnum.MOVIE,
        releaseDate: e.year
      });
    }
    for (var _e of tv.filter(hit).slice(0, 30)) {
      results.push({
        id: `tv/${_e.folder}`,
        title: _e.display,
        url: `${baseUrl}/tvs/${encodeURIComponent(_e.folder)}/`,
        type: TvTypeEnum.TVSERIES,
        releaseDate: _e.year
      });
    }
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      results
    };
  };
  var fetchMediaInfo = async mediaId => {
    var movie = MOVIE_ID.exec(mediaId);
    if (movie && !mediaId.startsWith("tv/")) {
      var folder = movie[1];
      return {
        id: mediaId,
        title: folder.replace(/\s*\(\d{4}\)\s*$/, "").trim(),
        url: `${baseUrl}/movies/${encodeURIComponent(folder)}/`,
        type: TvTypeEnum.MOVIE,
        releaseDate: /\((\d{4})\)\s*$/.exec(folder)?.[1],
        episodes: [{
          id: mediaId,
          title: folder,
          url: `${baseUrl}/movies/${encodeURIComponent(folder)}/`,
          number: 1
        }]
      };
    }
    var tv = TV_ID.exec(mediaId);
    if (!tv) {
      throw providerError(`[OpenDir] Not a media id: ${mediaId}`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var show = tv[1];
    var showPath = `/tvs/${encodeURIComponent(show)}/`;
    var {
      dirs
    } = await listing(showPath);
    var seasonDirs = dirs.map(d => d.path.replace(/\/$/, "").split("/").pop() || "").filter(name => /season/i.test(name));
    var episodes = [];
    var seen = /* @__PURE__ */new Set();
    for (var seasonName of seasonDirs) {
      var {
        files
      } = await listing(`${showPath}${encodeURIComponent(seasonName)}/`);
      for (var file of files) {
        var name = file.path.split("/").pop() || "";
        if (!VIDEO.test(name)) continue;
        var se = SE.exec(name);
        if (!se) continue;
        var season = Number(se[1]);
        var number = Number(se[2]);
        var id = `tv/${show}$s${String(season).padStart(2, "0")}-e${String(number).padStart(2, "0")}`;
        if (seen.has(id)) continue;
        seen.add(id);
        episodes.push({
          id,
          season,
          number,
          title: `Episode ${number}`,
          url: `${baseUrl}${showPath}${encodeURIComponent(seasonName)}/`
        });
      }
    }
    episodes.sort((a, b) => a.season - b.season || a.number - b.number);
    return {
      id: mediaId,
      title: show,
      url: `${baseUrl}${showPath}`,
      type: TvTypeEnum.TVSERIES,
      episodes
    };
  };
  var fetchEpisodeServers = async () => [{
    name: "opendir-direct",
    url: baseUrl,
    label: "OpenDir"
  }];
  var qualityOf = name => /2160p|\b4k\b|uhd/i.test(name) ? "2160p" : /1080p/i.test(name) ? "1080p" : /720p/i.test(name) ? "720p" : /480p/i.test(name) ? "480p" : "auto";
  var rank = name => {
    var score = 0;
    if (/\.mp4$/i.test(name)) score += 100;
    if (/1080p/i.test(name)) score += 40;else if (/720p/i.test(name)) score += 30;else if (/2160p/i.test(name)) score += 10;
    if (/x265|hevc|h265/i.test(name)) score += 5;
    if (/remux/i.test(name)) score -= 20;
    return score;
  };
  var fetchEpisodeSources = async episodeId => {
    var files = [];
    var movie = MOVIE_ID.exec(episodeId);
    if (movie && !episodeId.startsWith("tv/")) {
      files = (await listing(`/movies/${encodeURIComponent(movie[1])}/`)).files;
    } else {
      var tv = TV_ID.exec(episodeId);
      if (!tv || !tv[2] || !tv[3]) {
        throw providerError(`[OpenDir] Not an episode id: ${episodeId}`, {
          kind: "not-found",
          provider: config.name
        });
      }
      var show = tv[1];
      var season = Number(tv[2]);
      var episode = Number(tv[3]);
      var {
        dirs
      } = await listing(`/tvs/${encodeURIComponent(show)}/`);
      var seasonName = dirs.map(d => d.path.replace(/\/$/, "").split("/").pop() || "").find(name => /season/i.test(name) && Number(/(\d{1,2})/.exec(name)?.[1] ?? -1) === season);
      if (!seasonName) {
        throw providerError(`[OpenDir] No season ${season} for ${show}`, {
          kind: "not-found",
          provider: config.name
        });
      }
      var all = (await listing(`/tvs/${encodeURIComponent(show)}/${encodeURIComponent(seasonName)}/`)).files;
      files = all.filter(f => {
        var se = SE.exec(f.path.split("/").pop() || "");
        return se && Number(se[1]) === season && Number(se[2]) === episode;
      });
    }
    var videos = files.filter(f => VIDEO.test(f.path)).sort((a, b) => rank(b.path.split("/").pop()) - rank(a.path.split("/").pop()));
    if (!videos.length) {
      throw providerError(`[OpenDir] No video file for ${episodeId}`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var ua = await fileUserAgent();
    var cookies = "";
    try {
      var res = await ctx.NativeConsumet.makeGetRequestWithWebView(PROXY_ROOT, {
        "User-Agent": ua
      });
      cookies = res?.cookies ?? "";
    } catch {}
    var sources = videos.slice(0, 6).map(file => ({
      // The raw data-url (percent-encoded path) appended to the host, exactly as the site's downloadViaProxy builds it
      url: proxyUrl(`${baseUrl}${file.raw}`),
      quality: qualityOf(file.path.split("/").pop()),
      isM3U8: false
    }));
    var headers = {
      "User-Agent": ua,
      "Referer": `${baseUrl}/`
    };
    if (cookies) headers.Cookie = cookies;
    return {
      sources,
      headers
    };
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