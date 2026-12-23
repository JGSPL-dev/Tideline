/* ---------- rendering: list ---------- */
let io;
// Android: ask the current browser to open a link itself, so apps like YouTube don't take it over
function browserPackage(){
  const ua = navigator.userAgent;
  if (!/Android/i.test(ua)) return null;
  if (/EdgA\//.test(ua)) return "com.microsoft.emmx";
  if (/SamsungBrowser\//.test(ua)) return "com.sec.android.app.sbrowser";
  if (/Firefox\//.test(ua)) return "org.mozilla.firefox";
  if (/OPR\//.test(ua)) return "com.opera.browser";
  if (/DuckDuckGo\//.test(ua)) return "com.duckduckgo.mobile.android";
  if (/Chrome\//.test(ua) && !/; wv\)/.test(ua)) return "com.android.chrome";
  return null;
}
function browserIntent(link){
  const pkg = browserPackage(); if (!pkg) return null;
  try{
    const u = new URL(link);
    return "intent://" + u.host + u.pathname + u.search + u.hash + "#Intent;scheme=" + u.protocol.replace(":", "") +
      ";package=" + pkg + ";S.browser_fallback_url=" + encodeURIComponent(link) + ";end";
  }catch{ return null; }
}
// Image upgrade rules: feeds usually send small thumbnails. Each rule rewrites a known image-server
// address into a bigger version. Every rewrite is only a first try: the card falls back to the
// feed's own image if the bigger one fails. Add a rule here when a publisher's images look blurry.
const IMAGE_RULES = [
  // [name, address test, rewrite]
  ["BBC",        /ichef\.bbci\.co\.uk/,      u => u.replace(/(\/(?:ace|news)\/(?:standard|ws|branded_news|branded_sport)\/)\d+(\/)/, "$1800$2")],
  ["Reddit",     /preview\.redd\.it\/[\w-]+\.(jpe?g|png|gif|webp)/i, u => u.replace(/^https:\/\/preview\.redd\.it\/([\w-]+\.\w+).*$/, "https://i.redd.it/$1")],
  ["YouTube",    /i\.ytimg\.com\/vi\//,      u => u.replace(/\/(default|mqdefault|hqdefault|sddefault)\.jpg/, "/maxresdefault.jpg")],
  ["Sky News",   /\.365dm\.com/,             u => u.replace(/\/\d{2,4}x\d{2,4}\//, "/1600x900/")],
  ["Medium",     /miro\.medium\.com/,        u => u.replace(/resize:(fit|fill):\d+(:\d+)?/, "resize:fit:1400")],
  ["Substack",   /substackcdn\.com\/image/,  u => u.replace(/\bw_\d+\b/, "w_1200").replace(/\bh_\d+,?/, "")],
  ["Cloudinary", /\/image\/upload\//,        u => u.replace(/\/upload\/([^/]*?)\bw_\d+\b/, "/upload/$1w_1200")],
  ["Ghost",      /\/content\/images\/size\//, u => u.replace(/\/size\/w\d+(?:h\d+)?\//, "/")],
  ["Wikimedia",  /upload\.wikimedia\.org\/.*\/thumb\//, u => u.replace(/\/\d+px-([^/]+)$/, "/1200px-$1")],
  ["Squarespace",/squarespace-cdn\.com/,     u => u.replace(/format=\d+w/, "format=1500w")],
  ["Shopify",    /cdn\.shopify\.com/,        u => u.replace(/_(\d{2,3})x(\d{2,3})?(\.(?:jpe?g|png|webp))/, "_1200x$3")],
  ["Jetpack",    /i\d\.wp\.com/,             u => u.replace(/([?&])(resize|fit)=[^&]*/, "$1w=1200")],
  ["Nintendo Life network", /\/(small|thumb|thumbnail|med|medium)\.(jpe?g|png|webp)$/i, u => u.replace(/\/(small|thumb|thumbnail|med|medium)(\.(?:jpe?g|png|webp))$/i, "/large$2")],
  ["WordPress",  /-\d{2,4}x\d{2,4}\.(jpe?g|png|webp)/i, u => u.replace(/-\d{2,4}x\d{2,4}(\.(?:jpe?g|png|webp))(\?|$)/i, "$1$2")],
  // width=… style parameters, only when the address isn't signed (signed addresses break if edited)
  ["Width parameter", /[?&](w|width|imwidth)=\d/, (u, orig) => /[?&](s|sig|signature|token|hash)=/.test(orig) ? u
      : u.replace(/([?&](?:w|width|imwidth)=)(\d{2,3})(?=&|$)/, (m, k, n) => +n < 600 ? k + "1200" : m).replace(/([?&])(?:h|height)=\d{2,3}(&|$)/, (m, a, b) => b ? a : "")]
];
function hiRes(url){
  if (!url) return url;
  let u = url;
  for (const [, test, rewrite] of IMAGE_RULES) if (test.test(u)) u = rewrite(u, url);
  return u.replace(/[?&]$/, "");
}
// Image addresses to try, best first. The Guardian signs its resized images, so they can't be enlarged
// by editing the address; instead use its public image store, which keeps fixed 1000px and 500px versions.
function imageCandidates(it){
  const list = [];
  const g = (it.image || "").match(/i\.guim\.co\.uk\/img\/(?:media|uploads)\/([0-9a-f]{20,})\/([\d_]+)\/master\/\d+\.(jpe?g|png)/i);
  if (g) list.push(`https://media.guim.co.uk/${g[1]}/${g[2]}/1000.jpg`, `https://media.guim.co.uk/${g[1]}/${g[2]}/500.jpg`);
  const big = hiRes(it.image);
  if (big && big !== it.image) list.push(big);
  if (it.image) list.push(it.image);
  if (it.videoId) list.push(`https://i.ytimg.com/vi/${it.videoId}/mqdefault.jpg`);
  return [...new Set(list)];
}
const ICON_SAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
const ICON_SAVED = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
let toastTimer;
function toast(msg, action){
  let t = $(".toast");
  if (!t){ t = el("div", "toast"); t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  if (action){ const b = el("button", "toast-act", action.label); b.type = "button"; b.onclick = () => { t.hidden = true; action.run(); }; t.append(document.createTextNode(" · "), b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, action ? 5000 : 1800);
}
function toggleSave(it, btn){
  if (isSaved(it.id)) state.saved = state.saved.filter(x => x.id !== it.id);
  else state.saved.unshift({...it, savedAt: Date.now(), feedTitle: (feedById(it.feedId) || {}).title || ""});
  saveSaved();
  const on = isSaved(it.id);
  if (btn){ btn.setAttribute("aria-pressed", String(on)); btn.innerHTML = on ? ICON_SAVED : ICON_SAVE; btn.setAttribute("aria-label", (on ? "Unsave " : "Save ") + it.title); }
  toast(on ? "Saved for later" : "Removed from Saved");
  renderChips();
  if (view.saved && !on) renderList();
}
async function sharePost(it){
  const f = feedById(it.feedId);
  // A private feed's episode files carry the access code: only share a public page link
  const url = isPrivateFeed(f) ? (it.link && !isPrivateUrl(it.link) ? it.link : "") : (it.link || it.audioUrl);
  if (!url){ toast("This episode is from a private feed, so it has no link to share"); return; }
  const data = {title: it.title, text: it.title, url};
  const S = IS_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  try{
    if (S && S.share){ await S.share({...data, dialogTitle: "Share"}); return; }
    if (navigator.share){ await navigator.share(data); return; }
  }catch(e){ if (e && /cancel|abort/i.test(String(e.message || e.name))) return; }
  try{ await navigator.clipboard.writeText(url); toast("Link copied"); }catch{ toast("Couldn't share this link"); }
}
// What the list shows: one unit per story (stacking by source went with the Classic layout)
function listUnits(){
  return visibleItems().map(it => ({it}));
}
const unitEl = u => shortsGrid() ? ogShort(u.it) : ogCard(u.it);
// A Short in the Off-grid grid: the tall picture, then source, age and title; tap opens it upright, full screen
function ogShort(it){
  const a = el("article", "card og ogshort"); a.dataset.id = it.id;
  const f = feedById(it.feedId);
  if (!view.saved && state.read.has(it.id)) a.classList.add("seen");
  const go = el("button", "ogsh-pic"); go.type = "button"; go.setAttribute("aria-label", "Play: " + (it.title || ""));
  const tries = imageCandidates(it);
  if (it.videoId) tries.unshift(`https://i.ytimg.com/vi/${encodeURIComponent(it.videoId)}/oar2.jpg`);
  if (tries.length){ const img = el("img"); img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer"; let n = 0; img.onerror = () => { n++; if (n < tries.length) img.src = tries[n]; else img.remove(); }; img.src = tries[0]; go.append(img); }
  go.append(el("span", "og-play"));
  go.onclick = () => { state.read.add(it.id); save(); a.classList.add("seen"); if (state.videoInApp) ogVideo(it); else if (it.link) openOutside(it.link); };
  const src = el("div", "ogsh-src", (f && f.title) || it.feedTitle || "");
  const len = itemDur(it);
  const tag = el("div", "og-tag", [ogAgo(it.date || it.seen), len ? clockLen(len) : ""].filter(Boolean).join(" / "));
  const h = el("h2", "ogsh-title", it.title || "");
  const on = isSaved(it.id);
  const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button"; sv.setAttribute("aria-pressed", String(on));
  sv.onclick = () => { toggleSave(it, null); const n = isSaved(it.id); sv.textContent = n ? "SAVED" : "SAVE"; sv.classList.toggle("on", n); sv.setAttribute("aria-pressed", String(n)); toast(n ? "SAVED" : "REMOVED"); };
  a.append(go, src, tag, h, sv);
  return a;
}
