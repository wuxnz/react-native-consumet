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

// src/providers/anime/animegg/create-animegg.ts
var create_animegg_exports = {};
__export(create_animegg_exports, {
  createAnimegg: () => createAnimegg
});
module.exports = __toCommonJS(create_animegg_exports);

// src/extractors/file-hosts.ts
function finalUrl(response, fallback) {
  return response.request?.responseURL || response.request?.res?.responseUrl || fallback;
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

// src/providers/common/media-status.ts
var import_models = require("react-native-consumet/models");
var STATUS_WORDS = [[import_models.MediaStatus.NOT_YET_AIRED, /not[\s_-]*yet|coming[\s_-]*soon|upcoming/], [import_models.MediaStatus.COMPLETED, /finish|complete/], [import_models.MediaStatus.HIATUS, /hiatus/], [import_models.MediaStatus.CANCELLED, /cancel|discontinu|dropped|axed/], [import_models.MediaStatus.ONGOING, /airing|releasing|ongoing|on[\s_-]*going|publishing/]];
function toMediaStatus(text) {
  var normalized = text?.trim().toLowerCase();
  if (!normalized) return void 0;
  return STATUS_WORDS.find(_ref => {
    var [, words] = _ref;
    return words.test(normalized);
  })?.[0] ?? import_models.MediaStatus.UNKNOWN;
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

// src/providers/anime/animegg/create-animegg.ts
var TITLE_ID = /^[a-z0-9][a-z0-9-]{0,150}$/;
var EPISODE_ID = /^[a-z0-9][a-z0-9-]{0,150}?-episode-\d{1,4}(?:[.-]\d{1,2})?$/;
var AUDIO_LABELS = {
  subbed: "Subbed",
  dubbed: "Dubbed",
  raw: "Raw"
};
var pages = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: html => html.length > 0
});
function createAnimegg(ctx, customBaseURL) {
  var {
    axios,
    load,
    enums,
    createCustomBaseUrl,
    USER_AGENT
  } = ctx;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://www.animegg.org", customBaseURL);
  var config = {
    name: "Animegg",
    languages: "en",
    classPath: "ANIME.Animegg",
    logo: `${baseUrl}/images/animegg-favicon.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // An episode lists its subbed and dubbed mirrors as separate servers.
    isDubAvailableSeparately: true
  };
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml"
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var seriesSlug = href => /^\/series\/([a-z0-9][a-z0-9-]{0,150})$/.exec(text(href))?.[1];
  var episodeSlug = href => /^\/([a-z0-9][a-z0-9-]{0,150}?-episode-\d{1,4}(?:[.-]\d{1,2})?)(?:#|$)/.exec(text(href))?.[1];
  var episodeNumber = (slug, index) => {
    var digits = /-episode-(\d{1,4})(?:[.-]\d{1,2})?$/.exec(slug);
    var number = digits ? Number(digits[1]) : NaN;
    return Number.isFinite(number) && number > 0 ? number : index + 1;
  };
  var factsOf = plain => {
    var episodes = /Episodes:\s*(\d{1,5})/i.exec(plain);
    var status = /Status\s*:\s*(Ongoing|Completed|Hiatus|Cancelled|Not yet aired)/i.exec(plain);
    return {
      totalEpisodes: episodes ? Number(episodes[1]) : void 0,
      status: status ? toMediaStatus(status[1]) : void 0
    };
  };
  var synonymsOf = $ => {
    var line = $("div.first p.infoami span").map((_, element) => text($(element).text())).get().find(entry => /^Alt(?:ernate)? Titles\s*:/i.test(entry));
    if (!line) return [];
    return line.replace(/^Alt(?:ernate)? Titles\s*:/i, "").split(",").map(name => name.trim()).filter(name => !!name);
  };
  var cardsOf = $ => {
    var results = [];
    var seen = /* @__PURE__ */new Set();
    $("a.mse").each((_, element) => {
      var card = $(element);
      var slug = seriesSlug(card.attr("href"));
      if (!slug || seen.has(slug)) return;
      var title = text(card.find("h2").first().text());
      if (!title) return;
      seen.add(slug);
      var facts = factsOf(text(card.text()));
      results.push({
        id: slug,
        title,
        url: `${baseUrl}/series/${slug}`,
        image: text(card.find("img").first().attr("src")) || void 0,
        status: facts.status,
        totalEpisodes: facts.totalEpisodes
      });
    });
    return results;
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.trim();
    if (page > 1 || !wanted) return emptySearch(page);
    var {
      data
    } = await axios.get(`${baseUrl}/search/`, {
      params: {
        q: wanted
      },
      headers: pageHeaders
    });
    var results = cardsOf(load(String(data)));
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      totalResults: results.length,
      results
    };
  };
  var parseTitleId = id => {
    var slug = text(String(id)).replace(/^https?:\/\/[^/]+\/series\//i, "").split(/[/?#]/)[0];
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[Animegg] Not a title id: ${id} (expected the series slug)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return slug;
  };
  var parseEpisodeId = episodeId => {
    var slug = text(String(episodeId)).replace(/^https?:\/\/[^/]+\//i, "").split(/[/?#]/)[0];
    if (!EPISODE_ID.test(slug)) {
      throw providerError(`[Animegg] Not an episode id: ${episodeId} (expected the episode page's slug)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return slug;
  };
  var fetchAnimeInfo = async id => {
    var slug = parseTitleId(id);
    var url = `${baseUrl}/series/${slug}`;
    var {
      data
    } = await axios.get(url, {
      headers: pageHeaders
    });
    var $ = load(String(data));
    var title = text($("div.first h1").first().text()) || text($("h1").first().text());
    if (!title) {
      throw providerError(`[Animegg] The site answered ${id} without a title`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var facts = factsOf(text($("div.first").first().text()));
    var genres = $("ul.tagscat li a").map((_, element) => text($(element).text())).get().filter(name => !!name);
    var episodes = [];
    var seen = /* @__PURE__ */new Set();
    var sub = 0;
    var dub = 0;
    $("ul.newmanga li").each((index, element) => {
      var item = $(element);
      var episode = episodeSlug(item.find("a.anm_det_pop").first().attr("href"));
      if (!episode || seen.has(episode)) return;
      seen.add(episode);
      if (item.find(".btn-subbed").length > 0) sub += 1;
      if (item.find(".btn-dubbed").length > 0) dub += 1;
      episodes.push({
        id: episode,
        number: episodeNumber(episode, index),
        title: text(item.find("i.anititle").first().text()) || void 0,
        url: `${baseUrl}/${episode}`
      });
    });
    episodes.sort((left, right) => left.number - right.number);
    var synonyms = synonymsOf($);
    return {
      id: slug,
      title,
      synonyms: synonyms.length ? synonyms : void 0,
      url,
      image: text($("div.media img.media-object").first().attr("src")) || void 0,
      status: facts.status,
      description: text($("p.ptext").first().text()) || void 0,
      totalEpisodes: facts.totalEpisodes ?? (episodes.length || void 0),
      genres,
      hasSub: sub > 0,
      hasDub: dub > 0,
      sub,
      dub,
      episodes
    };
  };
  var loadPage = (url, referer) => pages.get(url, async () => {
    var headers = referer ? {
      ...pageHeaders,
      Referer: referer
    } : pageHeaders;
    try {
      var {
        data
      } = await axios.get(url, {
        headers
      });
      return String(data);
    } catch {
      var {
        data: _data
      } = await axios.get(url, {
        headers
      });
      return String(_data);
    }
  });
  var episodePage = episodeId => loadPage(`${baseUrl}/${parseEpisodeId(episodeId)}`);
  var serversOf = async episodeId => {
    var $ = load(await episodePage(episodeId));
    var servers = [];
    var seen = /* @__PURE__ */new Set();
    $("#videos a[data-id]").each((_, element) => {
      var anchor = $(element);
      var embed = text(anchor.attr("data-id"));
      if (!embed || seen.has(embed)) return;
      seen.add(embed);
      var version = text(anchor.attr("data-version")).toLowerCase() || "subbed";
      servers.push({
        name: serverName("animegg", version),
        url: `${baseUrl}/embed/${embed}`,
        label: AUDIO_LABELS[version] ?? version,
        isDub: version === "dubbed"
      });
    });
    return servers;
  };
  var fetchEpisodeServers = async function (episodeId) {
    var _subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var servers = await serversOf(episodeId);
    if (!servers.length) {
      throw providerError(`[Animegg] The episode ${episodeId} listed no server`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers;
  };
  var embedPage = embedUrl => loadPage(embedUrl, `${baseUrl}/`);
  var filesOf = html => {
    var block = /var\s+videoSources\s*=\s*(\[[\s\S]*?\])\s*;/.exec(html);
    if (!block) return [];
    var files = [];
    for (var entry of block[1].matchAll(/\{[^{}]*\}/g)) {
      var file = /file\s*:\s*"([^"]*)"/.exec(entry[0])?.[1];
      var label = /label\s*:\s*"([^"]*)"/.exec(entry[0])?.[1];
      if (!file) continue;
      files.push({
        file,
        label: text(label)
      });
    }
    return files;
  };
  var resolveStream = async (playUrl, referer) => {
    try {
      var response = await axios.head(playUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          "Referer": referer
        }
      });
      var url = finalUrl(response, playUrl);
      return /^https?:\/\//i.test(url) ? url : playUrl;
    } catch {
      return playUrl;
    }
  };
  var qualityRank = quality => {
    var match = /\b(\d{3,4})p\b/i.exec(quality);
    return match ? Number(match[1]) : 0;
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var servers = await serversOf(episodeId);
    var preferred = server ?? (subOrDub === SubOrDubEnum.DUB ? servers.find(entry => entry.isDub)?.name : void 0);
    var picked = pickServer(servers, preferred);
    var files = filesOf(await embedPage(picked.url));
    if (!files.length) {
      throw providerError(`[Animegg] The player for ${episodeId} named no file`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var referer = `${baseUrl}/`;
    var sources = await Promise.all(files.map(async _ref2 => {
      var {
        file,
        label
      } = _ref2;
      var playUrl = /^https?:\/\//i.test(file) ? file : `${baseUrl}${file}`;
      return {
        url: await resolveStream(playUrl, referer),
        quality: label || "auto"
      };
    }));
    sources.sort((left, right) => qualityRank(right.quality) - qualityRank(left.quality));
    return {
      sources,
      headers: {
        Referer: referer
      }
    };
  };
  return {
    ...config,
    capabilities: {},
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources
  };
}