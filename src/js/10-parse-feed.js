// Reading a feed into stories (parseFeed): RSS, Atom and news sitemaps, pictures, lengths, publisher tags,
// English-only Google News topics, the newest 80 entries.

const txt = n => n ? n.textContent.trim() : "";
const lc = n => n.nodeName.toLowerCase();
const kids = (el, name) => el ? [...el.children].filter(c => lc(c) === name) : [];
const kid = (el, name) => kids(el, name)[0];
const deep = (el, name) => el ? [...el.getElementsByTagName("*")].filter(c => lc(c) === name) : [];
const attr = (el, a) => el ? el.getAttribute(a) : null;
const safeUrl = u => { try{ const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; }catch{ return null; } };
function htmlToText(h){
  if (!h) return "";
  if (!/[<&]/.test(h)) return h.replace(/\s+/g, " ").trim();
  const d = new DOMParser().parseFromString(h, "text/html");
  return (d.body ? d.body.textContent : "").replace(/\s+/g, " ").trim();
}
function firstImg(h){
  if (!h) return null;
  const m = h.match(/<img[^>]+src=["']([^"']+)["']/i);
  return m ? m[1].replace(/&amp;/g, "&") : null;
}
function ytId(u){
  try{
    const x = new URL(u);
    if (x.hostname.endsWith("youtube.com")){
      if (x.searchParams.get("v")) return x.searchParams.get("v");
      const m = x.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})/); if (m) return m[1];
    }
    if (x.hostname === "youtu.be") return x.pathname.slice(1, 12) || null;
  }catch{}
  return null;
}
// Social posts (Bluesky, Mastodon) come without titles: use the opening words of the post
function postTitle(text){
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const first = t.split(/(?<=[.!?])\s/)[0];
  const pick = first.length >= 20 && first.length <= 140 ? first : t;
  return pick.length > 120 ? pick.slice(0, 117).replace(/\s+\S*$/, "") + "…" : pick;
}
// The publisher's own tags for a story (RSS <category>, Atom <category term/label>): names and subjects for
// Trending ("Rachel Reeves", "Autumn Budget", "bird flu"). Sections, site furniture and everyday words are left out.
const TAG_GENERIC = new Set(("news uk world us sport sports latest featured feature top stories top story home homepage uncategorized uncategorised " +
  "video videos podcast podcasts opinion analysis comment lifestyle culture business politics tech technology science health entertainment " +
  "breaking breaking news live blog liveblog article articles blog post posts general misc other more editors picks editor's picks trending " +
  "popular must read reviews review features columns column interview interviews gallery photos newsletter sponsored partner content promoted " +
  "deals shopping how to guide guides explainer explainers premium free subscriber only").split(" ").concat(["top stories", "editors picks", "must read", "how to", "breaking news", "editor's picks", "partner content", "subscriber only"]));
function cleanTags(list){
  const out = [];
  for (let g of list){
    g = String(g || "").replace(/\s+/g, " ").trim();
    if (g.length < 3 || g.length > 40 || /^https?:|^\d+$|[<>{}=]/.test(g) || g.split(" ").length > 4) continue;
    const k = g.toLowerCase();
    if (TAG_GENERIC.has(k) || INTERESTS.some(([n]) => n.toLowerCase() === k) || (!k.includes(" ") && (EN_WORDS.has(k) || TREND_STOP.has(k)))) continue;
    if (!out.some(x => x.toLowerCase() === k)) out.push(g);
    if (out.length >= 6) break;
  }
  return out;
}
// Google News "site:" feeds, and the " - Publisher" ending its headlines carry
const isGNSiteFeed = f => !!(f && /news\.google\.com/.test(f.url || "") && /site%3A|site:/i.test(f.url || ""));
const gnTail = t => { const c = String(t || "").replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, ""); return c.length >= 12 ? c : t; };
function withTags(it, list){ const t = cleanTags(list); if (t.length) it.tags = t; return it; }
function makeItem(feed, o){
  let link = safeUrl(o.link) || "";
  const videoId = o.videoId || ytId(link);
  // YouTube's own feed links Shorts as /shorts/ID, the API as /watch?v=ID: one address for both,
  // so the same video never appears twice, and remember that it's a Short
  const short = !!(o.short || /youtube\.com\/shorts\//.test(link)) || undefined;
  if (videoId && /(^|\.)youtube\.com$|youtu\.be$/.test((() => { try{ return new URL(link).hostname; }catch{ return ""; } })())) link = "https://www.youtube.com/watch?v=" + videoId;
  return {
    id: feed.id + "|" + (link || o.title),
    feedId: feed.id,
    title: o.title || postTitle(o.summary || htmlToText(o.html || "")) || "Untitled",
    link,
    date: o.date || 0,
    summary: (o.summary || "").slice(0, 500),
    image: videoId ? `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg` : safeUrl(o.image),
    videoId: videoId || null,
    audio: o.audio || undefined,
    audioUrl: safeUrl(o.audioUrl || "") || undefined,
    dur: o.dur > 0 ? Math.round(o.dur) : undefined,
    short,
    // The whole article, when the feed includes it (kept out of the saved list; see stashArticles)
    _full: o.html && htmlToText(o.html).length >= 500 ? o.html : undefined
  };
}
// itunes:duration is "3600", "60:00" or "1:00:00"
function hmsSeconds(t){
  t = (t || "").trim(); if (!t) return 0;
  if (/^\d+$/.test(t)) return +t;
  const p = t.split(":").map(Number); if (p.some(isNaN)) return 0;
  return p.reduce((a, b) => a * 60 + b, 0);
}
function rssItem(e, feed){
  const desc = txt(kid(e, "description")), content = txt(kid(e, "content:encoded"));
  const guid = kid(e, "guid");
  const link = txt(kid(e, "link")) || (guid && attr(guid, "ispermalink") !== "false" ? txt(guid) : "");
  // Feeds often list several sizes of the same image: take the widest one
  const isImg = m => /image/.test(attr(m,"medium") || attr(m,"type") || "") || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(attr(m,"url") || "") || lc(m) === "media:thumbnail";
  const cands = [...deep(e, "media:content"), ...deep(e, "media:thumbnail")].filter(m => attr(m, "url") && isImg(m))
    .sort((x, y) => (+attr(y, "width") || 0) - (+attr(x, "width") || 0));
  const encl = kids(e, "enclosure").find(x => /^image/.test(attr(x, "type") || ""));
  const audioEnc = kids(e, "enclosure").find(x => /^audio/.test(attr(x, "type") || ""));
  const audio = !!audioEnc;
  const image = attr(cands[0], "url") || attr(encl, "url") || attr(kid(e, "itunes:image"), "href") || firstImg(content) || firstImg(desc);
  return makeItem(feed, {
    audio, audioUrl: attr(audioEnc, "url"), dur: hmsSeconds(txt(kid(e, "itunes:duration"))),
    html: content.length > desc.length ? content : desc,
    title: htmlToText(txt(kid(e, "title"))),
    link,
    date: Date.parse(txt(kid(e, "pubdate")) || txt(kid(e, "dc:date"))) || 0,
    summary: htmlToText(desc || content),
    image
  });
}
function atomItem(e, feed){
  const links = kids(e, "link");
  const l = links.find(x => (attr(x, "rel") || "alternate") === "alternate") || links[0];
  const vid = txt(kid(e, "yt:videoid"));
  const group = kid(e, "media:group");
  const content = txt(kid(e, "content")), summary = txt(kid(e, "summary"));
  const href = attr(l, "href") || "";
  if (/reddit\.com\/r\//.test(href)){
    // Reddit's feed only carries a 140px thumbnail; image posts link the full picture as "[link]"
    const full = (content.match(/href="(https:\/\/i\.redd\.it\/[\w.-]+\.(?:jpe?g|png|gif|webp))"/i) || [])[1];
    const text = htmlToText(content.replace(/<table[\s\S]*?<\/table>/i, m => /class="md"/.test(m) ? m : ""))
      .replace(/submitted by\s*\/u\/\S+/i, "").replace(/\[(link|comments)\]/g, "").replace(/\s+/g, " ").trim();
    return makeItem(feed, {
      title: htmlToText(txt(kid(e, "title"))), link: href,
      date: Date.parse(txt(kid(e, "published")) || txt(kid(e, "updated"))) || 0,
      summary: text, image: full || attr(deep(e, "media:thumbnail")[0], "url") || firstImg(content)
    });
  }
  return makeItem(feed, {
    html: vid ? "" : (content.length > summary.length ? content : summary),
    title: htmlToText(txt(kid(e, "title"))),
    link: attr(l, "href"),
    date: Date.parse(txt(kid(e, "published")) || txt(kid(e, "updated"))) || 0,
    summary: group ? txt(kid(group, "media:description")) : htmlToText(summary || content),
    image: attr(deep(e, "media:thumbnail")[0], "url") || firstImg(content) || firstImg(summary),
    videoId: vid || null
  });
}
// How often a feed asks to be checked, in minutes: RSS <ttl>, or <sy:updatePeriod>/<sy:updateFrequency>
function feedHintMinutes(root){
  const ttl = parseInt(txt(deep(root, "ttl")[0]), 10);
  if (ttl > 0) return ttl;
  const period = txt(deep(root, "sy:updateperiod")[0]).toLowerCase();
  const per = {hourly: 60, daily: 1440, weekly: 10080, monthly: 43200, yearly: 525600}[period];
  if (per){ const freq = parseInt(txt(deep(root, "sy:updatefrequency")[0]), 10) || 1; return Math.round(per / freq); }
  return null;
}
// Is this headline English? Other scripts → no; Latin-script headlines → by their small everyday words
const EN_WORDS = new Set("the a an of to in and for on is are was with at by from as after how why what who new over into out up about it its this that be has have will says said not more than his her their after before".split(" "));
const OTHER_WORDS = new Set("de la el los las le les des du und der die das den dem ein eine het een van il di della dei gli lo por para con que una uno del al och och för på är et est sur dans pour avec nel nella sono não com uma em ao ist auf mit für zu nicht wie gegen nach bei vom zum zur aus über noch auch sich im met voor naar bij per contro dopo contra tras sobre após contre après sans très".split(" "));
function looksEnglish(title){
  const t = (title || "").replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, "");
  if (/[\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0900-\u0dff\u0e00-\u0e7f\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t)) return false;
  const words = t.toLowerCase().match(/[\p{L}']+/gu) || [];
  if (words.length < 4) return true;
  const en = words.filter(w => EN_WORDS.has(w)).length, other = words.filter(w => OTHER_WORDS.has(w)).length;
  const accents = (t.match(/[à-ÿ]/gi) || []).length / Math.max(1, t.length);
  return !(other >= 2 && other > en) && !(accents > 0.06 && en === 0);
}
// Only the newest few entries are kept, so pick them by date first and process just those
// (a 300-episode podcast feed would otherwise have every episode cleaned up and then mostly thrown away)
function newestOf(els, dateOf, n){
  if (els.length <= n) return els;
  return els.map((e, i) => [e, dateOf(e) || 0, i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).slice(0, n).map(x => x[0]);
}
function parseFeed(xml, feed){
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, "").trim(), "application/xml");
  const root = doc.documentElement;
  if (!root || doc.getElementsByTagName("parsererror").length) throw new Error("That address isn't an RSS or Atom feed");
  const rn = lc(root);
  let title = "", items = [];
  let icon = "", site = "";
  if (rn === "feed"){
    title = txt(kid(root, "title"));
    icon = txt(kid(root, "icon")) || txt(kid(root, "logo"));
    const alt = kids(root, "link").find(l => !attr(l, "rel") || attr(l, "rel") === "alternate"); site = alt ? attr(alt, "href") : "";
    items = newestOf(kids(root, "entry"), e => Date.parse(txt(kid(e, "published")) || txt(kid(e, "updated"))), KEEP_PARSE).map(e => withTags(atomItem(e, feed), kids(e, "category").map(c => attr(c, "label") || attr(c, "term"))));
  } else if (rn === "rss" || rn.endsWith("rdf")){
    const ch = deep(root, "channel")[0];
    title = txt(kid(ch, "title"));
    // The show's artwork (podcasts) or the site's logo
    const it = deep(ch, "itunes:image")[0];
    icon = (it && attr(it, "href")) || txt(kid(kid(ch, "image") || ch, "url")) || "";
    site = txt(kid(ch, "link"));
    items = newestOf(deep(root, "item"), e => Date.parse(txt(kid(e, "pubdate")) || txt(kid(e, "dc:date"))), KEEP_PARSE).map(e => withTags(rssItem(e, feed), kids(e, "category").map(txt)));
    // Bing News (a stand-in for Google News topics, 1 Dec 2026): the publisher's own link instead of Bing's click
    // address, its name after the headline (as Google's are), and Bing's picture of the story
    if (/^https?:\/\/(www\.)?bing\.com\/news\//.test(site)){
      const els = deep(root, "item");
      items.forEach((it, n) => {
        const e = els.find(x => txt(kid(x, "title")) && htmlToText(txt(kid(x, "title"))) === it.title) || els[n];
        const real = bingLink(it.link); if (real){ it.link = real; if (feed) it.id = feed.id + "|" + real; }
        const src = e ? txt(deep(e, "news:source")[0]) : ""; if (src && !it.title.endsWith(" - " + src)) it.title += " - " + src;
        const im = e ? txt(deep(e, "news:image")[0]) : ""; if (im && !it.image) it.image = safeUrl(im) || "";
      });
    }
  } else if (rn === "urlset"){
    // News sitemap: <url><loc> + <news:news> (title, date, publication) + <image:image>
    const only = ((feed && feed.url || "").match(/#only=([^&]+)/) || [])[1];
    // Big sitemaps (thousands of entries, sometimes oldest first): only the newest are needed
    const dateOf = u => { const n = deep(u, "news:news")[0]; return Date.parse(n ? txt(deep(n, "news:publication_date")[0]) : "") || Date.parse(txt(kid(u, "lastmod"))) || 0; };
    const urls = newestOf(kids(root, "url").filter(u => !only || (txt(kid(u, "loc")).match(/^https?:\/\/[^/]+(\/.*)$/) || [])[1]?.startsWith(decodeURIComponent(only))), dateOf, KEEP_PARSE);
    if (feed) feed.sitemap = true;
    const nn = urls.map(u => deep(u, "news:news")[0]).find(Boolean);
    title = nn ? txt(deep(nn, "news:name")[0]) : "";
    const first = urls.map(u => txt(kid(u, "loc"))).find(Boolean); if (first){ try{ site = new URL(first).origin; }catch{} }
    items = urls.map(u => {
      const loc = txt(kid(u, "loc")), n = deep(u, "news:news")[0], im = deep(u, "image:image")[0];
      let t = n ? txt(deep(n, "news:title")[0]) : "";
      if (!t && im) t = txt(deep(im, "image:title")[0]);
      if (!t){ const slug = (loc.split(/[?#]/)[0].replace(/\/$/, "").split("/").pop() || "").replace(/\.[a-z]+$/i, "").replace(/[-_]+/g, " ").replace(/\b\d{5,}\b/g, "").trim(); t = slug ? slug[0].toUpperCase() + slug.slice(1) : ""; }
      const d = Date.parse(n ? txt(deep(n, "news:publication_date")[0]) : "") || Date.parse(txt(kid(u, "lastmod"))) || 0;
      return makeItem(feed, {title: htmlToText(t), link: loc, date: d, image: im ? txt(deep(im, "image:loc")[0]) : "", summary: ""});
    });
  } else if (rn === "sitemapindex") throw new Error("That's a list of sitemaps, not the news sitemap itself");
  else throw new Error("That address isn't an RSS or Atom feed");
  items = items.filter(i => i.link || i.title);
  // A site followed through Google News: its headlines end " - AP News"; the publisher is already on the card,
  // so the tail goes (topic feeds keep it, since there it's the only sign of who wrote the story)
  if (isGNSiteFeed(feed)) items.forEach(i => { i.title = gnTail(i.title); });
  // A tag on most of a feed's stories is its section ("Football", "UK news"), not a subject: drop it
  if (items.length >= 4){
    const n = new Map(); items.forEach(i => (i.tags || []).forEach(g => n.set(g, (n.get(g) || 0) + 1)));
    items.forEach(i => { if (i.tags){ i.tags = i.tags.filter(g => n.get(g) <= items.length * 0.4); if (!i.tags.length) delete i.tags; } });
  }
  // Google News topics: English only (its English edition still mixes in other languages now and then)
  if (feed && /news\.google\.com/.test(feed.url || "") && !/site%3A|site:/i.test(feed.url || "")) items = items.filter(i => looksEnglish(i.title));
  // Posts with no date (Formula 1's feed) get the time they were first seen, in feed order (newest first), so
  // "How far back" doesn't hide them; a story's date never moves later once seen (mergeHistory keeps the earliest).
  // Dates in the future (a site with its clock or time zone wrong) are brought back to now.
  { const seenAt = Date.now(); items.forEach((it, n) => { if (!it.date) it.date = seenAt - n * 1000; else if (it.date > seenAt + 600000) it.date = seenAt; }); }
  items = items.sort((a, b) => b.date - a.date).slice(0, 40);
  // Social sources: posts with clearly sexual words are left out (always on, 1 Dec 2026)
  if (feed && isSocialFeed(feed)) items = items.filter(it => !adultText([it.title, it.summary].join(" ")));
  return {title: htmlToText(title), items, everyMin: feedHintMinutes(root), icon: safeUrl((icon || "").trim()) || "", site: safeUrl((site || "").trim()) || ""};
}
const KEEP_PARSE = 80;   // entries processed per feed (40 are kept; the spare allow for filtering)
// A news sitemap (the list of latest articles sites publish for search engines) counts as a feed too
const isNewsSitemap = t => /<urlset[\s>]/i.test(t.slice(0, 5000)) && /<news:news[\s>]|sitemap-news\/|<image:image[\s>]/i.test(t.slice(0, 30000));
const looksLikeFeed = t => /<(rss|feed|rdf:RDF)[\s>]/i.test(t.slice(0, 3000)) || isNewsSitemap(t);
