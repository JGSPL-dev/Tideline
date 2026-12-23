// Source logos: the feed's own artwork, a channel's picture, the sharpest site icon (sharpenLogos), chosen pictures,
// and letters when nothing loads.

// Logo for a slab: the sharpest image the source has (a site's touch icon before its tiny favicon); tiny images are
// refused so nothing blurry is blown up; otherwise the first letters of the name
function ogLogo(f, shape){
  const box = el("button", "og-logo " + shape); box.type = "button";
  const name = (f && f.title) || "Source";
  box.setAttribute("aria-label", name);
  const letters = () => { box.textContent = ""; const s = el("span", "og-letters", (name.replace(/^(r|bs|g)\//, "").match(/[\p{L}\p{N}]+/gu) || ["?"]).slice(0, 2).map(w => w[0]).join("").toUpperCase()); box.append(s); };
  let tries = f ? iconCandidates(f) : [];
  const touch = tries.findIndex(u => /apple-touch-icon/.test(u));
  if (touch > 0) tries = [tries[touch], ...tries.filter((_, i) => i !== touch)];
  if (!tries.length){ letters(); return box; }
  const img = el("img"); img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
  let n = 0;
  // Big tiles need big pictures: anything under 96 px is only kept if nothing sharper turns up; under 32 never
  let fallback = "";
  img.onerror = () => { n++; if (n < tries.length) img.src = tries[n]; else if (fallback){ img.onload = null; img.src = fallback; } else letters(); };
  img.onload = () => {
    const w = img.naturalWidth; if (!w || /i\.ytimg|yt3\.|ggpht|bsky|cdn\.bsky|^data:/.test(img.src)) return;
    if (w < 96){ if (w >= 32 && !fallback) fallback = img.src; img.onerror(); }
  };
  img.src = tries[0]; box.append(img);
  return box;
}
// Sharper logos for websites (app only: the phone can read the site's home page directly). Looks once a month
// for the biggest square icon the site offers: apple-touch-icon, sized <link rel=icon>, or its web app manifest.
// Where a reply came from, for resolving its relative links: the reply's address only if it's a real outside one
function replyBase(r, fallback){ try{ const u = new URL(r.url); return /^https?:$/.test(u.protocol) && !isOwnAddress(u.href) ? u.href : fallback; }catch{ return fallback; } }
function isOwnAddress(u){ try{ const h = new URL(u).hostname; return h === location.hostname || h === "localhost" || h === "127.0.0.1"; }catch{ return false; } }
async function findSiteIcon(f){
  const nq = newsQuery(f.url);
  let base = ""; try{ base = new URL(nq && nq.site ? "https://" + nq.site.split("/")[0] : (f.site || f.url)).origin; }catch{ return; }
  if (/google\./.test(base)) return;
  f.hiIconAt = Date.now();
  try{
    const r = await fetchWithTimeout(base + "/", 10000); if (!r.ok) return;
    const html = (await readCapped(r, MAX_PAGE, "That page")).slice(0, 200000);
    const found = [];
    for (const m of html.matchAll(/<link\b[^>]*>/gi)){
      const tag = m[0], rel = (tag.match(/rel=["']?([^"'>]+)/i) || [])[1] || "", href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
      if (!href) continue;
      // In the app, a reply's own address can come back as the app's (https://localhost), so "/icon.svg" on
      // analogue.co became YourFeed's own logo: resolve against the site, and never accept an address in the app
      const abs = (() => { try{ return new URL(href.replace(/&amp;/g, "&"), replyBase(r, base)).href; }catch{ return ""; } })();
      if (!/^https:/.test(abs) || isOwnAddress(abs)) continue;
      if (/apple-touch-icon/i.test(rel)) found.push({u: abs, s: +((tag.match(/sizes=["']?(\d+)/i) || [])[1]) || 180});
      else if (/(^|\s)icon(\s|$)/i.test(rel)){ const sz = +((tag.match(/sizes=["']?(\d+)/i) || [])[1]) || (/\.svg/i.test(abs) ? 512 : 0); if (sz) found.push({u: abs, s: sz}); }
      else if (/manifest/i.test(rel)){
        try{ const mr = await fetchWithTimeout(abs, 8000); if (mr.ok){ const j = JSON.parse(await readCapped(mr, 300000, "That file")); (j.icons || []).forEach(ic => { const sz = +String(ic.sizes || "").split(/[x\s]/)[0] || 0; const u = new URL(ic.src, abs).href; if (sz && /^https:/.test(u) && !/maskable/.test(ic.purpose || "")) found.push({u, s: sz}); }); } }catch{}
      }
    }
    const best = found.filter(x => x.s >= 96).sort((a, b) => Math.abs(a.s - 256) - Math.abs(b.s - 256))[0];
    if (best && best.u !== f.hiIcon){ f.hiIcon = best.u; save(); renderList(); }
  }catch{} finally { save(); }
}
function sharpenLogos(){
  if (!IS_APP) return;
  if (!store.get("yf.hiIcon2", 0)){ state.feeds.forEach(f => { if (newsQuery(f.url)) delete f.hiIconAt; }); store.set("yf.hiIcon2", 1); }
  const todo = state.feeds.filter(f => platformOf(f) === "Websites" && !f.audio && !isPrivateFeed(f) && !(newsQuery(f.url) && !newsQuery(f.url).site) && !f.logo && f.logoMode !== "letters" && Date.now() - (f.hiIconAt || 0) > 30 * 86400000);
  if (todo.length) pool(todo.slice(0, 40), 3, findSiteIcon);
}
setTimeout(sharpenLogos, 8000);
// A chosen picture: centre square, 256 × 256, stored on this device only
async function squareLogo(blob){
  const bmp = await createImageBitmap(blob);
  const side = Math.min(bmp.width, bmp.height), c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256);
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 256, 256);
  return c.toDataURL("image/jpeg", 0.88);
}
/* source icons (instead of coloured dots)
   The feed's own artwork or logo, a YouTube channel's or Bluesky account's picture, a subreddit's icon, or
   the website's favicon, all loaded straight from the publisher. Falls back to the coloured dot. */
function iconCandidates(f){
  if (f.logoMode === "letters") return [];
  if (f.logo) return [f.logo];
  if (f.hiIcon && isOwnAddress(f.hiIcon)){ delete f.hiIcon; delete f.hiIconAt; }   // picked up our own logo (see findSiteIcon)
  const out = [];
  const nq = newsQuery(f.url);
  // Websites: always the site's own tab icon (favicon) first; a feed's logo is often a wide banner
  if (platformOf(f) === "Websites" && !f.audio && !(isPrivateFeed(f) && !f.icon)){
    let base = "";
    try{ base = new URL(nq && nq.site ? "https://" + nq.site.split("/")[0] : (f.site || f.url)).origin; }catch{}
    if (f.hiIcon) out.push(f.hiIcon);
    if (base) out.push(base + "/apple-touch-icon.png", base + "/favicon.ico");
    // A publisher followed through Google News: its feed's own picture is Google News's logo, never use it
    if (f.icon && !f.iconFailed && !nq) out.push(f.icon);
    return out;
  }
  if (f.icon && !f.iconFailed) out.push(f.icon);
  if (nq && !nq.site) return out;                               // Google News topics: keep the dot (no calls to Google)
  if (isPrivateFeed(f) && !f.icon) return out;                  // nothing extra for private feeds
  if (!ytChannelOf(f.url) && !redditJsonUrl(f.url) && !/bsky\.app/.test(f.url)){
    let base = "";
    try{ base = new URL(nq && nq.site ? "https://" + nq.site.split("/")[0] : (f.site || f.url)).origin; }catch{}
    if (base) out.push(base + "/favicon.ico");
  }
  return out;
}
function srcIcon(f, size = 16){
  // Fallback: the source's first letter on its colour, the same size as a picture
  const d = el("span", "sicon letter"); d.style.width = d.style.height = size + "px"; d.style.fontSize = Math.round(size * 0.62) + "px";
  d.style.background = (f && f.color) || "var(--muted)";
  d.textContent = ((f && f.title || "?").replace(/^(r|bs|g)\//, "").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();
  d.setAttribute("aria-hidden", "true");
  if (!f) return d;
  const tries = iconCandidates(f);
  if (!tries.length) return d;
  const wrap = el("span", "sicon"); wrap.style.width = wrap.style.height = size + "px";
  const img = el("img"); img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
  let n = 0;
  img.onerror = () => { n++; if (n < tries.length) img.src = tries[n]; else wrap.replaceWith(d); };
  img.onload = () => { if (img.naturalWidth && img.naturalWidth < 8) img.onerror(); };
  img.src = tries[0]; wrap.append(img);
  return wrap;
}
// One-off lookups for pictures feeds don't carry (kept for 30 days)
async function fetchSourceIcon(f){
  if (isPrivateFeed(f)) return;
  f.iconAt = Date.now();
  try{
    const yt = ytChannelOf(f.url);
    if (yt && serviceBase()){
      const j = JSON.parse(await viaService("/youtube/channel", {url: "https://www.youtube.com/channel/" + yt}, 10000));
      if (j.avatar) f.icon = j.avatar;
    } else if (redditJsonUrl(f.url)){
      const sub = (f.url.match(/\/r\/(\w+)/) || [])[1];
      if (sub){ const j = await getJSON(`https://www.reddit.com/r/${sub}/about.json`, 8000); const d = j && j.data || {};
        const ic = (d.community_icon || d.icon_img || "").replace(/&amp;/g, "&").split("?")[0]; if (ic) f.icon = ic; }
    } else if (/bsky\.app\/profile\//.test(f.url)){
      const actor = (f.url.match(/profile\/([^/]+)/) || [])[1];
      if (actor){ const j = await getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=" + encodeURIComponent(actor), 8000); if (j && j.avatar) f.icon = j.avatar; }
    }
  }catch{}
  if (f.icon){ save(); refreshIcons(f.id); }
}
// Swap in a newly found icon wherever that source is shown
function refreshIcons(id){
  const f = feedById(id); if (!f) return;
  document.querySelectorAll(`[data-icon-for="${CSS.escape(id)}"]`).forEach(n => { const i = srcIcon(f, +n.dataset.size || 16); i.dataset.iconFor = id; i.dataset.size = n.dataset.size || 16; n.replaceWith(i); });
}
const iconFor = (f, size) => { const i = srcIcon(f, size); if (f){ i.dataset.iconFor = f.id; i.dataset.size = size; } return i; };
// Small padlock for private feeds
function lockEl(){
  const s = el("span", "lock"); s.title = "Private feed: only fetched from this device, its link is never shared";
  s.setAttribute("aria-label", "Private feed");
  s.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  return s;
}
