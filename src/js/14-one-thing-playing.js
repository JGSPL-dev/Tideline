/* ---------- one thing playing at a time ----------
   YouTube players are told what to do with postMessage (enablejsapi=1) and report back when they start playing. */
const ytCmd = (f, func) => { try{ f.contentWindow.postMessage(JSON.stringify({event: "command", func, args: []}), "*"); }catch{} };
function pauseAllVideos(except){ document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]').forEach(f => { if (f !== except) ytCmd(f, "pauseVideo"); }); }
function watchVideo(f){
  // Ask the player to send its state changes to us
  f.addEventListener("load", () => { try{ f.contentWindow.postMessage(JSON.stringify({event: "listening", id: "yf", channel: "widget"}), "*"); }catch{} });
}
addEventListener("message", e => {
  if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
  let d; try{ d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; }catch{ return; }
  const st = d && (d.event === "onStateChange" ? d.info : d.info && d.info.playerState);
  const src0 = [...document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]')].find(f => f.contentWindow === e.source);
  if (typeof st === "number" && src0){ if (st === 1 || st === 3) vidPlaying.add(src0); else vidPlaying.delete(src0); syncAwake(); }   // 3 = buffering
  if (st !== 1) return;                                   // 1 = playing
  // A video started: pause the podcast and any other video
  if (pod.item && !pod.audio.paused) pod.audio.pause();
  const src = [...document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]')].find(f => f.contentWindow === e.source);
  pauseAllVideos(src);
});
// Keep the screen on while a video plays (in the feed, on a topic page, on the video page or full screen).
// Android's WebView only does this for the view the video started in, so after leaving and re-entering
// full screen the phone dimmed mid-video (26 Nov 2026). Paused, finished or closed: the screen may dim again.
const vidPlaying = new Set();
let awakeNow = false;
function syncAwake(){
  for (const f of vidPlaying) if (!f.isConnected) vidPlaying.delete(f);   // a player that was closed or redrawn away
  const on = vidPlaying.size > 0;
  if (on === awakeNow) return; awakeNow = on;
  try{ if (window.YFNative && window.YFNative.keepAwake) window.YFNative.keepAwake(on); }catch{}
}
// Players disappear without saying so (closed, redrawn): check now and then while one is meant to be playing
setInterval(() => { if (vidPlaying.size) syncAwake(); }, 5000);
// Videos in the feed pause once they're scrolled (mostly) out of view
const vidSeen = new IntersectionObserver(entries => entries.forEach(en => {
  if (!en.isIntersecting || en.intersectionRatio < 0.25){ const f = en.target.querySelector("iframe"); if (f) ytCmd(f, "pauseVideo"); }
}), {threshold: [0, 0.25]});
// Full screen: remember which card, and on the way out pause it and put it back where it was on screen
let fsCard = null, fsTop = 0;
window.yfVideoEnter = () => { fsCard = document.querySelector(".card.vplaying"); fsTop = fsCard ? fsCard.getBoundingClientRect().top : 0; };
window.yfVideoExit = () => {
  const c = fsCard || document.querySelector(".card.vplaying"); fsCard = null;
  if (!c) return;
  const f = c.querySelector(".vbox iframe");
  try{ f && f.contentWindow.postMessage(JSON.stringify({event: "command", func: "pauseVideo", args: []}), "*"); }catch{}
  // The page reflows as the phone turns back upright; settle, then restore
  const put = () => { if (!c.isConnected) return; const d = c.getBoundingClientRect().top - Math.max(70, Math.min(fsTop, innerHeight * 0.4)); window.scrollBy(0, d); $("#list").scrollTop += d; };
  [80, 350, 800].forEach(t => setTimeout(put, t));
};
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement && document.fullscreenElement.closest && document.fullscreenElement.closest(".vbox")) window.yfVideoEnter();
  else if (!document.fullscreenElement && fsCard) window.yfVideoExit();
});
function closeViewer(){
  state.activeId = null; viewerEl = null;
  document.querySelectorAll(".inline").forEach(n => n.remove());
  renderPaneEmpty(); markActive();
}
function renderPaneEmpty(){
  const p = el("div", "og-paneempty"); p.append(el("h2", null, "Pick something")); $("#pane").replaceChildren(p);
}
function renderBody(it, body){
  body.textContent = "";
  body.scrollTop = 0;
  if (it.videoId){
    const box = el("div", "video");
    const f = el("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0&playsinline=1&autoplay=1&enablejsapi=1`;
    f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.title = it.title;
    watchVideo(f);
    box.append(f); body.append(box);
    const r = el("div", "reader");
    r.append(el("h1", null, it.title));
    const desc = (it.summary || "").trim();
    if (desc) r.append(el("p", null, desc + (desc.length >= 320 ? "…" : "")));
    const o = el("p", "orig"); const a = el("a", null, "Watch on YouTube"); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer"; o.append(a);
    r.append(o); body.append(r);
    return;
  }
  const mode = READER_ENABLED ? (state.modes[it.id] || "reader") : "live";
  if (mode === "live"){
    const note = el("div", "livenote", "Some sites refuse to load inside other apps. If this stays blank, ");
    const a = el("a", null, "open it on the website"); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer";
    note.append(a, document.createTextNode(", or tick “Always open stories on the website” for this feed under Feeds → Edit."));
    body.append(note);
    const f = el("iframe", "live");
    f.src = it.link; f.title = it.title; f.referrerPolicy = "strict-origin-when-cross-origin";
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms");
    body.append(f);
    return;
  }
  loadReader(it, body);
}
const blocked = msg => Object.assign(new Error(msg || "This site has extra security that stops Reader from loading it"), {blocked: true});
const isBlockStatus = e => e && (e.blocked || /error (401|402|403|429|451|503)\b/.test(e.message || ""));
// Reader view is off (READER_ENABLED): no outside reader services are used.
async function getArticle(){ throw new Error("The reader is off"); }
// Remove leftovers that aren't the article: menus, share bars, comments, "related" blocks.
const JUNK_HEAD = /^\s*(\d+\s+)?(comments?|responses?|replies|discussion|join the conversation|leave a (reply|comment)|related( stories| articles| content| reading| topics)?|more (from|on|stories|like this|to explore)|read more|read next|you (may|might) (also )?like|recommended|top stories|most (read|popular|viewed)|trending|latest (news|stories)|sign up|newsletter|subscribe|share this|follow us|about the author|tags?|topics?)\b/i;
const JUNK_TEXT = /^(share|tweet|email|copy link|print|advertisement|skip to (main )?content|sign in|log in|subscribe|menu|close|search)$/i;
function cleanArticle(root){
  const total = root.textContent.length || 1;
  [...root.querySelectorAll("h1,h2,h3,h4")].forEach(h => {
    if (!root.contains(h) || !JUNK_HEAD.test(h.textContent)) return;
    let n = h;
    while (n.parentNode && n.parentNode !== root) n = n.parentNode;
    if (!n.parentNode) return;
    const before = root.textContent.indexOf(h.textContent.trim());
    if (before > total * 0.4){ while (n.nextSibling) n.nextSibling.remove(); n.remove(); }   // late in the page: cut everything from here on
    else { const nx = h.nextElementSibling; if (nx && /^(UL|OL|DIV|NAV)$/.test(nx.tagName) && nx.textContent.length < 600) nx.remove(); h.remove(); }
  });
  const linkRatio = e => { const t = e.textContent.replace(/\s+/g, " ").trim().length || 1; let l = 0; e.querySelectorAll("a").forEach(a => l += a.textContent.replace(/\s+/g, " ").trim().length); return l / t; };
  root.querySelectorAll("ul,ol").forEach(list => {
    const items = list.querySelectorAll("li"); if (!items.length) return;
    const avg = list.textContent.trim().length / items.length;
    if (linkRatio(list) > 0.7 && avg < 60) list.remove();
  });
  root.querySelectorAll("p,div").forEach(p => {
    const t = p.textContent.replace(/\s+/g, " ").trim();
    if (p.querySelector("img,figure,picture")) return;
    if (!t || JUNK_TEXT.test(t) || (t.length < 80 && linkRatio(p) > 0.8)) p.remove();
  });
  root.querySelectorAll("img").forEach(i => {
    const hint = ((i.getAttribute("alt") || "") + " " + (i.getAttribute("src") || "")).toLowerCase();
    if (/logo|avatar|icon|sprite|badge|pixel|tracking|gravatar|emoji/.test(hint)) i.remove();
  });
}
// Article cleaner: keeps only an allowlist of safe article tags and attributes (no scripts, styles, forms or frames)
function basicSanitize(html){
  const OK = new Set(["P","H1","H2","H3","H4","H5","H6","UL","OL","LI","A","IMG","FIGURE","FIGCAPTION","BLOCKQUOTE","EM","STRONG","B","I","U","CODE","PRE","BR","HR","TABLE","THEAD","TBODY","TR","TD","TH","SPAN","DIV","SECTION","ARTICLE","PICTURE","SUP","SUB","SMALL"]);
  const DROP = new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","FORM","INPUT","BUTTON","SVG","MATH","NOSCRIPT","TEMPLATE","LINK","META","BASE","SELECT","TEXTAREA","VIDEO","AUDIO","SOURCE"]);
  const d = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  const walk = node => {
    [...node.children].forEach(c => {
      if (DROP.has(c.tagName)) { c.remove(); return; }
      walk(c);
      if (!OK.has(c.tagName)) { c.replaceWith(...c.childNodes); return; }
      [...c.attributes].forEach(a => {
        const keep = (c.tagName === "A" && a.name === "href") || (c.tagName === "IMG" && (a.name === "src" || a.name === "alt"));
        if (!keep || ((a.name === "href" || a.name === "src") && !/^https?:/i.test(a.value))) c.removeAttribute(a.name);
      });
    });
  };
  walk(d.body);
  const frag = document.createDocumentFragment();
  [...d.body.childNodes].forEach(n => frag.append(document.importNode(n, true)));
  return frag;
}
async function loadReader(it, body){
  const r = el("div", "reader");
  const kick = el("div", "kicker");
  const f = feedById(it.feedId);
  kick.append(el("span", null, (f && f.title) || ""));
  if (it.date) kick.append(el("span", null, "· " + new Date(it.date).toLocaleString(undefined, {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})));
  r.append(kick, el("h1", null, it.title));
  const slot = el("div");
  slot.innerHTML = '<div class="skel"><i></i><i></i><i style="width:92%"></i><i></i><i style="width:70%"></i><i></i><i style="width:85%"></i></div>';
  r.append(slot); body.append(r);
  try{
    let art = readerCache.get(it.id);
    if (!art){
      if (!it.link) throw new Error("This story has no link");
            try{ art = await getArticle(it.link); }
      catch(agg){
        const errs = agg.errors || [];
        if (errs.length && errs.every(isBlockStatus) || errs.some(x => x && x.blocked)) throw blocked();
        const e = errs.find(x => /readable|reader tool/.test(x.message)); throw e || new Error("The page couldn't be fetched");
      }
      readerCache.set(it.id, art);
    }
    if (!slot.isConnected) return;
    const words = (art.textContent || "").trim().split(/\s+/).length;
    const extra = [art.byline, Math.max(1, Math.round(words / 230)) + " min read"].filter(Boolean).join(" · ");
    kick.append(el("span", null, "· " + extra));
    const holder = el("div");
    holder.append(basicSanitize(art.content));   // our own allowlist cleaner (no outside library)
    cleanArticle(holder);
    holder.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    holder.querySelectorAll("img").forEach(i => { i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.removeAttribute("height"); i.onerror = () => i.remove(); });
    // drop a leading duplicate headline
    const h = holder.querySelector("h1, h2");
    if (h && h.textContent.trim() === it.title.trim()) h.remove();
    slot.replaceChildren(holder);
    const o = el("p", "orig"); const a = el("a", null, "Read the original on " + new URL(it.link).hostname.replace(/^www\./, "")); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer"; o.append(a);
    r.append(o);
  }catch(err){
    if (!slot.isConnected) return;
    const box = el("div", "fail");
    if (it.summary) { const p = el("p", null, it.summary); p.style.cssText = "margin:0 0 10px;font:17px/1.55 var(--read);color:var(--ink)"; box.append(p); }
    const fd = feedById(it.feedId);
    if (err.blocked && fd){
      fd.direct = true; save(); renderFeedList();
      box.append(el("div", null, "This site has extra security that stops Reader from loading it. From now on, stories from " + (fd.title || "this feed") + " will open straight on the website. You can change this under Feeds → Edit."));
    } else {
      box.append(el("div", null, "Reader view couldn't load this page. " + err.message.replace(/\.$/, "") + "."));
    }
    const row = el("div", "row");
    const live = el("button", "btn", "Try Live view"); live.type = "button";
    live.onclick = () => { state.modes[it.id] = "live"; const seg = body.parentElement.querySelector(".seg"); if (seg) seg.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === 1))); renderBody(it, body); };
    const open = el("a", "btn primary"); open.href = it.link; open.target = "_blank"; open.rel = "noopener noreferrer"; open.innerHTML = ICON_EXT; open.append(document.createTextNode(" Open on site"));
    row.append(live, open); box.append(row);
    slot.replaceChildren(box);
  }
}

