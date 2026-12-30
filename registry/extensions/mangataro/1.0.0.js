"use strict";

var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
// If the importer is in node compatibility mode or this is not an ESM
// file that has been converted to a CommonJS file using a Babel-
// compatible transform (i.e. "__esModule" has not been set), then set
// "default" to the CommonJS "module.exports" for node compatibility.
isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
  value: mod,
  enumerable: true
}) : target, mod));
var __toCommonJS = mod => __copyProps(__defProp({}, "__esModule", {
  value: true
}), mod);

// src/providers/manga/mangataro.ts
var mangataro_exports = {};
__export(mangataro_exports, {
  MangaTaro: () => MangaTaro,
  createMangaTaro: () => createMangaTaro
});
module.exports = __toCommonJS(mangataro_exports);
var import_cheerio2 = require("cheerio");
var import_crypto_js = __toESM(require("crypto-js"));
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
function sortChaptersForReading(chapters) {
  if (!chapters.every(chapter => typeof chapter.chapterNumber === "number")) return [...chapters];
  var byVolume = chapters.every(chapter => typeof chapter.volumeNumber === "number");
  var time = chapter => {
    var value = chapter.releaseDate ? Date.parse(chapter.releaseDate) : NaN;
    return Number.isNaN(value) ? Number.MAX_SAFE_INTEGER : value;
  };
  return chapters.map((chapter, index) => ({
    chapter,
    index
  })).sort((a, b) => (byVolume ? a.chapter.volumeNumber - b.chapter.volumeNumber : 0) || a.chapter.chapterNumber - b.chapter.chapterNumber || time(a.chapter) - time(b.chapter) || a.index - b.index).map(_ref => {
    var {
      chapter
    } = _ref;
    return chapter;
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
function toMediaStatus(text) {
  var normalized = text?.trim().toLowerCase();
  if (!normalized) return void 0;
  return STATUS_WORDS.find(_ref2 => {
    var [, words] = _ref2;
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
var plainText = html => {
  if (!html) return void 0;
  var text = (0, import_cheerio.load)(html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n\n"), null, false).root().text().split("\n").map(line => line.replace(/\s+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || void 0;
};
var chapterTitle = (name, chapterNumber, fallback) => name?.replace(/\s+/g, " ").trim() || (chapterNumber !== void 0 ? `Chapter ${chapterNumber}` : fallback);

// src/providers/manga/mangataro.ts
var SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;
var CHAPTER_ID_RE = /^[1-9]\d{0,12}$/;
var MANGA_ID_RE = /^\d{1,15}$/;
var QUERY_MAX = 200;
var CHAPTERS_PER_REQUEST = 500;
var MAX_CHAPTER_REQUESTS = 40;
var MangaTaro = class extends import_models2.MangaParser {
  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor() {
    var ctx = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : (0, import_create_provider_context.createProviderContext)();
    var customBaseURL = arguments.length > 1 ? arguments[1] : undefined;
    super();
    this.ctx = ctx;
    this.baseUrl = ctx.createCustomBaseUrl("https://mangataro.org", customBaseURL).replace(/\/+$/, "");
  }
  ctx;
  name = "MangaTaro";
  baseUrl = "https://mangataro.org";
  logo = "https://mangataro.org/content/themes/mangapeak/assets/img/favicon.png";
  classPath = "MANGA.MangaTaro";
  capabilities = {};
  /**
   * @param query search text
   * @param page page number (default: 1); the site's search answers at most 20 titles and does not
   * page, so every page is the same single page of results
   */
  search = (() => {
    var _this = this;
    return async function (query) {
      var page = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : 1;
      var currentPage = Math.max(1, Math.floor(page) || 1);
      var text = query.trim().slice(0, QUERY_MAX);
      if (!text) return emptySearch(currentPage);
      var payload = await _this.api("post", "/wp-json/manga/v1/search", {
        query: text
      });
      if (!Array.isArray(payload)) throw providerError("MangaTaro: the API answered with something other than a result list", {
        kind: "parse",
        provider: "MangaTaro"
      });
      var results = payload.filter(item => Boolean(item && typeof item === "object")).map(item => _this.searchResult(item)).filter(result => result !== void 0);
      return {
        currentPage,
        hasNextPage: false,
        results
      };
    };
  })();
  /** @param mangaId title slug from `search` (`solo-leveling`) */
  fetchMangaInfo = async mangaId => {
    var slug = normalizeSlug(mangaId);
    if (!slug) throw providerError(`MangaTaro: invalid manga id "${mangaId}"`, {
      kind: "not-found",
      provider: "MangaTaro"
    });
    var html = await this.page(slug);
    var $ = (0, import_cheerio2.load)(html);
    var h1 = $("h1").first();
    var header = h1.parent();
    var title = clean(h1.text());
    var postId = clean($("body").attr("data-manga-id"));
    if (!title) throw providerError(`MangaTaro: the page for "${mangaId}" has no title`, {
      kind: "parse",
      provider: "MangaTaro"
    });
    if (!postId || !MANGA_ID_RE.test(postId)) throw providerError(`MangaTaro: the page for "${mangaId}" has no manga id`, {
      kind: "parse",
      provider: "MangaTaro"
    });
    var info = {
      id: slug,
      title,
      url: `${this.baseUrl}/manga/${slug}`
    };
    var altTitles = altTitlesOf(splitAltTitles(h1.next("p").text()), title);
    if (altTitles) info.altTitles = altTitles;
    var image = absoluteUrl(clean($('meta[property="og:image"]').attr("content")), this.baseUrl);
    if (image) info.image = image;
    var description = plainText($("#description-content-tab, .description-content-tab").first().html());
    if (description) info.description = description;
    var badges = header.find("span.inline-flex").map((_, el) => clean($(el).text()) ?? "").get().filter(Boolean);
    var typeText = badges[0];
    var statusText;
    var year;
    for (var badge of badges.slice(1)) {
      if (year === void 0 && /^\d{4}$/.test(badge)) year = Number(badge);else if (statusText === void 0 && toMediaStatus(badge)) statusText = badge;
    }
    if (typeText) info.type = typeText.toLowerCase();
    var status = toMediaStatus(statusText);
    if (status) info.status = status;
    if (year !== void 0) info.releaseDate = year;
    var authorLabel = $("div.text-xs.text-neutral-400").filter((_, el) => /^author/i.test(clean($(el).text()) ?? "")).first();
    var authors = uniqueNames(clean(authorLabel.prev().text())?.split(",") ?? []);
    if (authors) info.authors = authors;
    var typeTag = typeText?.toLowerCase();
    var genres = uniqueStrings(header.find('a[href*="/tag/"]').map((_, el) => clean($(el).text()) ?? "").get()).filter(genre => genre.toLowerCase() !== typeTag);
    if (genres.length > 0) info.genres = genres;
    info.chapters = await this.fetchChapterList(postId, slug);
    return info;
  };
  /** @param chapterId chapter id from `fetchMangaInfo` (`9069`) */
  fetchChapterPages = async chapterId => {
    var id = chapterId.trim();
    if (!CHAPTER_ID_RE.test(id)) throw providerError(`MangaTaro: invalid chapter id "${chapterId}"`, {
      kind: "not-found",
      provider: "MangaTaro"
    });
    var payload = await this.api("get", `/auth/chapter-content?chapter_id=${id}`);
    if (payload.success === false) throw providerError(`MangaTaro: ${messageOf(payload.message) ?? "the API sent no chapter"}`, {
      kind: "not-found",
      provider: "MangaTaro"
    });
    if (payload.chapter_type === "text") throw providerError(`MangaTaro: chapter "${id}" is a text chapter and has no page images`, {
      kind: "not-found",
      provider: "MangaTaro"
    });
    var images = Array.isArray(payload.images) ? payload.images : [];
    var urls = images.map(image => absoluteUrl(typeof image === "string" ? image : void 0, this.baseUrl)).filter(url => Boolean(url));
    if (urls.length === 0) throw providerError(`MangaTaro: chapter "${id}" has no page images`, {
      kind: "not-found",
      provider: "MangaTaro"
    });
    return urls.map((img, index) => ({
      page: index + 1,
      img
    }));
  };
  /** A search item as a result; undefined when the API sends no usable slug or title. */
  searchResult(item) {
    var id = clean(item.slug);
    var title = clean(item.title);
    if (!id || !title || !SLUG_RE.test(id)) return void 0;
    var result = {
      id,
      title
    };
    var altTitles = altTitlesOf(stringList(item.alt_titles), title);
    if (altTitles) result.altTitles = altTitles;
    var image = absoluteUrl(clean(item.thumbnail), this.baseUrl);
    if (image) result.image = image;
    result.url = absoluteUrl(clean(item.permalink), this.baseUrl) ?? `${this.baseUrl}/manga/${id}`;
    var description = summaryText(clean(item.description));
    if (description) result.description = description;
    var status = toMediaStatus(clean(item.status));
    if (status) result.status = status;
    var authors = uniqueNames(stringList(item.authors));
    if (authors) result.authors = authors;
    var type = clean(item.type)?.toLowerCase();
    if (type) result.type = type;
    return result;
  }
  /** Every chapter of a title from the paged chapter-list API, in reading order. */
  async fetchChapterList(postId, slug) {
    var rows = [];
    var offset = 0;
    var serverTime;
    for (var request = 0; request < MAX_CHAPTER_REQUESTS; request++) {
      var payload = void 0;
      try {
        payload = await this.chaptersPage(postId, offset, serverTime);
      } catch (err) {
        var retryTime = request === 0 && serverTime === void 0 ? serverTimeFrom(err) : void 0;
        if (retryTime === void 0) throw err;
        serverTime = retryTime;
        payload = await this.chaptersPage(postId, offset, serverTime);
      }
      var page = Array.isArray(payload.chapters) ? payload.chapters : void 0;
      if (!page) throw providerError(`MangaTaro: the API sent no chapter list for "${slug}"`, {
        kind: "parse",
        provider: "MangaTaro"
      });
      rows.push(...page);
      offset += page.length;
      if (!payload.has_more || page.length === 0) break;
    }
    var seen = /* @__PURE__ */new Set();
    var chapters = [];
    for (var entry of rows) {
      var chapter = mapChapter(entry, this.baseUrl);
      if (!chapter || seen.has(chapter.id)) continue;
      seen.add(chapter.id);
      chapters.push(chapter);
    }
    return sortChaptersForReading(chapters);
  }
  /** One page of a title's chapters, oldest first. */
  async chaptersPage(postId, offset, timestamp) {
    var ts = timestamp ?? Math.floor(Date.now() / 1e3);
    var token = chapterToken(ts);
    var payload = await this.api("get", `/auth/manga-chapters?manga_id=${postId}&offset=${offset}&limit=${CHAPTERS_PER_REQUEST}&order=ASC&_t=${token}&_ts=${ts}`);
    if (payload.success === false) throw providerError(`MangaTaro: ${messageOf(payload.message) ?? "the API refused the chapter list"}`, {
      kind: "parse",
      provider: "MangaTaro"
    });
    return payload;
  }
  /** GET a title's HTML page; an unknown slug is a not-found. */
  async page(slug) {
    var data;
    try {
      var response = await this.ctx.axios.get(`${this.baseUrl}/manga/${encodeURIComponent(slug)}`, {
        headers: {
          Accept: "text/html,application/xhtml+xml"
        }
      });
      data = response?.data;
    } catch (err) {
      if (isProviderError(err)) throw err;
      if (errorStatus(err) === 404) throw providerError(`MangaTaro: manga "${slug}" not found (404)`, {
        provider: "MangaTaro",
        cause: err
      });
      throw siteError(err);
    }
    if (typeof data !== "string" || !data.trim()) throw providerError(`MangaTaro: the site sent an empty page for "${slug}"`, {
      kind: "parse",
      provider: "MangaTaro"
    });
    return data;
  }
  /** GET or POST a JSON endpoint; failures carry the API's own error message. */
  async api(method, path, body) {
    var data;
    try {
      var url = `${this.baseUrl}${path}`;
      var response = method === "post" ? await this.ctx.axios.post(url, body, {
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json"
        }
      }) : await this.ctx.axios.get(url, {
        headers: {
          Accept: "application/json"
        }
      });
      data = response?.data;
    } catch (err) {
      if (isProviderError(err)) throw err;
      throw siteError(err);
    }
    var payload = parseJson(data);
    if (payload === null || typeof payload !== "object") throw providerError("MangaTaro: the API answered with something other than JSON", {
      kind: "parse",
      provider: "MangaTaro"
    });
    return payload;
  }
};
var chapterToken = timestamp => {
  var hour = new Date(timestamp * 1e3).toISOString().slice(0, 13).replace(/[-T:]/g, "");
  return import_crypto_js.default.MD5(`${timestamp}mng_ch_${hour}`).toString().slice(0, 16);
};
var serverTimeFrom = error => {
  if (!isProviderError(error) || errorStatus(error) !== 403) return void 0;
  var response = error.cause?.response;
  var headers = response?.headers;
  if (!headers || typeof headers !== "object") return void 0;
  var getter = headers.get;
  var raw = typeof getter === "function" ? getter.call(headers, "date") : headers.date ?? headers.Date;
  var date = Array.isArray(raw) ? raw[0] : raw;
  var time = typeof date === "string" ? Date.parse(date) : NaN;
  return Number.isNaN(time) ? void 0 : Math.floor(time / 1e3);
};
var siteError = error => {
  var status = errorStatus(error);
  var body = error?.response?.data;
  var message = body && typeof body === "object" && typeof body.message === "string" ? body.message : error?.message ?? String(error);
  return providerError(`MangaTaro: ${message}${status !== void 0 ? ` (${status})` : ""}`, {
    provider: "MangaTaro",
    cause: error
  });
};
var clean = value => {
  var text = typeof value === "string" || typeof value === "number" ? String(value) : "";
  var collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed || void 0;
};
var stringList = value => {
  if (!Array.isArray(value)) return [];
  return value.filter(item => typeof item === "string");
};
var messageOf = value => {
  var text = clean(value);
  return text || void 0;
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
var splitAltTitles = value => (value ?? "").split(/\s+\/\s+/);
var altTitlesOf = (values, title) => {
  var seen = /* @__PURE__ */new Set([title.toLowerCase()]);
  var altTitles = [];
  for (var value of values) {
    var alt = clean(value);
    if (!alt || seen.has(alt.toLowerCase())) continue;
    seen.add(alt.toLowerCase());
    altTitles.push(alt);
  }
  return altTitles.length > 0 ? altTitles : void 0;
};
var uniqueNames = values => {
  var names = uniqueStrings(values);
  return names.length > 0 ? names : void 0;
};
var uniqueStrings = values => {
  var seen = /* @__PURE__ */new Set();
  var list = [];
  for (var value of values) {
    var text = clean(value);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    list.push(text);
  }
  return list;
};
var HTML_HINT = /<\/?(?:a|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|span|strong|sub|sup|u|ul)(?:\s[^>]*)?\s*\/?>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i;
var summaryText = summary => {
  var text = summary?.trim();
  if (!text) return void 0;
  if (HTML_HINT.test(text)) return plainText(text);
  return text.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim() || void 0;
};
var mapChapter = (entry, baseUrl) => {
  var id = clean(entry.id);
  if (!id || !CHAPTER_ID_RE.test(id)) return void 0;
  var label = clean(entry.chapter);
  var siteTitle = clean(entry.title);
  var number = parseChapterNumber(label) ?? parseChapterNumber(siteTitle);
  var name = siteTitle && !/^n\/a$/i.test(siteTitle) ? siteTitle : void 0;
  var chapter = {
    id,
    title: chapterTitle(name, number, label ? `Chapter ${label}` : "Chapter")
  };
  if (number !== void 0) chapter.chapterNumber = number;
  var volume = parseVolumeNumber(label) ?? parseVolumeNumber(siteTitle);
  if (volume !== void 0) chapter.volumeNumber = volume;
  var language = clean(entry.language)?.toLowerCase();
  if (language) chapter.language = language;
  var scanlator = clean(entry.group_name);
  if (scanlator) chapter.scanlator = scanlator;
  var url = absoluteUrl(clean(entry.url), baseUrl);
  if (url) chapter.url = url;
  return chapter;
};
function createMangaTaro(ctx, customBaseURL) {
  return new MangaTaro(ctx, customBaseURL);
}