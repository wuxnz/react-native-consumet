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

// src/providers/manga/comizy.ts
var comizy_exports = {};
__export(comizy_exports, {
  Comizy: () => Comizy,
  createComizy: () => createComizy
});
module.exports = __toCommonJS(comizy_exports);
var import_models2 = require("react-native-consumet/models");
var import_create_provider_context = require("react-native-consumet/utils");

// src/utils/manga.ts
var CHAPTER_NUMBER = /(?:\b(?:chapter|chap|ch|episode|ep)\.?|#)\s*(\d+(?:[.,]\d+)?)/i;
var VOLUME_NUMBER = /\b(?:volume|vol|v)\.?\s*(\d+(?:[.,]\d+)?)/i;
var BARE_NUMBER = /^\s*(\d+(?:[.,]\d+)?)\s*$/;
var toNumber = digits => {
  if (digits === void 0) return void 0;
  var value = Number(digits.replace(",", "."));
  return Number.isFinite(value) ? value : void 0;
};
function parseChapterNumber(text) {
  if (!text) return void 0;
  var normalized = String(text).replace(/[-_]+/g, " ");
  return toNumber(CHAPTER_NUMBER.exec(normalized)?.[1] ?? BARE_NUMBER.exec(normalized)?.[1]);
}
function parseVolumeNumber(text) {
  if (!text) return void 0;
  return toNumber(VOLUME_NUMBER.exec(String(text).replace(/[-_]+/g, " "))?.[1]);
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

// src/providers/manga/shared.ts
var import_cheerio = require("cheerio");
var absoluteUrl = (url, baseUrl) => {
  var value = url?.trim();
  if (!value) return void 0;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return void 0;
  return `${baseUrl}/${value.replace(/^\/+/, "")}`;
};
var refererHeaders = baseUrl => ({
  Referer: `${baseUrl}/`
});
var plainText = html => {
  if (!html) return void 0;
  var text = (0, import_cheerio.load)(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n\n"), null, false).root().text().split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || void 0;
};
var toIsoDate = value => {
  var text = value?.trim();
  if (!text) return void 0;
  var time = Date.parse(text.replace(/(\.\d{3})\d+/, "$1"));
  return Number.isNaN(time) ? text : new Date(time).toISOString();
};
var chapterTitle = (name, chapterNumber, fallback) => name?.replace(/\s+/g, " ").trim() || (chapterNumber !== void 0 ? `Chapter ${chapterNumber}` : fallback);

// src/providers/manga/comizy.ts
var SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;
var QUERY_MAX = 200;
var Comizy = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    var customBaseURL = arguments.length > 1 ? arguments[1] : undefined;
    super();
    this.ctx = ctx;
    this.baseUrl = ctx.createCustomBaseUrl("https://comizy.io", customBaseURL).replace(/\/+$/, "");
  }
  ctx;
  name = "Comizy";
  baseUrl = "https://comizy.io";
  logo = "https://comizy.io/static/sites/comizy/icons/favicon.ico";
  classPath = "MANGA.Comizy";
  capabilities = {};
  /** @param page page number (default: 1), 20 results per page */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var currentPage = Math.max(1, Math.floor(page) || 1);
      var text = query.trim().slice(0, QUERY_MAX);
      if (!text) return emptySearch(currentPage);
      var payload = await _this.api(`/titles/search?q=${encodeURIComponent(text)}&page=${currentPage}`);
      var data = payload.data;
      if (!data || !Array.isArray(data.items)) throw providerError("Comizy: the API sent no search results", {
        kind: "parse",
        provider: "Comizy"
      });
      var results = data.items.filter(item => Boolean(item?.slug?.trim() && item?.name?.trim())).map(item => _this.toResult(item));
      var search = {
        currentPage,
        hasNextPage: Boolean(data.pagination?.has_next),
        results
      };
      if (typeof data.pagination?.total === "number") search.totalResults = data.pagination.total;
      return search;
    };
  })();
  /** @param mangaId title slug from `search` (`solo-leveling`) */
  fetchMangaInfo = async mangaId => {
    var requested = normalizeSlug(mangaId);
    if (!requested) throw providerError(`Comizy: invalid manga id "${mangaId}"`, {
      kind: "not-found",
      provider: "Comizy"
    });
    var detail = await this.api(`/titles/by-slug/${encodeURIComponent(requested)}?include=details`);
    var title = detail?.data?.title;
    if (!title?.slug?.trim() || !title.name?.trim()) throw providerError(`Comizy: the API sent no title for "${mangaId}"`, {
      kind: "not-found",
      provider: "Comizy"
    });
    var titleId = title.id;
    if (titleId === void 0 || titleId === null || !String(titleId).trim()) throw providerError(`Comizy: the title for "${mangaId}" has no id`, {
      kind: "parse",
      provider: "Comizy"
    });
    var list = await this.api(`/titles/${encodeURIComponent(String(titleId))}/chapters`);
    var rawChapters = list?.data?.chapters;
    if (!Array.isArray(rawChapters)) throw providerError(`Comizy: the API sent no chapter list for "${mangaId}"`, {
      kind: "parse",
      provider: "Comizy"
    });
    var info = this.toResult(title);
    info.chapters = readingOrder(rawChapters, info.id, this.baseUrl);
    return info;
  };
  /** @param chapterId chapter id from `fetchMangaInfo` (`<title slug>/<chapter slug>`) */
  fetchChapterPages = async chapterId => {
    var parts = chapterId.trim().replace(/^\/+|\/+$/g, "").split("/");
    var [titleSlug, chapterSlug] = parts;
    if (parts.length !== 2 || !titleSlug || !chapterSlug || !SLUG_RE.test(titleSlug) || !SLUG_RE.test(chapterSlug)) throw providerError(`Comizy: invalid chapter id "${chapterId}"`, {
      kind: "not-found",
      provider: "Comizy"
    });
    var payload = await this.api(`/titles/by-slug/${encodeURIComponent(titleSlug)}/chapters/${encodeURIComponent(chapterSlug)}?include=details`);
    var chapter = payload?.data?.chapter;
    if (!chapter) throw providerError(`Comizy: the API sent no chapter for "${chapterId}"`, {
      kind: "not-found",
      provider: "Comizy"
    });
    var urls = (Array.isArray(chapter.images) ? chapter.images : []).map(image => absoluteUrl(typeof image === "string" ? image : void 0, this.baseUrl)).filter(url => Boolean(url));
    if (urls.length === 0) throw providerError("Comizy: chapter has no pages", {
      kind: "not-found",
      provider: "Comizy"
    });
    var headerForImage = refererHeaders(this.baseUrl);
    return urls.map((img, index) => ({
      page: index + 1,
      img,
      headerForImage
    }));
  };
  /** The JSON API on the `api.` subdomain of the site's base URL. */
  get apiUrl() {
    return this.baseUrl.replace(/^(https?:\/\/)/, "$1api.");
  }
  /** GET a path of the JSON API; failures carry the API's own error message. */
  async api(path) {
    try {
      var {
        data
      } = await this.ctx.axios.get(`${this.apiUrl}${path}`, {
        headers: {
          Accept: "application/json"
        }
      });
      var payload = parseJson(data);
      if (payload === null || typeof payload !== "object") throw providerError("Comizy: the API answered with something other than JSON", {
        kind: "parse",
        provider: "Comizy"
      });
      return payload;
    } catch (err) {
      if (isProviderError(err)) throw err;
      var response = err.response;
      var reason = typeof response?.data?.message === "string" ? response.data.message : err?.message ?? String(err);
      throw providerError(`Comizy: ${reason}${response?.status ? ` (${response.status})` : ""}`, {
        provider: "Comizy",
        cause: err
      });
    }
  }
  /** The fields search and info share. */
  toResult(source) {
    var id = source.slug?.trim() ?? "";
    var title = source.name?.trim() ?? "";
    var result = {
      id,
      title
    };
    var altTitles = altTitlesOf(source, title);
    if (altTitles) result.altTitles = altTitles;
    var image = absoluteUrl(source.cover, this.baseUrl);
    if (image) result.image = image;
    var url = absoluteUrl(source.url, this.baseUrl) ?? (id ? `${this.baseUrl}/${id}` : void 0);
    if (url) result.url = url;
    var description = summaryText(source.summary);
    if (description) result.description = description;
    var status = toMediaStatus(source.status);
    if (status) result.status = status;
    var release = source.release_date?.trim();
    if (release) result.releaseDate = /^\d{4}$/.test(release) ? Number(release) : release;
    var genres = names(source.genres);
    if (genres) result.genres = genres;
    var authors = names(source.authors);
    if (authors) result.authors = authors;
    var artists = names(source.artists);
    if (artists) result.artists = artists;
    var type = source.type?.name?.trim();
    if (type) result.type = type;
    return result;
  }
};
var normalizeSlug = value => {
  var slug = value.trim().replace(/^\/+|\/+$/g, "");
  return SLUG_RE.test(slug) ? slug : void 0;
};
var parseJson = data => {
  if (typeof data === "string") {
    try {
      return JSON.parse(data);
    } catch {
      return void 0;
    }
  }
  return data;
};
var names = list => {
  var seen = /* @__PURE__ */new Set();
  var values = [];
  for (var item of list ?? []) {
    var name = item?.name?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    values.push(name);
  }
  return values.length > 0 ? values : void 0;
};
var altTitlesOf = (source, title) => {
  var seen = /* @__PURE__ */new Set([title]);
  var altTitles = [];
  for (var alt of source.alt_names ?? []) {
    var value = alt?.name?.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    altTitles.push(value);
  }
  var single = source.alt_name?.trim();
  if (single && !seen.has(single)) altTitles.push(single);
  return altTitles.length > 0 ? altTitles : void 0;
};
var HTML_HINT = /<\/?(?:a|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|span|strong|sub|sup|u|ul)(?:\s[^>]*)?\s*\/?>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i;
var summaryText = summary => {
  var text = summary?.trim();
  if (!text) return void 0;
  if (HTML_HINT.test(text)) return plainText(text);
  return text.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim() || void 0;
};
var mapChapter = (entry, titleSlug, baseUrl) => {
  var slug = entry.slug?.trim();
  if (!slug) return void 0;
  var number = parseChapterNumber(entry.name) ?? parseChapterNumber(slug);
  var chapter = {
    id: `${titleSlug}/${slug}`,
    title: chapterTitle(entry.name, number, slug)
  };
  if (number !== void 0) chapter.chapterNumber = number;
  var volume = parseVolumeNumber(entry.name) ?? parseVolumeNumber(slug);
  if (volume !== void 0) chapter.volumeNumber = volume;
  var releaseDate = toIsoDate(entry.updated_at);
  if (releaseDate) chapter.releaseDate = releaseDate;
  chapter.url = absoluteUrl(entry.url, baseUrl) ?? `${baseUrl}/${titleSlug}/${slug}`;
  return {
    chapter,
    number
  };
};
var readingOrder = (apiChapters, titleSlug, baseUrl) => {
  var seen = /* @__PURE__ */new Set();
  var newestFirst = [];
  for (var entry of apiChapters) {
    var mapped = mapChapter(entry, titleSlug, baseUrl);
    if (!mapped || seen.has(mapped.chapter.id)) continue;
    seen.add(mapped.chapter.id);
    newestFirst.push(mapped);
  }
  var ascending = newestFirst.reverse();
  var byVolume = ascending.every(item => typeof item.chapter.volumeNumber === "number");
  var previous;
  var keyed = ascending.map((item, index) => {
    var anchor = item.number ?? previous ?? Number.NEGATIVE_INFINITY;
    if (item.number !== void 0) previous = item.number;
    return {
      ...item,
      anchor,
      index
    };
  });
  keyed.sort((a, b) => {
    if (byVolume) {
      var volumes = a.chapter.volumeNumber - b.chapter.volumeNumber;
      if (volumes !== 0) return volumes;
    }
    if (a.anchor !== b.anchor) return a.anchor < b.anchor ? -1 : 1;
    return a.index - b.index;
  });
  return keyed.map(item => item.chapter);
};
function createComizy(ctx, customBaseURL) {
  return new Comizy(ctx, customBaseURL);
}