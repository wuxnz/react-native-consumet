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

// src/providers/anime/yenime/create-yenime.ts
var create_yenime_exports = {};
__export(create_yenime_exports, {
  createYenime: () => createYenime
});
module.exports = __toCommonJS(create_yenime_exports);
var import_models2 = require("react-native-consumet/models");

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

// src/providers/anime/yenime/create-yenime.ts
var API_BASE = "https://api.tenrai.org/v1";
var PLAYER_BASE = "https://player.yenime.net";
var DEFAULT_REFERER = "https://megaplay.buzz/";
var FORMATS = {
  "TV": import_models2.MediaFormat.TV,
  "Movie": import_models2.MediaFormat.MOVIE,
  "OVA": import_models2.MediaFormat.OVA,
  "ONA": import_models2.MediaFormat.ONA,
  "Special": import_models2.MediaFormat.SPECIAL,
  "TV Special": import_models2.MediaFormat.TV_SPECIAL,
  "Music": import_models2.MediaFormat.MUSIC,
  "PV": import_models2.MediaFormat.PV
};
var LANGUAGE_CODES = {
  "english": "en",
  "german": "de",
  "spanish": "es",
  "spanish (latin america)": "es-419",
  "french": "fr",
  "portuguese": "pt",
  "portuguese (brazil)": "pt-br",
  "italian": "it",
  "arabic": "ar",
  "russian": "ru",
  "japanese": "ja",
  "korean": "ko",
  "chinese": "zh",
  "polish": "pl",
  "dutch": "nl",
  "turkish": "tr",
  "indonesian": "id",
  "thai": "th",
  "vietnamese": "vi",
  "hindi": "hi"
};
var TITLE_ID = /^\d{1,8}$/;
var EPISODE_ID = /^(\d{1,8})\/(\d{1,5})$/;
var episodeSources = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: player => Array.isArray(player.sources) && player.sources.length > 0
});
function createYenime(ctx, customBaseURL) {
  var {
    axios,
    enums,
    createCustomBaseUrl,
    CryptoJS,
    PolyURL,
    USER_AGENT
  } = ctx;
  var {
    SubOrDub: SubOrDubEnum
  } = enums;
  var baseUrl = createCustomBaseUrl("https://yenime.net", customBaseURL);
  var config = {
    name: "Yenime",
    languages: "en",
    classPath: "ANIME.Yenime",
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // Each episode resolves to a Japanese-audio and an English-audio stream, picked apart by audio.
    isDubAvailableSeparately: true
  };
  var headers = {
    "User-Agent": USER_AGENT,
    "Accept": "application/json"
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var names = list => {
    var out = [];
    for (var item of list ?? []) {
      var name = text(item?.name);
      if (name && !out.includes(name)) out.push(name);
    }
    return out;
  };
  var posterOf = images => {
    var jpg = images?.jpg ?? images?.webp;
    return text(jpg?.large_image_url) || text(jpg?.image_url) || text(jpg?.small_image_url) || void 0;
  };
  var toFormat = value => FORMATS[text(value)];
  var yearOf = anime => {
    if (typeof anime.year === "number" && anime.year > 0) return anime.year;
    var match = /^(\d{4})/.exec(text(anime.aired?.from));
    return match ? Number(match[1]) : void 0;
  };
  var toFuzzyDate = value => {
    var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value));
    return match ? {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3])
    } : void 0;
  };
  var toMinutes = seconds => {
    var value = typeof seconds === "number" ? seconds : NaN;
    return Number.isFinite(value) && value > 0 ? Math.round(value / 60) : void 0;
  };
  var toIntro = range => {
    var start = Number(range?.start);
    var end = Number(range?.end);
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? {
      start,
      end
    } : void 0;
  };
  var synonymsOf = (anime, chosen) => {
    var out = [];
    var add = value => {
      var name = text(value);
      if (name && name.toLowerCase() !== chosen.toLowerCase() && !out.some(k => k.toLowerCase() === name.toLowerCase())) out.push(name);
    };
    add(anime.title_english);
    add(anime.title_japanese);
    for (var synonym of anime.title_synonyms ?? []) add(synonym);
    return out;
  };
  var cardOf = anime => {
    var id = typeof anime.mal_id === "number" ? String(anime.mal_id) : "";
    var title = text(anime.title) || text(anime.title_english);
    if (!id || !title) return void 0;
    return {
      id,
      title,
      japaneseTitle: text(anime.title_japanese) || void 0,
      url: `${baseUrl}/anime/${id}`,
      image: posterOf(anime.images),
      type: toFormat(anime.type),
      status: toMediaStatus(anime.status),
      rating: typeof anime.score === "number" ? anime.score : void 0,
      releaseDate: yearOf(anime) ? String(yearOf(anime)) : void 0,
      totalEpisodes: typeof anime.episodes === "number" ? anime.episodes : void 0
    };
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    var wanted = query.trim();
    if (!wanted) return emptySearch(page);
    var url = `${API_BASE}/anime?q=${encodeURIComponent(wanted)}&page=${page}`;
    var {
      data
    } = await axios.get(url, {
      headers
    });
    var list = Array.isArray(data?.data) ? data.data : [];
    var pagination = data?.pagination ?? {};
    var results = [];
    var seen = /* @__PURE__ */new Set();
    for (var anime of list) {
      var card = cardOf(anime);
      if (!card || seen.has(card.id)) continue;
      seen.add(card.id);
      results.push(card);
    }
    if (!results.length) return emptySearch(page);
    return {
      currentPage: page,
      hasNextPage: pagination.has_next_page === true,
      results
    };
  };
  var parseTitleId = id => {
    var mal = text(String(id)).replace(/^https?:\/\/[^/]+\/anime\//i, "").split(/[/?#]/)[0];
    if (!TITLE_ID.test(mal)) {
      throw providerError(`[Yenime] Not a title id: ${id} (expected a MyAnimeList id)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return mal;
  };
  var fetchJikan = async mal => {
    try {
      var {
        data
      } = await axios.get(`${API_BASE}/anime/${mal}`, {
        headers
      });
      var anime = data?.data ?? data;
      if (!anime || typeof anime.mal_id !== "number") {
        throw providerError(`[Yenime] The API answered ${mal} without a title`, {
          provider: config.name
        });
      }
      return anime;
    } catch (error) {
      if (error.name === "ProviderError") throw error;
      throw providerError(`[Yenime] The API couldn't load title ${mal}`, {
        provider: config.name,
        cause: error
      });
    }
  };
  var fetchEpisodeList = async mal => {
    try {
      var {
        data
      } = await axios.get(`${baseUrl}/api/episodes/${mal}`, {
        headers
      });
      return Array.isArray(data?.episodes) ? data.episodes : [];
    } catch {
      return [];
    }
  };
  var fetchAnimeInfo = async id => {
    var mal = parseTitleId(id);
    var [anime, listed] = await Promise.all([fetchJikan(mal), fetchEpisodeList(mal)]);
    var title = text(anime.title) || text(anime.title_english);
    if (!title) {
      throw providerError(`[Yenime] The API answered ${id} without a title`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var episodes = listed.map((episode, index) => {
      var number = index + 1;
      return {
        id: `${mal}/${number}`,
        number,
        title: text(episode.title) || text(episode.title_romanji) || void 0,
        description: text(episode.synopsis) || void 0,
        image: posterOf(episode.images),
        releaseDate: text(episode.aired) || void 0,
        isFiller: episode.filler === true,
        url: `${baseUrl}/anime/${mal}/${number}`
      };
    });
    var total = episodes.length || (typeof anime.episodes === "number" ? anime.episodes : void 0);
    var status = toMediaStatus(anime.status);
    return {
      id: mal,
      malId: anime.mal_id,
      title,
      japaneseTitle: text(anime.title_japanese) || void 0,
      synonyms: synonymsOf(anime, title).length > 0 ? synonymsOf(anime, title) : void 0,
      url: `${baseUrl}/anime/${mal}`,
      image: posterOf(anime.images),
      type: toFormat(anime.type),
      status,
      rating: typeof anime.score === "number" ? anime.score : void 0,
      description: text(anime.synopsis) || void 0,
      genres: [...names(anime.genres), ...names(anime.themes), ...names(anime.demographics)],
      studios: names(anime.studios),
      producers: names(anime.producers),
      season: text(anime.season).split(/\s+/)[0]?.toUpperCase() || void 0,
      startDate: toFuzzyDate(anime.aired?.from) ?? (yearOf(anime) ? {
        year: yearOf(anime)
      } : void 0),
      endDate: toFuzzyDate(anime.aired?.to),
      duration: toMinutes(listed[0]?.duration),
      totalEpisodes: total,
      // The site serves nearly its whole catalogue with both a Japanese and an English stream; an
      // episode that lacks the audio a viewer asks for falls to fetchEpisodeSources, which says so.
      hasSub: episodes.length > 0,
      hasDub: episodes.length > 0,
      sub: episodes.length,
      dub: episodes.length,
      episodes
    };
  };
  var parseEpisodeId = episodeId => {
    var match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw providerError(`[Yenime] Not an episode id: ${episodeId} (expected <mal id>/<episode number>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return {
      mal: match[1],
      episode: match[2],
      path: `${match[1]}/${match[2]}`
    };
  };
  var loadPlayer = episodeId => {
    var {
      mal,
      episode,
      path
    } = parseEpisodeId(episodeId);
    return episodeSources.get(path, async () => {
      var {
        data
      } = await axios.get(`${PLAYER_BASE}/anime-src/mal/${mal}/${episode}`, {
        headers
      });
      var player = data ?? {};
      if (!Array.isArray(player.sources) || player.sources.length === 0) {
        throw providerError(`[Yenime] The player service has no stream for ${episodeId}`, {
          kind: "not-found",
          provider: config.name
        });
      }
      return player;
    });
  };
  var decodeBase64 = value => {
    var normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    while (normalized.length % 4) normalized += "=";
    return CryptoJS.enc.Base64.parse(normalized).toString(CryptoJS.enc.Utf8);
  };
  var unwrapStream = url => {
    var token = /\/h\/[^/]+\/([^/]+)(?:\/|$)/.exec(url)?.[1];
    if (token) {
      try {
        var lines = decodeBase64(token).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        var stream = lines.find(line => /\.m3u8(?:$|\?)/.test(line)) ?? lines[lines.length - 1];
        var referer = lines.find(line => /^https?:\/\//.test(line) && line !== stream);
        if (stream && /^https?:\/\//.test(stream)) {
          return {
            url: stream,
            referer: referer ?? DEFAULT_REFERER
          };
        }
      } catch {}
    }
    return {
      url,
      referer: DEFAULT_REFERER
    };
  };
  var unwrapSubtitle = file => {
    try {
      var direct = new PolyURL(file).searchParams.get("url");
      if (direct && /^https?:\/\//.test(direct)) return direct;
    } catch {}
    return file;
  };
  var trackLanguage = label => {
    var name = label.split(/[([]/)[0].trim();
    if (!name) return "und";
    return LANGUAGE_CODES[name.toLowerCase()] ?? name.toLowerCase();
  };
  var signsOnly = label => /signs|songs|forced/i.test(label);
  var preferred = (candidate, current) => {
    if (!!candidate.default !== !!current.default) return !!candidate.default;
    return signsOnly(text(current.label)) && !signsOnly(text(candidate.label));
  };
  var subtitlesOf = source => {
    var byLanguage = /* @__PURE__ */new Map();
    for (var track of source.tracks ?? []) {
      var file = text(track?.file);
      if (!file || text(track.kind).toLowerCase() === "thumbnails") continue;
      var language = trackLanguage(text(track.label));
      var current = byLanguage.get(language);
      if (!current || preferred(track, current)) byLanguage.set(language, track);
    }
    return [...byLanguage].sort((_ref2, _ref3) => {
      var [, a] = _ref2;
      var [, b] = _ref3;
      return Number(!!b.default) - Number(!!a.default);
    }).map(_ref4 => {
      var [language, track] = _ref4;
      return {
        lang: language,
        url: unwrapSubtitle(text(track.file))
      };
    });
  };
  var sourceFor = (player, subOrDub) => {
    var sources = (player.sources ?? []).filter(source => text(source.url));
    if (!sources.length) return void 0;
    var wanted = subOrDub === SubOrDubEnum.DUB ? "dub" : "sub";
    return sources.find(source => text(source.audio).toLowerCase() === wanted) ?? sources[0];
  };
  var serversOf = (player, subOrDub) => {
    var source = sourceFor(player, subOrDub);
    if (!source) return [];
    var isDub = text(source.audio).toLowerCase() === "dub";
    var label = text(source.dub) || (isDub ? "Dub" : "Sub");
    return [{
      name: serverName("yenime", isDub ? "dub" : "sub"),
      url: unwrapStream(text(source.url)).url,
      label,
      isDub
    }];
  };
  var fetchEpisodeServers = async function (episodeId) {
    var subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var player = await loadPlayer(episodeId);
    var servers = serversOf(player, subOrDub);
    if (!servers.length) {
      throw providerError(`[Yenime] The episode ${episodeId} has no ${subOrDub} stream`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers;
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var player = await loadPlayer(episodeId);
    var picked = pickServer(serversOf(player, subOrDub), server);
    var source = sourceFor(player, subOrDub);
    var {
      url,
      referer
    } = unwrapStream(text(source.url));
    return {
      sources: [{
        url,
        isM3U8: /\.m3u8(?:$|\?)/.test(url) || picked.url.includes(".m3u8"),
        quality: "auto"
      }],
      subtitles: subtitlesOf(source),
      intro: toIntro(player.intro),
      outro: toIntro(player.outro),
      // The origin CDN gates the master, its variants and its segments on this referer, and the
      // subtitle host accepts it too; the player sends it with every request for the source.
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