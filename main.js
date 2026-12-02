// 麻豆视频站源 · 1.0.0
// 苹果 CMS 模板：三域名同库，主线路 www.94jd.me，备选 www.91fc.me / www.91gc.me
const SITES = [
  "https://www.94jd.me",
  "https://www.91fc.me",
  "https://www.91gc.me",
];
const userAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36";
const channel = "麻豆视频";
const numericIdPattern = /^[1-9][0-9]{0,17}$/;
const playHrefPattern = /\/index\.php\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html/i;

function text(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function htmlUnescape(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(value).replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (entity, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return Object.prototype.hasOwnProperty.call(named, body) ? named[body] : entity;
  });
}

function stripTags(value) {
  return htmlUnescape(String(value || "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value, limit) {
  const chars = Array.from(text(value));
  return chars.length <= limit ? chars.join("") : chars.slice(0, limit).join("") + "...";
}

function parseInteger(value) {
  return /^[+-]?\d+$/.test(text(value)) ? parseInt(value, 10) : NaN;
}

function pathEscape(value) {
  return encodeURIComponent(text(value))
    .replace(/[!'()*]/g, (ch) => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
}

function siteIndex() {
  let value = 0;
  try {
    value = parseInt(host.loadState("madouSite") || "0", 10) || 0;
  } catch (error) {
    value = 0;
  }
  return value >= 0 && value < SITES.length ? value : 0;
}

function setSiteIndex(index) {
  try {
    host.saveState("madouSite", String(index));
  } catch (error) {}
}

function rotateSite() {
  const next = (siteIndex() + 1) % SITES.length;
  setSiteIndex(next);
  return next;
}

function fetchText(path, referer) {
  const start = siteIndex();
  let lastError = "";
  for (let retry = 0; retry < SITES.length; retry++) {
    const index = (start + retry) % SITES.length;
    const base = SITES[index];
    try {
      const response = host.fetchText({
        url: base + path,
        referer: referer || base + "/",
        userAgent: userAgent,
      });
      const body = text(response.body);
      if (!body) {
        lastError = "页面内容为空";
        continue;
      }
      if (/<title[^>]*>[\s\S]*?(?:访问验证| Just a moment|验证页面)/i.test(body)) {
        lastError = "站点验证页面";
        continue;
      }
      if (index !== start) setSiteIndex(index);
      return { body: body, base: base, url: base + path };
    } catch (error) {
      lastError = String((error && error.message) || error);
    }
  }
  throw new Error("麻豆视频站点请求失败" + (lastError ? "（" + lastError + "）" : ""));
}

function coverAddress(value, base) {
  const raw = htmlUnescape(text(value)).replace(/\\\//g, "/");
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw.replace(/^http:\/\//i, "https://");
  if (raw.indexOf("//") === 0) return "https:" + raw;
  if (raw.charAt(0) === "/") return base + raw;
  return base + "/" + raw;
}

function validCategory(category) {
  const value = text(category);
  return value === "" || (value.length <= 6 && numericIdPattern.test(value));
}

function categories() {
  const { body, base } = fetchText("/");
  const items = [];
  const seen = {};
  const re = /href=["'](?:https?:\/\/[^"']*)?\/index\.php\/vod\/type\/id\/(\d+)\.html["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    const id = match[1];
    const name = stripTags(match[2]);
    if (!numericIdPattern.test(id) || !name || seen[id] || name.length > 48) continue;
    seen[id] = true;
    items.push({ id: id, name: name });
  }
  if (items.length === 0) {
    throw new Error("麻豆视频未返回有效分类");
  }
  void base;
  return items;
}

function parseCards(body, base) {
  const items = [];
  const seen = {};
  // 首页/分类页卡片指向 play 链接，搜索页卡片指向 detail 链接，两种都要兼容
  const re = /<a\s+class=["']item-link["']\s+href=["']([^"']*\/index\.php\/vod\/(?:play\/id\/(\d+)\/sid\/\d+\/nid\/\d+|detail\/id\/(\d+))\.html)["'][^>]*title=["']([^"']*)["'][^>]*>\s*<img[^>]*src=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    const id = match[2] || match[3];
    const title = stripTags(match[4]);
    if (!numericIdPattern.test(id) || !title || seen[id]) continue;
    seen[id] = true;
    const cover = coverAddress(match[5], base);
    items.push({
      id: host.dramaId(id),
      source: host.source,
      sourceId: id,
      title: truncate(title, 512),
      name: truncate(title, 512),
      cover: cover,
      coverUrl: cover,
      channelName: channel,
      totalEpisode: 0,
      episodeCount: 0,
    });
    if (items.length >= 500) break;
  }
  return items;
}

function pageCount(body, prefix) {
  let max = 1;
  const re = new RegExp(prefix + "/page/(\\d+)", "gi");
  let match;
  while ((match = re.exec(body)) !== null) {
    const value = parseInteger(match[1]);
    if (value > max && value < 100000) max = value;
  }
  return max;
}

function catalogAddress(page, category) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  if (!validCategory(category)) throw new Error("麻豆视频分类无效");
  if (category === "") {
    return page <= 1 ? "/" : "/index.php/vod/type/id/1/page/" + page + ".html";
  }
  return page <= 1
    ? "/index.php/vod/type/id/" + category + ".html"
    : "/index.php/vod/type/id/" + category + "/page/" + page + ".html";
}

function catalogPage(page, category) {
  const { body, base } = fetchText(catalogAddress(page, category));
  const items = parseCards(body, base);
  const pages = pageCount(body, "/index.php/vod/type/id/" + text(category));
  return { items: items, hasMore: page < pages, page: page, totalPage: pages };
}

function search(page, query) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  const keyword = text(query);
  if (!keyword) return { items: [], hasMore: false, page: 1 };
  if (keyword.length > 128) throw new Error("搜索词不能超过 128 个字符");
  const escaped = pathEscape(keyword);
  const path = page <= 1
    ? "/index.php/vod/search/wd/" + escaped + ".html"
    : "/index.php/vod/search/page/" + page + "/wd/" + escaped + ".html";
  const { body, base } = fetchText(path);
  const items = parseCards(body, base);
  const pages = pageCount(body, "/index.php/vod/search");
  return { items: items, hasMore: page < pages, page: page, totalPage: pages };
}

function detail(sourceId) {
  if (!numericIdPattern.test(text(sourceId))) throw new Error("麻豆视频影片 ID 无效");
  const path = "/index.php/vod/detail/id/" + sourceId + ".html";
  const { body, base } = fetchText(path);

  let title = "";
  const alt = body.match(/<img[^>]+class=["']img-thumbnail["'][^>]*alt=["']([^"']*)["']/i)
    || body.match(/<img[^>]+alt=["']([^"']*)["'][^>]*class=["']img-thumbnail["']/i);
  if (alt) title = stripTags(alt[1]);
  if (!title) {
    const crumb = body.match(/<li class="home">[\s\S]*?&nbsp;»&nbsp;([\s\S]*?)<\/li>/i);
    if (crumb) title = stripTags(crumb[1]).replace(/(?:在线点播|迅雷下载).*$/i, "").trim();
  }
  if (!title) title = sourceId;

  let cover = "";
  const img = body.match(/<img[^>]+class=["']img-thumbnail["'][^>]*src=["']([^"']*)["']/i)
    || body.match(/<img[^>]+src=["']([^"']*)["'][^>]*class=["']img-thumbnail["']/i);
  if (img) cover = coverAddress(img[1], base);

  let categoryName = "";
  const cat = body.match(/<li class="home">[\s\S]*?<a[^>]*\/index\.php\/vod\/type\/id\/\d+\.html["'][^>]*>([\s\S]{0,80}?)<\/a>/i);
  if (cat) categoryName = stripTags(cat[1]);

  const chapters = [];
  const seen = {};
  const re = /href=["']([^"']*\/index\.php\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html)["']/gi;
  let match;
  while ((match = re.exec(body)) !== null) {
    if (match[2] !== String(sourceId)) continue;
    const sid = parseInteger(match[3]);
    const nid = parseInteger(match[4]);
    if (!(sid >= 1) || !(nid >= 1)) continue;
    const key = sid + ":" + nid;
    if (seen[key]) continue;
    seen[key] = true;
    chapters.push({
      id: host.chapterId(sourceId, key),
      source: host.source,
      title: "正片",
      name: "正片",
      currentEpisode: nid,
      videoUrl: match[1],
      pageUrl: coverAddress(match[1], base),
      referer: base + "/",
    });
  }
  if (chapters.length === 0) {
    chapters.push({
      id: host.chapterId(sourceId, "1:1"),
      source: host.source,
      title: "正片",
      name: "正片",
      currentEpisode: 1,
      videoUrl: "/index.php/vod/play/id/" + sourceId + "/sid/1/nid/1.html",
      pageUrl: base + "/index.php/vod/play/id/" + sourceId + "/sid/1/nid/1.html",
      referer: base + "/",
    });
  }

  const drama = {
    id: host.dramaId(sourceId),
    source: host.source,
    sourceId: sourceId,
    title: truncate(title, 512),
    name: truncate(title, 512),
    cover: cover,
    coverUrl: cover,
    channelName: channel,
    categoryName: categoryName || "麻豆视频",
    totalEpisode: chapters.length,
    episodeCount: chapters.length,
  };
  return { drama: drama, chapters: chapters };
}

function readPlayerConfig(body) {
  const index = body.indexOf("player_aaaa");
  if (index < 0) throw new Error("麻豆视频播放器未返回配置");
  const tail = body.slice(index);
  const open = tail.indexOf("{");
  if (open < 0) throw new Error("麻豆视频播放器配置无效");
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = open; i < tail.length && end < 0; i++) {
    const ch = tail.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) end = i;
    }
  }
  if (end < 0) throw new Error("麻豆视频播放器配置不完整");
  let config;
  try {
    config = JSON.parse(tail.slice(open, end + 1));
  } catch (error) {
    throw new Error("麻豆视频播放器配置解析失败：" + error.message);
  }
  return config;
}

function decodeAddress(raw, encrypt) {
  let value = String(raw || "").replace(/\\\//g, "/").replace(/&amp;/gi, "&").trim();
  if (encrypt === 2) {
    try {
      value = host.utf8Decode(host.base64Decode(value));
    } catch (error) {
      throw new Error("麻豆视频播放地址解码失败");
    }
  }
  return value;
}

function resolveMedia(task) {
  const sourcePrefix = host.source + ":";
  const dramaId = text(task && task.dramaId);
  const sourceId = dramaId.indexOf(sourcePrefix) === 0 ? dramaId.slice(sourcePrefix.length).trim() : "";
  if (!numericIdPattern.test(sourceId)) throw new Error("麻豆视频播放信息无效，请刷新详情");

  let path = text(task && task.chapter && task.chapter.videoUrl);
  const match = path.match(playHrefPattern);
  if (!match) {
    path = "/index.php/vod/play/id/" + sourceId + "/sid/1/nid/1.html";
  } else {
    path = match[0];
  }

  const { body, base } = fetchText(path);
  const config = readPlayerConfig(body);
  const encrypt = config.encrypt === 2 ? 2 : 0;
  const address = decodeAddress(config.url, encrypt);
  if (!/^https?:\/\//i.test(address)) throw new Error("麻豆视频播放地址无效");
  return host.prepareWebMedia({ url: address, referer: base + "/" }, channel);
}

module.exports = {
  validCategory: validCategory,
  categories: categories,
  catalogPage: catalogPage,
  search: search,
  detail: detail,
  resolveMedia: resolveMedia,
};
