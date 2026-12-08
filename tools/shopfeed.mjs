// Shop feeds: turns a shop's newest listings into ordinary RSS files the app follows (published on our website).
// Run hourly by .github/workflows/shop-feeds.yml. Node 20+, no packages.
//
// Cash Converters UK (6 Dec 2026): its search page is closed to automated readers (robots.txt), but it publishes a
// product sitemap for them, newest first (products-1-sitemap.xml: product address, time, photo). For products we
// haven't seen, the product page's structured record (schema.org Product / Offer) gives the name, price and stock.
// Output: shop/cash-converters/all.xml, one file per department (from the product address), and state.json (what
// we've seen, so a product keeps the time it was first listed: the sitemap's time also changes when a price does).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

const SHOPS = [{
  id: "cash-converters", name: "Cash Converters", site: "https://www.cashconverters.co.uk",
  // The shop rebuilds its product sitemaps about once a day, newest first; the first three hold about a day of listings
  sitemaps: [1, 2, 3].map(n => `https://www.cashconverters.co.uk/products-${n}-sitemap.xml`),
}];
const UA = "YourFeed shop feeds (+https://yourfeed.appsforus.co.uk)";
const NEW_PER_RUN = Number(process.env.NEW_PER_RUN || 300);   // product pages read per run, shared fairly between departments
const KEEP = 4000, PER_FEED = 60;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = s => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// The shop's own names for its departments where the address can't give them (commas, "TV")
const DEPT_NAMES = {"phones-cameras--computers": "Phones, Cameras & Computers", "music-tv--video": "Music, TV & Video",
  "tools-motor--hardware": "Tools, Motor & Hardware", "collectables-hobbies--toys": "Collectables, Hobbies & Toys"};
const words = slug => DEPT_NAMES[slug] || slug.split("--").map(p => p.split("-").map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(" ")).join(" & ");

async function get(url, ms = 20000){
  const r = await fetch(url, {headers: {"user-agent": UA, accept: "*/*"}, redirect: "follow", signal: AbortSignal.timeout(ms)});
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}
// Newest listings from the sitemap: [{link, time, image, code, dept}]
function fromSitemap(xml, shop){
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => {
    const link = unesc((m[1].match(/<loc>([^<]+)<\/loc>/) || [])[1] || "");
    const time = Date.parse((m[1].match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1] || "") || 0;
    const image = unesc((m[1].match(/<image:loc>([^<]+)<\/image:loc>/) || [])[1] || "");
    const path = link.replace(shop.site, "").split("/").filter(Boolean);   // shop / department / … / type / code
    return {link, time, image, code: path[path.length - 1], dept: path[0] === "shop" ? path[1] : "", type: path[path.length - 2] || ""};
  }).filter(x => x.link.startsWith(shop.site + "/shop/") && x.code).sort((a, b) => b.time - a.time);
}
// The product page's own record: name, price, currency, stock, picture
function fromProductPage(html){
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    let data; try{ data = JSON.parse(m[1].trim()); }catch{ continue; }
    const all = [].concat(data, data["@graph"] || []).flat();
    const p = all.find(x => x && (x["@type"] === "Product" || [].concat(x["@type"]).includes("Product")));
    if (!p) continue;
    const offer = [].concat(p.offers || [])[0] || {};
    const img = [].concat(p.image || [])[0];
    return {
      name: String(p.name || "").trim(), price: offer.price != null ? Number(String(offer.price).replace(/[^0-9.]/g, "")) : null,
      currency: offer.priceCurrency || "GBP", inStock: !/OutOfStock|SoldOut/i.test(String(offer.availability || "")),
      image: typeof img === "string" ? img : img && img.url || "", description: String(p.description || "").replace(/\s+/g, " ").trim().slice(0, 300),
    };
  }
  const t = (html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i) || html.match(/<title>([^<]+)/i) || [])[1];
  return t ? {name: unesc(t).split(" | ")[0].trim(), price: null, currency: "GBP", inStock: true, image: "", description: ""} : null;
}
const money = (n, c) => n == null || isNaN(n) ? "" : (c === "GBP" ? "£" : c + " ") + (Number.isInteger(n) ? n : n.toFixed(2));
// The shop's names can be vague ("Valve Black", "Lenovo Purple"): add what kind of thing it is from the address
// ("handheld-console---other" → Handheld Console), leaving out words the name already has
function fullName(it){
  const name = it.name || "";
  const add = String(it.type || "").replace(/-+other$/, "").split(/-+/).filter(w => w && !new RegExp("\\b" + w, "i").test(name));
  return add.length ? `${name} (${add.map(w => w[0].toUpperCase() + w.slice(1)).join(" ")})` : name;
}
function rss(shop, title, items, self){
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(title)}</title>
<link>${esc(shop.site)}</link>
<atom:link href="${esc(self)}" rel="self" type="application/rss+xml"/>
<description>${esc(`Newest listings at ${shop.name}, made by YourFeed from the shop's own product sitemap. Prices and stock change: check the shop.`)}</description>
<ttl>60</ttl>
${items.map(it => `<item>
<title>${esc(fullName(it) + (it.price != null ? " · " + money(it.price, it.currency) : ""))}</title>
<link>${esc(it.link)}</link>
<guid isPermaLink="true">${esc(it.link)}</guid>
<pubDate>${new Date(it.first).toUTCString()}</pubDate>
<category>${esc(words(it.dept))}</category>
<description>${esc([money(it.price, it.currency), it.inStock ? "" : "Sold", it.description].filter(Boolean).join(" · "))}</description>
${it.image ? `<media:content url="${esc(it.image)}" medium="image"/>` : ""}
</item>`).join("\n")}
</channel>
</rss>
`;
}

for (const shop of SHOPS){
  const dir = `shop/${shop.id}`; mkdirSync(dir, {recursive: true});
  const statePath = `${dir}/state.json`;
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {items: {}};
  // A sitemap is sometimes slow: three tries each. If none answers, the shop is skipped for this run (the feeds
  // stay as they were and the next run tries again) instead of failing the job and emailing about it.
  const listed = [];
  for (const url of shop.sitemaps){
    let xml = null;
    for (let i = 0; i < 3 && xml == null; i++){
      try{ xml = await get(url, 60000); }catch(e){ console.log(`${shop.name}: ${url} try ${i + 1} failed (${e.message})`); if (i < 2) await sleep(15000); }
    }
    if (xml != null) listed.push(...fromSitemap(xml, shop));
  }
  if (!listed.length){ console.log(`::warning::${shop.name}: the shop's sitemaps didn't answer; skipped this run`); continue; }
  listed.sort((a, b) => b.time - a.time);
  console.log(`${shop.name}: ${listed.length} in the newest sitemap, ${Object.keys(state.items).length} known`);
  let read = 0, failed = 0;
  for (const x of listed){ const known = state.items[x.code]; if (known && x.time > (known.seen || 0)) known.seen = x.time; }
  // New products, newest first within each department, taken in turns so a busy department (jewellery) can't
  // use up the run and leave Gaming with nothing
  const queues = {};
  for (const x of listed) if (!state.items[x.code] && x.dept) (queues[x.dept] ||= []).push(x);
  const turn = [];
  for (let i = 0, more = true; more && turn.length < NEW_PER_RUN; i++){
    more = false;
    for (const q of Object.values(queues)) if (q[i]){ more = true; if (turn.length < NEW_PER_RUN) turn.push(q[i]); }
  }
  console.log(`  waiting to be read: ${Object.entries(queues).map(([d, q]) => `${d} ${q.length}`).join(", ")}`);
  for (const x of turn){
    read++;
    try{
      const p = fromProductPage(await get(x.link));
      if (p && p.name) state.items[x.code] = {...p, image: p.image || x.image, link: x.link, dept: x.dept, type: x.type, first: x.time || Date.now(), seen: x.time};
      else failed++;
    }catch(e){ failed++; console.log("  skipped:", e.message); }
    await sleep(600);
  }
  // Keep the newest; a product that has left the sitemap is still listed until it ages out
  const all = Object.entries(state.items).sort((a, b) => b[1].first - a[1].first).slice(0, KEEP);
  state.items = Object.fromEntries(all);
  writeFileSync(statePath, JSON.stringify(state));
  const items = all.map(([, it]) => it);
  const base = `https://yourfeed.appsforus.co.uk/${dir}`;
  writeFileSync(`${dir}/all.xml`, rss(shop, `${shop.name}: newest listings`, items.slice(0, PER_FEED), `${base}/all.xml`));
  const depts = [...new Set(items.map(it => it.dept).filter(Boolean))];
  for (const d of depts) writeFileSync(`${dir}/${d}.xml`, rss(shop, `${shop.name}: ${words(d)}`, items.filter(it => it.dept === d).slice(0, PER_FEED), `${base}/${d}.xml`));
  writeFileSync(`${dir}/index.json`, JSON.stringify({shop: shop.name, updated: new Date().toISOString(), feeds: [{name: "Newest listings", file: "all.xml"}, ...depts.map(d => ({name: words(d), file: d + ".xml"}))]}, null, 1));
  console.log(`  read ${read} new product pages (${failed} without details); feeds: all + ${depts.length} departments`);
}
