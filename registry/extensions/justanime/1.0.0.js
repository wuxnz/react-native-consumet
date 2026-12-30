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

// src/providers/anime/justanime/create-justanime.ts
var create_justanime_exports = {};
__export(create_justanime_exports, {
  createJustAnime: () => createJustAnime
});
module.exports = __toCommonJS(create_justanime_exports);
var import_models2 = require("react-native-consumet/models");

// src/extractors/file-hosts.ts
function finalUrl(response, fallback) {
  return response.request?.responseURL || response.request?.res?.responseUrl || fallback;
}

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

// src/providers/common/media-status.ts
var import_models = require("react-native-consumet/models");
var STATUS_WORDS = [[import_models.MediaStatus.NOT_YET_AIRED, /not[\s_-]*yet|coming[\s_-]*soon|upcoming/], [import_models.MediaStatus.COMPLETED, /finish|complete/], [import_models.MediaStatus.HIATUS, /hiatus/], [import_models.MediaStatus.CANCELLED, /cancel|discontinu|dropped|axed/], [import_models.MediaStatus.ONGOING, /airing|releasing|ongoing|on[\s_-]*going|publishing/]];
function toMediaStatus(text2) {
  var normalized = text2?.trim().toLowerCase();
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

// src/providers/anime/justanime/create-justanime.ts
var TITLE_ID = /^[1-9]\d{0,9}$/;
var EPISODE_ID = /^([1-9]\d{0,9})\/([1-9]\d{0,4})$/;
var AUDIO_ORDER = ["sub", "dub", "hindi"];
var AUDIO_LABELS = {
  sub: "Sub",
  dub: "Dub",
  hindi: "Hindi"
};
var FORMATS = {
  TV: import_models2.MediaFormat.TV,
  TV_SHORT: import_models2.MediaFormat.TV_SHORT,
  TV_SPECIAL: import_models2.MediaFormat.TV_SPECIAL,
  MOVIE: import_models2.MediaFormat.MOVIE,
  SPECIAL: import_models2.MediaFormat.SPECIAL,
  OVA: import_models2.MediaFormat.OVA,
  ONA: import_models2.MediaFormat.ONA,
  MUSIC: import_models2.MediaFormat.MUSIC
};
var NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};
var PLACEHOLDER_TITLE = /^episode\s+\d+$/i;
var PAGE_CONCURRENCY = 4;
var serverFlags = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: value => !!value.servers
});
var watchTracks = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: value => Object.keys(value).some(key => key !== "exp" && !!value[key])
});
var serverCatalog = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 8
});
var isRecord = value => typeof value === "object" && value !== null && !Array.isArray(value);
var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
var stripWhitespace = value => typeof value === "string" ? value.replace(/\s+/g, "") : "";
var plain = value => {
  if (typeof value !== "string") return "";
  var stripped = value.replace(/<br\s*\/?>/gi, " ").replace(/<\/?[a-z][^>]*>/gi, " ").replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, body) => {
    var lower = body.toLowerCase();
    if (lower.startsWith("#x")) {
      var code = parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 1114111 ? String.fromCodePoint(code) : entity;
    }
    if (lower.startsWith("#")) {
      var _code = parseInt(lower.slice(1), 10);
      return Number.isFinite(_code) && _code > 0 && _code <= 1114111 ? String.fromCodePoint(_code) : entity;
    }
    return NAMED_ENTITIES[lower] ?? entity;
  });
  return text(stripped);
};
var slugify = title => {
  var slug = title.toLowerCase().trim().replace(/\s+/g, "-").replace(/[^\w-]+/g, "").replace(/--+/g, "-").replace(/^-+|-+$/g, "");
  return slug || "unknown";
};
var toFormat = value => FORMATS[text(value).toUpperCase()];
var toFuzzyDate = value => {
  if (!isRecord(value)) return void 0;
  var date = {};
  for (var part of ["year", "month", "day"]) {
    var number = value[part];
    if (typeof number === "number" && Number.isFinite(number) && number > 0) date[part] = number;
  }
  return Object.keys(date).length ? date : void 0;
};
var toTrailer = value => {
  if (!isRecord(value)) return void 0;
  var id = typeof value.id === "string" ? value.id.trim() : "";
  if (!id) return void 0;
  var site = text(value.site) || "youtube";
  var thumbnail = stripWhitespace(value.thumbnail) || void 0;
  var url = site.toLowerCase() === "youtube" ? `https://www.youtube.com/watch?v=${id}` : void 0;
  return {
    id,
    site,
    ...(thumbnail ? {
      thumbnail
    } : {}),
    ...(url ? {
      url
    } : {})
  };
};
var toNextAiring = (value, nowSeconds) => {
  if (!isRecord(value)) return void 0;
  var {
    episode,
    airingAt
  } = value;
  if (typeof episode !== "number" || !Number.isFinite(episode) || episode <= 0) return void 0;
  if (typeof airingAt !== "number" || !Number.isFinite(airingAt) || airingAt <= 0) return void 0;
  return {
    episode,
    airingTime: airingAt,
    timeUntilAiring: Math.max(0, Math.floor(airingAt - nowSeconds))
  };
};
var toIntro = value => {
  if (!isRecord(value)) return void 0;
  var {
    start,
    end
  } = value;
  if (typeof start !== "number" || !Number.isFinite(start) || start < 0) return void 0;
  if (typeof end !== "number" || !Number.isFinite(end) || end <= start) return void 0;
  return {
    start,
    end
  };
};
var qualityRank = quality => {
  var match = /\b(\d{3,4})p\b/i.exec(quality);
  return match ? Number(match[1]) : 0;
};
var capitalize = value => {
  var word = text(value);
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
};
var audioOrder = flags => {
  var keys = Object.keys(flags);
  return [...AUDIO_ORDER.filter(audio => keys.includes(audio)), ...keys.filter(audio => !AUDIO_ORDER.includes(audio))];
};
var headersOf = value => {
  var headers = {};
  if (!isRecord(value)) return headers;
  for (var [name, header] of Object.entries(value)) {
    if (typeof header === "string" && header.trim()) headers[name] = header;
  }
  return headers;
};
var subtitlesOf = value => {
  var subtitles = [];
  var seen = /* @__PURE__ */new Set();
  if (!Array.isArray(value)) return subtitles;
  for (var entry of value) {
    if (!isRecord(entry)) continue;
    if (text(entry.kind).toLowerCase() === "thumbnails") continue;
    var url = text(entry.file);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    subtitles.push({
      lang: text(entry.label) || "und",
      url
    });
  }
  return subtitles;
};
function createJustAnime(ctx, customBaseURL) {
  var {
    axios,
    enums,
    createCustomBaseUrl,
    USER_AGENT
  } = ctx;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://justanime.to", customBaseURL).replace(/\/+$/, "");
  var siteOrigin = /^https?:\/\/[^/]+/i.exec(baseUrl)?.[0] ?? baseUrl;
  var apiBase = `${siteOrigin.replace(/^(https?:\/\/)(?:www\.)?/i, "$1core.")}/api`;
  var config = {
    name: "JustAnime",
    languages: "en",
    classPath: "ANIME.JustAnime",
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // Every physical server and audio combination is a server entry of its own.
    isDubAvailableSeparately: true
  };
  var apiHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "application/json",
    "Origin": siteOrigin,
    "Referer": `${baseUrl}/`
  };
  var notFound = message => providerError(`[JustAnime] ${message}`, {
    kind: "not-found",
    provider: config.name
  });
  var parseError = message => providerError(`[JustAnime] ${message}`, {
    kind: "parse",
    provider: config.name
  });
  var apiGet = async (path, failure, params) => {
    try {
      var {
        data
      } = await axios.get(`${apiBase}${path}`, {
        headers: apiHeaders,
        ...(params ? {
          params
        } : {})
      });
      return data;
    } catch (error) {
      throw providerError(`[JustAnime] ${failure}`, {
        provider: config.name,
        cause: error
      });
    }
  };
  var parseTitleId = id => {
    var value = text(String(id));
    if (!TITLE_ID.test(value)) {
      throw notFound(`Not a title id: ${id} (expected an AniList id)`);
    }
    return value;
  };
  var parseEpisodeId = episodeId => {
    var match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw notFound(`Not an episode id: ${episodeId} (expected <anime id>/<episode number>)`);
    }
    return {
      animeId: match[1],
      episode: Number(match[2])
    };
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = text(query);
    var currentPage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
    if (!wanted) return emptySearch(currentPage);
    var data = await apiGet("/search", `Couldn't search for "${wanted}"`, {
      query: wanted,
      page: currentPage
    });
    if (!isRecord(data) || !Array.isArray(data.results)) {
      throw parseError(`The search answer for "${wanted}" had no results`);
    }
    var results = [];
    var seen = /* @__PURE__ */new Set();
    for (var raw of data.results) {
      if (!isRecord(raw)) continue;
      var item = raw;
      var id = typeof item.id === "number" && Number.isFinite(item.id) && item.id > 0 ? String(item.id) : "";
      if (!id || seen.has(id)) continue;
      var title = text(item.title?.english) || text(item.title?.romaji) || text(item.title?.native);
      if (!title) continue;
      seen.add(id);
      var result = {
        id,
        title,
        url: `${baseUrl}/anime/${id}/${slugify(title)}`
      };
      var image = text(item.cover);
      if (image) result.image = image;
      var type = toFormat(item.type);
      if (type) result.type = type;
      if (typeof item.year === "number" && Number.isFinite(item.year) && item.year > 0) {
        result.releaseDate = String(item.year);
      }
      if (typeof item.episodes === "number" && Number.isFinite(item.episodes) && item.episodes > 0) {
        result.totalEpisodes = item.episodes;
      }
      results.push(result);
    }
    if (!results.length) return emptySearch(currentPage);
    var pageInfo = isRecord(data.pageInfo) ? data.pageInfo : void 0;
    var answer = {
      currentPage: typeof pageInfo?.currentPage === "number" && pageInfo.currentPage > 0 ? pageInfo.currentPage : currentPage,
      hasNextPage: pageInfo?.hasNextPage === true,
      results
    };
    if (typeof pageInfo?.lastPage === "number" && Number.isFinite(pageInfo.lastPage)) {
      answer.totalPages = pageInfo.lastPage;
    }
    if (typeof pageInfo?.total === "number" && Number.isFinite(pageInfo.total)) {
      answer.totalResults = pageInfo.total;
    }
    return answer;
  };
  var fetchEpisodePage = async (animeId, page) => {
    var data;
    try {
      data = await apiGet(`/anime/${animeId}/episodes`, `Couldn't load the episodes of ${animeId}`, {
        page
      });
    } catch (error) {
      if (errorStatus(error) === 404) return {
        episodes: []
      };
      throw error;
    }
    if (!isRecord(data)) {
      throw parseError(`The episode list of ${animeId} was not JSON`);
    }
    return data;
  };
  var loadServerFlags = (animeId, episode) => serverFlags.get(`${apiBase} ${animeId}/${episode}`, async () => {
    var data = await apiGet(`/watch/${animeId}/episode/${episode}/servers`, `Couldn't list the servers of ${animeId}/${episode}`);
    if (!isRecord(data) || !isRecord(data.servers)) {
      throw parseError(`The site answered ${animeId}/${episode} without its server list`);
    }
    return {
      servers: data.servers
    };
  });
  var fetchAnimeInfo = async id => {
    var animeId = parseTitleId(id);
    var [detail, firstPage] = await Promise.all([apiGet(`/anime/${animeId}`, `Couldn't load the title ${animeId}`), fetchEpisodePage(animeId, 1)]);
    if (!isRecord(detail) || !isRecord(detail.data)) {
      throw parseError(`The site answered ${animeId} without its details`);
    }
    var anime = detail.data;
    var title = text(anime.title?.english) || text(anime.title?.romaji) || text(anime.title?.native);
    if (!title) {
      throw parseError(`The site answered ${animeId} without a title`);
    }
    var slug = slugify(title);
    var url = `${baseUrl}/anime/${animeId}/${slug}`;
    var firstEpisodes = Array.isArray(firstPage.episodes) ? firstPage.episodes : [];
    var firstNumber = firstEpisodes.map(episode => isRecord(episode) ? episode.number : void 0).find(number => typeof number === "number" && Number.isFinite(number) && number > 0);
    var totalPages = typeof firstPage.totalPages === "number" && Number.isFinite(firstPage.totalPages) && firstPage.totalPages > 1 ? Math.floor(firstPage.totalPages) : 1;
    var restPages = Array.from({
      length: totalPages - 1
    }, (_, index) => index + 2);
    var flagsPromise = firstNumber === void 0 ? Promise.resolve(void 0) : loadServerFlags(animeId, firstNumber).catch(() => void 0);
    var [rest, flags] = await Promise.all([mapLimit(restPages, PAGE_CONCURRENCY, page => fetchEpisodePage(animeId, page)), flagsPromise]);
    var episodePages = [firstPage, ...rest];
    var episodes = [];
    var seenNumbers = /* @__PURE__ */new Set();
    for (var page of episodePages) {
      var listed = Array.isArray(page.episodes) ? page.episodes : [];
      for (var raw of listed) {
        if (!isRecord(raw)) continue;
        var item = raw;
        var number = item.number;
        if (typeof number !== "number" || !Number.isFinite(number) || number <= 0) continue;
        if (seenNumbers.has(number)) continue;
        seenNumbers.add(number);
        var entry = {
          id: `${animeId}/${number}`,
          number,
          url: `${baseUrl}/watch/${animeId}/${slug}/episode/${number}`
        };
        var episodeTitle = text(item.title);
        if (episodeTitle && !PLACEHOLDER_TITLE.test(episodeTitle)) entry.title = episodeTitle;
        var description2 = plain(item.description);
        if (description2) entry.description = description2;
        var image2 = text(item.image);
        if (image2) entry.image = image2;
        var releaseDate = text(item.airDate);
        if (releaseDate) entry.releaseDate = releaseDate;
        episodes.push(entry);
      }
    }
    episodes.sort((left, right) => left.number - right.number);
    var hasSub;
    var hasDub;
    if (flags && isRecord(flags.servers)) {
      var audioFlags = Object.values(flags.servers).filter(isRecord);
      if (audioFlags.length) {
        hasSub = audioFlags.some(server => server.sub === true);
        hasDub = audioFlags.some(server => server.dub === true || server.hindi === true);
      }
    }
    var synonyms = [];
    var _loop2 = async function () {
      var value = text(name);
      if (!value || value.toLowerCase() === title.toLowerCase()) return 1; // continue
      if (!synonyms.some(known => known.toLowerCase() === value.toLowerCase())) synonyms.push(value);
    };
    for (var name of Array.isArray(anime.synonyms) ? anime.synonyms : []) {
      if (await _loop2()) continue;
    }
    var genres = [];
    for (var genre of Array.isArray(anime.genres) ? anime.genres : []) {
      var value = text(genre);
      if (value && !genres.includes(value)) genres.push(value);
    }
    var relations = [];
    var relationIds = /* @__PURE__ */new Set();
    for (var _raw of Array.isArray(anime.relations) ? anime.relations : []) {
      if (!isRecord(_raw)) continue;
      var relation = _raw;
      var node = relation.node;
      if (!isRecord(node)) continue;
      var nodeId = typeof node.id === "number" && Number.isFinite(node.id) && node.id > 0 ? String(node.id) : "";
      if (!nodeId || relationIds.has(nodeId)) continue;
      var type2 = toFormat(node.format);
      if (!type2) continue;
      var _name = text(node.title?.english) || text(node.title?.romaji) || text(node.title?.native);
      if (!_name) continue;
      relationIds.add(nodeId);
      var relationDate = toFuzzyDate(node.startDate);
      var relationType = text(relation.relationType);
      relations.push({
        id: nodeId,
        title: _name,
        url: `${baseUrl}/anime/${nodeId}/${slugify(_name)}`,
        type: type2,
        ...(text(node.coverImage) ? {
          image: text(node.coverImage)
        } : {}),
        ...(relationType ? {
          relationType
        } : {}),
        ...(relationDate?.year ? {
          releaseDate: String(relationDate.year)
        } : {})
      });
    }
    var recommendations = [];
    var recommendedIds = /* @__PURE__ */new Set();
    for (var _raw2 of Array.isArray(anime.recommendations) ? anime.recommendations : []) {
      if (!isRecord(_raw2)) continue;
      var _item = _raw2;
      var recommendationId = typeof _item.id === "number" && Number.isFinite(_item.id) && _item.id > 0 ? String(_item.id) : "";
      if (!recommendationId || recommendedIds.has(recommendationId)) continue;
      var _type = toFormat(_item.type);
      if (!_type) continue;
      var _name2 = text(_item.title?.english) || text(_item.title?.romaji) || text(_item.title?.native);
      if (!_name2) continue;
      recommendedIds.add(recommendationId);
      recommendations.push({
        id: recommendationId,
        title: _name2,
        url: `${baseUrl}/anime/${recommendationId}/${slugify(_name2)}`,
        type: _type,
        ...(text(_item.cover) ? {
          image: text(_item.cover)
        } : {}),
        ...(typeof _item.year === "number" && Number.isFinite(_item.year) && _item.year > 0 ? {
          releaseDate: String(_item.year)
        } : {}),
        ...(typeof _item.episodes === "number" && Number.isFinite(_item.episodes) && _item.episodes > 0 ? {
          totalEpisodes: _item.episodes
        } : {})
      });
    }
    var image = text(anime.coverImage?.extraLarge) || text(anime.coverImage?.large) || text(anime.coverImage?.medium) || void 0;
    var cover = text(anime.bannerImage) || void 0;
    var type = toFormat(anime.format);
    var status = toMediaStatus(text(anime.status));
    var description = plain(anime.description) || void 0;
    var startDate = toFuzzyDate(anime.startDate);
    var endDate = toFuzzyDate(anime.endDate);
    var trailer = toTrailer(anime.trailer);
    var nextAiringEpisode = toNextAiring(anime.nextAiringEpisode, Math.floor(Date.now() / 1e3));
    var totalEpisodes = episodes.length || (typeof anime.episodes === "number" && Number.isFinite(anime.episodes) && anime.episodes > 0 ? anime.episodes : void 0);
    var duration = typeof anime.duration === "number" && Number.isFinite(anime.duration) && anime.duration > 0 ? anime.duration : void 0;
    var malId = typeof anime.idMal === "number" && Number.isFinite(anime.idMal) && anime.idMal > 0 ? anime.idMal : void 0;
    var season = text(anime.season) || void 0;
    return {
      id: animeId,
      title,
      ...(text(anime.title?.native) ? {
        japaneseTitle: text(anime.title?.native)
      } : {}),
      ...(synonyms.length ? {
        synonyms
      } : {}),
      url,
      ...(image ? {
        image
      } : {}),
      ...(cover ? {
        cover
      } : {}),
      ...(type ? {
        type
      } : {}),
      ...(status ? {
        status
      } : {}),
      ...(description ? {
        description
      } : {}),
      ...(totalEpisodes ? {
        totalEpisodes
      } : {}),
      ...(genres.length ? {
        genres
      } : {}),
      ...(startDate ? {
        startDate
      } : {}),
      ...(endDate ? {
        endDate
      } : {}),
      ...(duration !== void 0 ? {
        duration
      } : {}),
      ...(malId !== void 0 ? {
        malId
      } : {}),
      ...(season ? {
        season
      } : {}),
      ...(typeof anime.isAdult === "boolean" ? {
        isAdult: anime.isAdult
      } : {}),
      ...(trailer ? {
        trailer
      } : {}),
      ...(nextAiringEpisode ? {
        nextAiringEpisode
      } : {}),
      ...(relations.length ? {
        relations
      } : {}),
      ...(recommendations.length ? {
        recommendations
      } : {}),
      ...(hasSub !== void 0 ? {
        hasSub
      } : {}),
      ...(hasDub !== void 0 ? {
        hasDub
      } : {}),
      episodes
    };
  };
  var loadServerCatalog = () => serverCatalog.get(`${apiBase} /servers`, async () => {
    var data = await apiGet("/servers", "Couldn't load the server list");
    if (!Array.isArray(data)) {
      throw parseError("The server list was not a JSON array");
    }
    var entries = [];
    var seen = /* @__PURE__ */new Set();
    for (var raw of data) {
      if (!isRecord(raw)) continue;
      var id = text(raw.id);
      if (!/^[a-z0-9][a-z0-9_-]*$/i.test(id) || seen.has(id)) continue;
      seen.add(id);
      entries.push({
        id,
        name: text(raw.name) || id
      });
    }
    if (!entries.length) {
      throw parseError("The server list was empty");
    }
    return entries;
  });
  var serverEntriesOf = async (animeId, episode) => {
    var [flags, catalog] = await Promise.all([loadServerFlags(animeId, episode), loadServerCatalog()]);
    var servers = flags.servers ?? {};
    var entries = [];
    for (var server of catalog) {
      var audioFlags = servers[server.id];
      if (!isRecord(audioFlags)) continue;
      for (var audio of audioOrder(audioFlags)) {
        if (audioFlags[audio] !== true) continue;
        entries.push({
          serverId: server.id,
          audio,
          name: serverName("justanime", `${server.id}-${audio}`),
          url: `${baseUrl}/watch/${animeId}/x/episode/${episode}`,
          label: `${capitalize(server.name)} ${AUDIO_LABELS[audio] ?? capitalize(audio)}`,
          isDub: audio !== "sub"
        });
      }
    }
    return entries;
  };
  var fetchEpisodeServers = async function (episodeId) {
    var _subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var {
      animeId,
      episode
    } = parseEpisodeId(episodeId);
    var entries = await serverEntriesOf(animeId, episode);
    if (!entries.length) {
      throw notFound(`The episode ${episodeId} listed no server`);
    }
    return entries.map(_ref2 => {
      var {
        name,
        url,
        label,
        isDub
      } = _ref2;
      return {
        name,
        url,
        label,
        isDub
      };
    });
  };
  var defaultEntry = (entries, subOrDub) => {
    var preferredAudio = subOrDub === SubOrDubEnum.DUB ? "dub" : "sub";
    var sameAudio = entries.find(entry => entry.audio === preferredAudio);
    if (sameAudio) return sameAudio;
    if (subOrDub === SubOrDubEnum.DUB) {
      var dub = entries.find(entry => entry.isDub);
      if (dub) return dub;
    }
    return entries[0];
  };
  var pickEntry = (entries, server, subOrDub) => {
    if (!entries.length) throw notFound("No servers found for this episode");
    var wanted = text(server).toLowerCase();
    if (!wanted) return defaultEntry(entries, subOrDub);
    var named = entries.filter(entry => entry.name.toLowerCase().startsWith(wanted));
    if (named.length) return defaultEntry(named, subOrDub);
    var raw = wanted.replace(/^justanime[-_\s]+/, "").replace(/\s+/g, "-");
    var physical = entries.filter(entry => entry.serverId.toLowerCase() === raw || entry.name.toLowerCase() === `justanime-${raw}`);
    if (physical.length) return defaultEntry(physical, subOrDub);
    var prefixed = entries.filter(entry => entry.name.toLowerCase().startsWith(`justanime-${raw}`));
    if (prefixed.length) return defaultEntry(prefixed, subOrDub);
    throw notFound(`Server '${server}' not found; available: ${entries.map(entry => entry.name).join(", ")}`);
  };
  var loadTracks = (animeId, episode, serverId) => watchTracks.get(`${apiBase} ${animeId}/${episode}/${serverId}`, async () => {
    var data = await apiGet(`/watch/${animeId}/episode/${episode}/${serverId}`, `Couldn't load the streams of ${animeId}/${episode} from ${serverId}`);
    if (!isRecord(data)) {
      throw parseError(`The site answered ${animeId}/${episode} from ${serverId} without its streams`);
    }
    return data;
  });
  var resolveFile = async (url, headers) => {
    try {
      var response = await axios.head(url, {
        headers: {
          "User-Agent": USER_AGENT,
          ...headers
        }
      });
      var resolved = finalUrl(response, url);
      return /^https?:\/\//i.test(resolved) ? resolved : url;
    } catch {
      return url;
    }
  };
  var sourcesOf = async (value, headers) => {
    var listed = isRecord(value) && Array.isArray(value.sources) ? value.sources : [];
    var files = [];
    var seen = /* @__PURE__ */new Set();
    for (var raw of listed) {
      if (!isRecord(raw)) continue;
      var url = text(raw.url);
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      var quality = text(raw.quality) || "auto";
      var isM3U8 = raw.isM3U8 === true || raw.isM3U8 !== false && /\.m3u8(?:$|\?)/i.test(url);
      files.push({
        url,
        quality,
        isM3U8
      });
    }
    if (!files.length) return [];
    var sources = await Promise.all(files.map(async file => ({
      url: file.isM3U8 ? file.url : await resolveFile(file.url, headers),
      quality: file.quality,
      isM3U8: file.isM3U8
    })));
    sources.sort((left, right) => qualityRank(right.quality ?? "") - qualityRank(left.quality ?? ""));
    return sources;
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var {
      animeId,
      episode
    } = parseEpisodeId(episodeId);
    var entries = await serverEntriesOf(animeId, episode);
    var picked = pickEntry(entries, server, subOrDub);
    var watch = await loadTracks(animeId, episode, picked.serverId);
    var track = watch[picked.audio];
    if (!isRecord(track)) {
      throw notFound(`No ${picked.audio} stream for ${episodeId} on ${picked.serverId}`);
    }
    var headers = headersOf(track.headers);
    var sources = await sourcesOf(track, headers);
    if (!sources.length) {
      throw notFound(`The player for ${episodeId} named no stream`);
    }
    var subtitles = subtitlesOf(track.subtitles);
    var intro = toIntro(track.intro);
    var outro = toIntro(track.outro);
    return {
      sources,
      ...(Object.keys(headers).length ? {
        headers
      } : {}),
      ...(subtitles.length ? {
        subtitles
      } : {}),
      ...(intro ? {
        intro
      } : {}),
      ...(outro ? {
        outro
      } : {})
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