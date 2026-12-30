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

// src/providers/movies/flixhq/create-flixhq.ts
var create_flixhq_exports = {};
__export(create_flixhq_exports, {
  createFlixHQ: () => createFlixHQ
});
module.exports = __toCommonJS(create_flixhq_exports);

// src/providers/common/concurrency.ts
function mapLimit(items, limit, fn) {
  var results = new Array(items.length);
  var errors = [];
  var next = 0;
  var worker = async () => {
    while (next < items.length && errors.length === 0) {
      var index = next++;
      try {
        results[index] = await fn(items[index], index);
      } catch (error) {
        errors.push({
          index,
          error
        });
      }
    }
  };
  var workers = Math.min(Math.max(1, Math.floor(limit) || 1), items.length);
  return Promise.all(Array.from({
    length: workers
  }, worker)).then(() => {
    if (errors.length) throw errors.reduce((first, e) => e.index < first.index ? e : first).error;
    return results;
  });
}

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

// src/providers/common/servers.ts
function serverName(extractor) {
  var label = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : "";
  var slug = label.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9_-]/g, "");
  return slug ? `${extractor}-${slug}` : extractor;
}
function serversNamed(servers, server) {
  if (!servers.length) throw providerError("No servers found for this episode", {
    kind: "not-found"
  });
  if (!server) return [...servers];
  var wanted = server.toLowerCase();
  var matches = servers.filter(candidate => candidate.name.toLowerCase().startsWith(wanted));
  if (!matches.length) {
    throw providerError(`Server '${server}' not found; available: ${servers.map(s => s.name).join(", ")}`, {
      kind: "not-found"
    });
  }
  return matches;
}
function pickServer(servers, server) {
  return serversNamed(servers, server)[0];
}

// src/providers/common/ttl-cache.ts
var PAGE_TTL_MS = 5 * 60 * 1e3;
function ttlCache(options) {
  var now = options.now || Date.now;
  var entries = /* @__PURE__ */new Map();
  var evict = () => {
    var time = now();
    entries.forEach((entry, key) => {
      if (entry.expires <= time) entries.delete(key);
    });
    while (entries.size > options.maxEntries) entries.delete(entries.keys().next().value);
  };
  return {
    get(key, load) {
      var cached = entries.get(key);
      if (cached && cached.expires > now()) {
        entries.delete(key);
        entries.set(key, cached);
        return cached.value;
      }
      var value;
      try {
        value = load();
      } catch (error) {
        value = Promise.reject(error);
      }
      var entry = {
        value,
        expires: Infinity
      };
      entries.set(key, entry);
      evict();
      entry.value.then(loaded => {
        if (entries.get(key) !== entry) return;
        if (options.keep && !options.keep(loaded)) entries.delete(key);else entry.expires = now() + options.ttlMs;
      }, () => {
        if (entries.get(key) === entry) entries.delete(key);
      });
      return entry.value;
    },
    delete(key) {
      entries.delete(key);
    }
  };
}

// src/providers/movies/flixhq/create-flixhq.ts
var MOVIE_ID = /^movie\/([a-z0-9-]+)$/i;
var SERIES_ID = /^series\/([a-z0-9-]+)$/i;
var EPISODE_ID = /^series\/([a-z0-9-]+)\$(s\d{1,3}-e\d{1,4})$/i;
var SS_EP = /s(\d{1,3})-e(\d{1,4})/i;
var RESOLVABLE_HOST = /kaembed|vidmoly/i;
var serverLists = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: list => list.length > 0
});
function createFlixHQ(ctx, customBaseURL) {
  var {
    axios,
    load,
    enums,
    createCustomBaseUrl,
    PolyURL,
    USER_AGENT
  } = ctx;
  var {
    TvType: TvTypeEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://flixhqz.net", customBaseURL);
  var config = {
    name: "FlixHQ",
    languages: "en",
    classPath: "MOVIES.FlixHQ",
    logo: `${baseUrl}/images/group_1/logo.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true
  };
  var supportedTypes = /* @__PURE__ */new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml",
    "Referer": `${baseUrl}/`
  };
  var ajaxHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "X-Requested-With": "XMLHttpRequest",
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "Referer": `${baseUrl}/`
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var getHtml = async url => String((await axios.get(url, {
    headers: pageHeaders
  })).data);
  var slugYear = slug => /-(\d{4})-watch-online$/.exec(slug)?.[1];
  var parseHref = href => {
    var match = /\/watch-(movie|series)\/([a-z0-9-]+)\/?(?:[?#]|$)/i.exec(href);
    if (!match) return void 0;
    return {
      type: match[1].toLowerCase(),
      slug: match[2]
    };
  };
  var cardOf = ($, el) => {
    var anchor = $(el);
    var parsed = parseHref(anchor.attr("href") || "");
    var title = text(anchor.find(".film-name").first().text()) || text(anchor.find(".film-poster-img").attr("title"));
    if (!parsed || !title) return void 0;
    var year = text(anchor.find(".film-infor span").first().text());
    return {
      id: `${parsed.type}/${parsed.slug}`,
      title,
      url: `${baseUrl}/watch-${parsed.type}/${parsed.slug}/`,
      image: anchor.find(".film-poster-img").attr("src") || anchor.find(".film-poster-img").attr("data-src") || void 0,
      type: parsed.type === "series" ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
      releaseDate: (/^\d{4}$/.test(year) ? year : void 0) ?? slugYear(parsed.slug)
    };
  };
  var livesearch = async q => {
    var {
      data
    } = await axios.get(`${baseUrl}/livesearch?q=${encodeURIComponent(q)}`, {
      headers: {
        ...pageHeaders,
        "X-Requested-With": "XMLHttpRequest"
      }
    });
    var $ = load(String(data));
    var results = [];
    var seen = /* @__PURE__ */new Set();
    $('a.nav-item[href*="/watch-"]').each((_, el) => {
      var card = cardOf($, el);
      if (!card || seen.has(card.id)) return;
      seen.add(card.id);
      results.push(card);
    });
    return results;
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.replace(/\s+/g, " ").trim();
    if (!wanted || page > 1) return emptySearch(page);
    var words = wanted.split(" ");
    var forms = [... /* @__PURE__ */new Set([wanted, words.slice(0, 3).join(" "), words.slice(0, 2).join(" "), words[0]])].filter(Boolean);
    var results = [];
    for (var form of forms) {
      results = await livesearch(form);
      if (results.length) break;
    }
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      results
    };
  };
  var metadataOf = $ => ({
    title: text($('meta[property="og:title"]').attr("content")).replace(/^\s*Watch\s+/i, "").replace(/\s*(?:Watch Online|FlixHQ|HD online|\(\d{4}\)).*$/i, "") || text($("h1, .heading-name").first().text()),
    image: $('meta[property="og:image"]').attr("content") || void 0,
    description: text($('meta[property="og:description"]').attr("content")) || text($(".description").first().text())
  });
  var episodesOf = ($, slug) => {
    var episodes = [];
    var seen = /* @__PURE__ */new Set();
    $("a.eps-item").each((_, el) => {
      var anchor = $(el);
      var href = anchor.attr("href") || "";
      var match = SS_EP.exec(href);
      if (!match) return;
      var season = Number(match[1]);
      var number = Number(match[2]);
      var marker = `s${match[1]}-e${match[2]}`.toLowerCase();
      if (seen.has(marker)) return;
      seen.add(marker);
      episodes.push({
        id: `series/${slug}$${marker}`,
        season,
        number,
        title: text(anchor.attr("title")).replace(/^Eps\s*\d+\s*:\s*/i, "") || `Episode ${number}`,
        url: `${baseUrl}${href.replace(/^https?:\/\/[^/]+/, "")}`
      });
    });
    return episodes.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0));
  };
  var fetchMediaInfo = async mediaId => {
    var movie = MOVIE_ID.exec(mediaId);
    var series = SERIES_ID.exec(mediaId);
    if (!movie && !series) {
      throw providerError(`[FlixHQ] Not a media id: ${mediaId} (expected movie/<slug> or series/<slug>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var type = movie ? "movie" : "series";
    var slug = (movie ?? series)[1];
    var url = `${baseUrl}/watch-${type}/${slug}/`;
    var $ = load(await getHtml(url));
    var meta = metadataOf($);
    var info = {
      id: mediaId,
      title: meta.title || slug.replace(/-/g, " "),
      url,
      image: meta.image,
      description: meta.description || void 0,
      type: type === "series" ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE,
      releaseDate: slugYear(slug)
    };
    if (type === "movie") {
      info.episodes = [{
        id: mediaId,
        title: info.title,
        url,
        number: 1
      }];
    } else {
      info.episodes = episodesOf($, slug);
    }
    return info;
  };
  var episodeUrl = episodeId => {
    var movie = MOVIE_ID.exec(episodeId);
    if (movie) return `${baseUrl}/watch-movie/${movie[1]}/`;
    var episode = EPISODE_ID.exec(episodeId);
    if (episode) return `${baseUrl}/episode/${episode[1]}/${episode[2].toLowerCase()}/`;
    throw providerError(`[FlixHQ] Not an episode id: ${episodeId}`, {
      kind: "not-found",
      provider: config.name
    });
  };
  var pageToken = $ => text($("[data-token]").first().attr("data-token"));
  var loadServers = async episodeId => {
    var url = episodeUrl(episodeId);
    var token = pageToken(load(await getHtml(url)));
    if (!token) {
      throw providerError(`[FlixHQ] The page for ${episodeId} carries no players token`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var key = MOVIE_ID.test(episodeId) ? "players" : "players_show";
    return serverLists.get(`${baseUrl} ${key} ${token}`, async () => {
      var {
        data
      } = await axios.post(`${baseUrl}/ajax/ajax.php`, `${key}=${encodeURIComponent(token)}`, {
        headers: ajaxHeaders
      });
      var list = Array.isArray(data) ? data : data ? [data] : [];
      return list.filter(server => RESOLVABLE_HOST.test(text(server.link)));
    });
  };
  var serversOf = list => list.flatMap(server => {
    var link = text(server.link);
    if (!link) return [];
    var label = text(server.name) || "FlixHQ";
    return [{
      name: serverName("flixhq", label),
      url: link,
      link,
      label
    }];
  });
  var fetchEpisodeServers = async episodeId => {
    var servers = serversOf(await loadServers(episodeId));
    if (!servers.length) {
      throw providerError(`[FlixHQ] The page for ${episodeId} listed no playable servers`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers.map(_ref => {
      var {
        name,
        url,
        label
      } = _ref;
      return {
        name,
        url,
        label
      };
    });
  };
  var M3U8 = /https?:\/\/[^\s"'\\]+?\.m3u8[^\s"'\\]*/;
  var extract = async link => {
    var origin = new PolyURL(link).origin;
    var {
      data
    } = await axios.get(link, {
      headers: {
        "User-Agent": USER_AGENT,
        "Referer": `${baseUrl}/`,
        "Origin": baseUrl
      }
    });
    var html = String(data);
    var stream = M3U8.exec(html)?.[0];
    if (!stream) {
      throw providerError(`[FlixHQ] The embed at ${origin} named no stream`, {
        provider: config.name
      });
    }
    var subtitles = [...html.matchAll(/file:\s*"([^"]+\.(?:vtt|srt))"\s*,\s*label:\s*"([^"]+)"/g)].map(m => ({
      url: m[1],
      lang: m[2]
    }));
    return {
      sources: [{
        url: stream,
        isM3U8: true,
        quality: "auto"
      }],
      subtitles: subtitles.length ? subtitles : void 0,
      headers: {
        Referer: `${origin}/`
      }
    };
  };
  var fetchEpisodeSources = async (episodeId, _mediaId, server) => {
    var servers = serversOf(await loadServers(episodeId));
    if (!servers.length) {
      throw providerError(`[FlixHQ] The page for ${episodeId} listed no playable servers`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var wanted = server?.toLowerCase();
    var named = wanted ? servers.filter(s => s.name.toLowerCase().startsWith(wanted)) : servers;
    var ordered = named.length ? named : servers;
    var results = await mapLimit(ordered, 1, async candidate => {
      try {
        var source2 = await extract(candidate.link);
        return source2.sources.length ? source2 : void 0;
      } catch {
        return void 0;
      }
    });
    var source = results.find(result => !!result);
    if (source) return source;
    return extract(pickServer(servers, server).link);
  };
  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeSources,
    fetchEpisodeServers
  };
}