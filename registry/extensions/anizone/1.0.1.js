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

// src/providers/anime/anizone/create-anizone.ts
var create_anizone_exports = {};
__export(create_anizone_exports, {
  createAniZone: () => createAniZone
});
module.exports = __toCommonJS(create_anizone_exports);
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

// src/providers/anime/anizone/create-anizone.ts
var FORMATS = {
  "TV Series": import_models2.MediaFormat.TV,
  "TV": import_models2.MediaFormat.TV,
  "Movie": import_models2.MediaFormat.MOVIE,
  "OVA": import_models2.MediaFormat.OVA,
  "Web": import_models2.MediaFormat.ONA,
  "TV Special": import_models2.MediaFormat.TV_SPECIAL,
  "Music Video": import_models2.MediaFormat.MUSIC
};
var LISTED_PAGE_SIZE = 24;
var TITLE_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;
var EPISODE_ID = /^([a-z0-9][a-z0-9-]{2,40})\/([a-z]?\d{1,4})$/i;
var episodePlayers = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: player => !!player.src
});
var chapterLists = ttlCache({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: chapters => !!(chapters.intro || chapters.outro)
});
var JS_ESCAPES = {
  "n": "\n",
  "r": "\r",
  "t": "	",
  "b": "\b",
  "f": "\f",
  "v": "\v",
  "0": "\0"
};
function jsString(raw) {
  var out = "";
  for (var i = 0; i < raw.length; i += 1) {
    var char = raw[i];
    if (char !== "\\") {
      out += char;
      continue;
    }
    var _escape = raw[i + 1];
    if (_escape === void 0) break;
    i += 1;
    if (_escape === "u" || _escape === "x") {
      var length = _escape === "u" ? 4 : 2;
      var code = parseInt(raw.slice(i + 1, i + 1 + length), 16);
      if (Number.isFinite(code)) {
        out += String.fromCharCode(code);
        i += length;
      }
    } else if (_escape === "\n") {} else {
      out += JS_ESCAPES[_escape] ?? _escape;
    }
  }
  return out;
}
function jsonPayload(html, pattern) {
  var from = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : 0;
  var match = pattern.exec(html.slice(from));
  if (!match) return void 0;
  var start = from + match.index + match[0].length;
  var quote = html[start];
  if (quote !== "'" && quote !== '"') return void 0;
  var end = start + 1;
  while (end < html.length) {
    if (html[end] === "\\") {
      end += 2;
      continue;
    }
    if (html[end] === quote) break;
    end += 1;
  }
  if (end >= html.length) return void 0;
  try {
    return JSON.parse(jsString(html.slice(start + 1, end)));
  } catch {
    return void 0;
  }
}
var TITLES_PAYLOAD = /anmTitles\s*:\s*JSON\.parse\(/;
var ITEMS_PAYLOAD = /items\s*:\s*JSON\.parse\(/;
var PLAYER_PAYLOAD = /vidstackPlayer\(\s*JSON\.parse\(/;
function createAniZone(ctx, customBaseURL) {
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
  var baseUrl = createCustomBaseUrl("https://anizone.to", customBaseURL);
  var config = {
    name: "AniZone",
    languages: "en",
    classPath: "ANIME.AniZone",
    logo: `${baseUrl}/favicon.ico`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    // The master lists an English audio rendition beside the Japanese one, but as a track of the
    // same stream, not as a second server to pick.
    isDubAvailableSeparately: false
  };
  var pageHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml"
  };
  var text = value => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  var titleOf = (titles, main) => {
    if (titles) {
      var display = text(titles["0"]);
      if (display) return display;
    }
    var fallback = text(main);
    if (fallback) return fallback;
    var first = Object.values(titles ?? {}).map(text).find(name => !!name);
    return first ?? "";
  };
  var toFormat = value => FORMATS[text(value)];
  var toMinutes = value => {
    var match = /^(\d{1,3}):([0-5]\d)$/.exec(text(value));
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
  var episodeNumber = (slug, index) => {
    var digits = /^[a-z]?(\d{1,4})$/i.exec(slug);
    var number = digits ? Number(digits[1]) : NaN;
    return Number.isFinite(number) && number > 0 ? number : index + 1;
  };
  var cardOf = card => {
    var slug = text(card.slug);
    var title = titleOf(card.title_list, card.main_title);
    if (!slug || !title) return void 0;
    return {
      id: slug,
      title,
      japaneseTitle: text(card.title_list?.["8"]) || void 0,
      url: `${baseUrl}/anime/${slug}`,
      image: text(card.cover) || void 0,
      type: toFormat(card.type),
      status: card.is_ongoing === true ? import_models2.MediaStatus.ONGOING : card.is_ongoing === false ? import_models2.MediaStatus.COMPLETED : void 0,
      releaseDate: typeof card.start_year === "number" ? String(card.start_year) : void 0,
      totalEpisodes: typeof card.episode_count === "number" ? card.episode_count : void 0,
      genres: Array.isArray(card.tags) ? card.tags.map(tag => text(tag?.name)).filter(name => !!name) : void 0
    };
  };
  var cardsOf = html => {
    var cards = jsonPayload(html, ITEMS_PAYLOAD);
    if (!Array.isArray(cards)) return [];
    var results = [];
    var seen = /* @__PURE__ */new Set();
    for (var card of cards) {
      var result = cardOf(card);
      if (!result || seen.has(result.id)) continue;
      seen.add(result.id);
      results.push(result);
    }
    return results;
  };
  var search = async function (query) {
    var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
    if (page > 1) return emptySearch(page);
    var wanted = query.trim();
    var url = wanted ? `${baseUrl}/anime?search=${encodeURIComponent(wanted)}` : `${baseUrl}/anime`;
    var {
      data
    } = await axios.get(url, {
      headers: pageHeaders
    });
    var results = cardsOf(String(data));
    if (!results.length) return emptySearch(page);
    return {
      currentPage: 1,
      hasNextPage: false,
      totalResults: results.length,
      results
    };
  };
  var parseTitleId = id => {
    var slug = text(String(id)).replace(/^https?:\/\/[^/]+\/anime\//i, "").split(/[/?#]/)[0];
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[AniZone] Not a title id: ${id} (expected the site's slug)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return slug;
  };
  var artwork = $ => {
    var poster = $('img[class*="drop-shadow"]').first().attr("src") || void 0;
    var backdrop;
    $("img.object-cover").each((_, element) => {
      var src = $(element).attr("src");
      if (!backdrop && src) backdrop = src;
    });
    return {
      poster,
      backdrop
    };
  };
  var facts = $ => {
    var type;
    var status;
    var totalEpisodes;
    var year;
    $("span.inline-block").each((_, element) => {
      var value = text($(element).text());
      if (!value) return;
      var episodes = /^(\d{1,4})\s+episodes?$/i.exec(value);
      if (episodes) {
        totalEpisodes ??= Number(episodes[1]);
        return;
      }
      if (/^\d{4}$/.test(value)) {
        year ??= Number(value);
        return;
      }
      var mediaStatus = toMediaStatus(value);
      if (mediaStatus && mediaStatus !== import_models2.MediaStatus.UNKNOWN) {
        status ??= mediaStatus;
        return;
      }
      type ??= toFormat(value);
    });
    return {
      type,
      status,
      totalEpisodes,
      year
    };
  };
  var synopsis = $ => {
    var description;
    $("h3").each((_, element) => {
      var heading = $(element);
      if (!/^synopsis$/i.test(text(heading.text()))) return;
      var body = text(heading.parent().children("div").first().text());
      if (body) description = body;
    });
    return description;
  };
  var fetchAnimeInfo = async id => {
    var slug = parseTitleId(id);
    var url = `${baseUrl}/anime/${slug}`;
    var {
      data
    } = await axios.get(url, {
      headers: pageHeaders
    });
    var html = String(data);
    var titlesMatch = TITLES_PAYLOAD.exec(html);
    var titles = jsonPayload(html, TITLES_PAYLOAD);
    if (!titlesMatch || !titles) {
      throw providerError(`[AniZone] The site answered ${id} without a title`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var listed = jsonPayload(html, ITEMS_PAYLOAD, titlesMatch.index + titlesMatch[0].length);
    var episodes = (Array.isArray(listed) ? listed : []).filter(episode => typeof episode?.slug === "string" && !!episode.slug);
    var $ = load(html);
    var {
      poster,
      backdrop
    } = artwork($);
    var {
      type,
      status,
      totalEpisodes,
      year
    } = facts($);
    var title = titleOf(titles);
    if (!title) {
      throw providerError(`[AniZone] The site answered ${id} without a title`, {
        kind: "not-found",
        provider: config.name
      });
    }
    var entries = episodes.map((episode, index) => ({
      id: `${slug}/${episode.slug}`,
      number: episodeNumber(episode.slug, index),
      title: titleOf(episode.title_list) || void 0,
      description: text(episode.summary) || void 0,
      image: text(episode.snapshot) || text(episode.teaser) || void 0,
      releaseDate: text(episode.air_date) || void 0,
      url: `${url}/${episode.slug}`
    }));
    var numbered = episodes.length >= LISTED_PAGE_SIZE && episodes.every((episode, index) => Number(episode.slug) === index + 1);
    if (numbered && totalEpisodes && totalEpisodes > episodes.length) {
      for (var number = episodes.length + 1; number <= totalEpisodes; number += 1) {
        entries.push({
          id: `${slug}/${number}`,
          number,
          url: `${url}/${number}`
        });
      }
    }
    var chosen = title.toLowerCase();
    var synonyms = [];
    var _loop2 = async function () {
      var value = text(name);
      if (!value || value.toLowerCase() === chosen) return 1; // continue
      if (!synonyms.some(known => known.toLowerCase() === value.toLowerCase())) synonyms.push(value);
    };
    for (var name of Object.values(titles)) {
      if (await _loop2()) continue;
    }
    return {
      id: slug,
      title,
      japaneseTitle: text(titles["8"]) || void 0,
      synonyms: synonyms.length > 0 ? synonyms : void 0,
      url,
      image: poster,
      cover: backdrop,
      type,
      status,
      description: synopsis($),
      totalEpisodes: totalEpisodes ?? (entries.length || void 0),
      startDate: toFuzzyDate(episodes[0]?.air_date) ?? (year ? {
        year
      } : void 0),
      duration: toMinutes(episodes[0]?.duration),
      hasSub: entries.length > 0,
      hasDub: false,
      sub: entries.length,
      dub: 0,
      episodes: entries
    };
  };
  var parseEpisodeId = episodeId => {
    var match = EPISODE_ID.exec(text(String(episodeId)));
    if (!match) {
      throw providerError(`[AniZone] Not an episode id: ${episodeId} (expected <title slug>/<episode slug>)`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return {
      slug: match[1],
      episode: match[2],
      path: `${match[1]}/${match[2]}`
    };
  };
  var loadPlayer = async episodeId => {
    var {
      path
    } = parseEpisodeId(episodeId);
    return episodePlayers.get(`${baseUrl} ${path}`, async () => {
      var {
        data
      } = await axios.get(`${baseUrl}/anime/${path}`, {
        headers: pageHeaders
      });
      var player = jsonPayload(String(data), PLAYER_PAYLOAD);
      if (!player) {
        throw providerError(`[AniZone] The site answered ${episodeId} without a player`, {
          kind: "not-found",
          provider: config.name
        });
      }
      return player;
    });
  };
  var serversOf = player => {
    var stream = text(player.src);
    if (!stream) return [];
    return [{
      name: serverName("anizone", "HLS"),
      url: stream,
      label: "HLS"
    }];
  };
  var fetchEpisodeServers = async function (episodeId) {
    var _subOrDub = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : SubOrDubEnum.SUB;
    var servers = serversOf(await loadPlayer(episodeId));
    if (!servers.length) {
      throw providerError(`[AniZone] The episode ${episodeId} has no stream`, {
        kind: "not-found",
        provider: config.name
      });
    }
    return servers;
  };
  var preferred = (candidate, current) => {
    if (!!candidate.default !== !!current.default) return !!candidate.default;
    var forced = track => text(track.forced).toLowerCase() === "yes";
    return forced(current) && !forced(candidate);
  };
  var subtitlesOf = player => {
    var byLanguage = /* @__PURE__ */new Map();
    for (var track of player.subtitles ?? []) {
      var url = text(track?.file);
      if (!url) continue;
      var language = text(track.language) || "und";
      var current = byLanguage.get(language);
      if (!current || preferred(track, current)) byLanguage.set(language, track);
    }
    return [...byLanguage].map(_ref2 => {
      var [language, track] = _ref2;
      return {
        lang: language,
        url: text(track.file)
      };
    });
  };
  var toSeconds = stamp => {
    var match = /^(\d{1,3}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(stamp.trim());
    if (!match) return void 0;
    var fraction = match[4] ? Number(`0.${match[4]}`) : 0;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + fraction;
  };
  var chaptersOf = player => {
    var url = text(player.chapter);
    if (!url) return Promise.resolve({});
    return chapterLists.get(url, async () => {
      var {
        data
      } = await axios.get(url, {
        headers: {
          "User-Agent": USER_AGENT
        }
      });
      var cues = [];
      for (var block of String(data).split(/\r?\n\r?\n/)) {
        var lines = block.split(/\r?\n/).filter(line => !!line.trim());
        var timing = lines.find(line => line.includes("-->"));
        if (!timing) continue;
        var [from = "", to = ""] = timing.split("-->").map(part => part.trim().split(/\s+/)[0] ?? "");
        var start = toSeconds(from);
        var end = toSeconds(to);
        var name = lines[lines.indexOf(timing) + 1]?.trim() ?? "";
        if (start !== void 0 && end !== void 0 && end > start) cues.push({
          start,
          end,
          name
        });
      }
      var named = pattern => {
        var cue = cues.find(candidate => pattern.test(candidate.name));
        return cue ? {
          start: cue.start,
          end: cue.end
        } : void 0;
      };
      return {
        intro: named(/^intro\b/i),
        outro: named(/^(ed|ending|credits|outro)\b/i)
      };
    });
  };
  var fetchEpisodeSources = async function (episodeId, server) {
    var _subOrDub = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : SubOrDubEnum.SUB;
    var player = await loadPlayer(episodeId);
    var picked = pickServer(serversOf(player), server);
    var chapters = await chaptersOf(player).catch(() => ({
      intro: void 0,
      outro: void 0
    }));
    var subtitles = subtitlesOf(player);
    var storyboard = text(player.storyboard);
    if (storyboard) subtitles.push({
      lang: "thumbnails",
      url: storyboard
    });
    return {
      // The master lists its audio as separate renditions, so it is handed over whole: its own
      // variants would play without sound.
      sources: [{
        url: picked.url,
        isM3U8: true,
        quality: "auto"
      }],
      subtitles,
      intro: chapters.intro,
      outro: chapters.outro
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