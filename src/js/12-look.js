/* ---------- Off-grid look (Settings → Look → Style) ----------
   From the Nov 2026 design canvas, option E: a black side bar for the controls, the feed in colour slabs
   (yellow, black, pink) with the source's logo shaped by type, big uppercase headlines, and one clear action. */
const isBasic = () => design.look === "basic";
const OG_PARKED = ["#manage", ".top .brand", "#savedBtn", "#nowBtn", "#refresh", "#statusPop", "#activeFilter", "#filterBtn"];
function placeLook(){
  let rail = $("#ogRail"), bar = $("#ogBar");
  if (!rail){
    rail = el("nav", "ograil"); rail.id = "ogRail"; rail.setAttribute("aria-label", "YourFeed controls");
    const st = el("button", "og-status"); st.type = "button"; st.id = "ogStatus";
    st.onclick = e => { e.stopPropagation(); if (dlg.open) closeMenu(); openReport(); };
    const top = el("button", "btn icon og-top"); top.type = "button"; top.id = "ogTop";
    const atTop = () => top.classList.toggle("attop", scrollY < 40);
    addEventListener("scroll", atTop, {passive: true}); setTimeout(atTop, 0); top.setAttribute("aria-label", "Back to the top");
    top.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
    // With "N NEW · TAP TO SEE" showing, going to the top shows them and clears the banner (27 Nov 2026)
    top.onclick = () => { const n = $("#ogNew"); if (state.ogNew && n) n.click(); else scrollFeedTop(); };
    const tools = el("div", "og-tools"); tools.id = "ogTools";
    const slot = el("div", "og-brandslot");
    const home = el("button", "og-home"); home.type = "button"; home.setAttribute("aria-label", "YourFeed: show everything");
    home.onclick = ogReset; slot.append(home);
    rail.append(slot, tools);
    tools.append(st, top);
    document.body.append(rail);
    bar = el("div", "ogbar"); bar.id = "ogBar";
    bar.append(el("span", "og-head")); bar.querySelector(".og-head").id = "ogHead";
    const clr = el("button", "og-clear"); clr.type = "button"; clr.id = "ogClear"; clr.hidden = true; clr.onclick = ogReset; bar.append(clr);
    $("#list").before(bar);
  }
  if (!rail) return;
  // Move the real controls (same buttons, same handlers) into the side bar and the strip, or back again
  OG_PARKED.forEach(sel => {
    const n = document.querySelector(sel) || document.querySelector("[data-og='" + sel + "']");
    if (!n) return;
    if (!n.dataset.og){ n.dataset.og = sel; const mark = document.createComment("og:" + sel); n.before(mark); n._ogHome = mark; }
    if (sel === ".top .brand") rail.querySelector(".og-brandslot").append(n);
    else if (["#filterBtn"].includes(sel)) bar.prepend(n);
    else if (["#activeFilter", "#statusPop"].includes(sel)) bar.append(n);
    else $("#ogTools").append(n);
  });
  rail.hidden = bar.hidden = false;
  document.body.classList.add("og");
  if (!state.activeId && $("#pane")) renderPaneEmpty();
  if (!store.get("yf.thumbAsked", 0) && !isWide()) setTimeout(ogThumb, 900);
}
// Asked once, the first time Off-grid is used: which side should the bar sit?
function ogThumb(){
  if ($("#ogThumb") || store.get("yf.thumbAsked", 0)) return;
  // Not on top of the first-run screens: wait until there's a feed and the tour is over
  if (!state.feeds.length || document.querySelector(".spot, dialog.onboard[open]") || (typeof dlg !== "undefined" && dlg.open)){ setTimeout(ogThumb, 5000); return; }
  store.set("yf.thumbAsked", 1);
  const sh = el("div", "og-sheet"); sh.id = "ogThumb"; sh.setAttribute("role", "dialog"); sh.setAttribute("aria-labelledby", "ogThumbQ");
  const q = el("p", "og-sheetq", "Which thumb?"); q.id = "ogThumbQ"; sh.append(q);
  [["left", "LEFT"], ["right", "RIGHT"]].forEach(([v, t]) => { const b = el("button", "og-sheetb", t); b.type = "button"; b.onclick = () => { sh.remove(); design.rail = v; saveDesign(); renderDesign(); }; sh.append(b); });
  document.body.append(sh); sh.querySelector("button").focus({preventScroll: true});
}
// Pull the feed down from the very top to check for new stories
{ let y0 = null, x0 = 0, pulled = false, strip = null, dir = "";
  // Not from anything that scrolls sideways (the Trending bar, video rows, topic boxes): swiping along it with a
  // slight downward drift was checking the feed. The gesture must also be clearly downward before it counts.
  const SIDEWAYS = ".trendstrip, .trow, .tp-opts, .tp-scroll, .shortgrid, .og-vrow, [data-noswipe]";
  const ready = () => scrollY <= 0 && !dlg.open && !$("#ogFilter") && !$("#ogVideo") && !document.querySelector(".og-sheet");
  addEventListener("touchstart", e => {
    const ok = ready() && e.touches.length === 1 && $("#list").contains(e.target) && !(e.target.closest && e.target.closest(SIDEWAYS));
    y0 = ok ? e.touches[0].clientY : null; x0 = ok ? e.touches[0].clientX : 0; pulled = false; dir = "";
  }, {passive: true});
  addEventListener("touchmove", e => {
    if (y0 == null) return;
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    // Decide once, after the finger has moved a little: sideways (or upward) ends it
    if (!dir && Math.hypot(dx, dy) > 12) dir = dy > Math.abs(dx) * 1.5 ? "down" : "other";
    if (dir !== "down"){ if (dir === "other"){ y0 = null; if (strip){ strip.remove(); strip = null; } } return; }
    if (dy > 20 && !strip){ strip = el("div", "og-pull"); strip.setAttribute("aria-hidden", "true"); $("#ogBar").after(strip); }
    if (strip){ pulled = dy > 80; strip.textContent = pulled ? "LET GO TO CHECK" : "PULL TO CHECK"; strip.style.height = Math.min(56, Math.max(0, dy - 20)) + "px"; strip.classList.toggle("go", pulled); }
  }, {passive: true});
  addEventListener("touchend", () => { if (strip){ strip.remove(); strip = null; } if (pulled && y0 != null && dir === "down" && !state.busy) $("#refresh").click(); y0 = null; pulled = false; dir = ""; }, {passive: true});
  addEventListener("touchcancel", () => { if (strip){ strip.remove(); strip = null; } y0 = null; pulled = false; dir = ""; }, {passive: true});
}
addEventListener("offline", () => { paintHealth(); toast("YOU'RE OFFLINE"); });
addEventListener("online", () => paintHealth());
function paintOgNew(){
  const bar = $("#ogBar"); if (!bar) return;
  let n = $("#ogNew");
  if (!state.ogNew){ if (n) n.remove(); return; }
  if (!n){ n = el("button", "og-new"); n.type = "button"; n.id = "ogNew"; n.setAttribute("aria-live", "polite"); bar.after(n);
    n.onclick = () => { state.ogNew = 0; n.remove(); state.shown = PAGE; snapLooked(); renderList(); scrollFeedTop(); }; }
  n.textContent = `${state.ogNew} NEW · TAP TO SEE`;
}
// The strip's CLEAR / BACK TO FEED: everything, out of Saved and out of a topic
function ogReset(){
  state.topic = null; state.ogNew = 0; paintOgNew();
  Object.assign(view, {type: "all", source: "all", unread: false, saved: false, from: VIEW_DEFAULT.from, sort: VIEW_DEFAULT.sort, q: ""});
  { const w = $("#ogWords"); if (w) w.value = ""; }
  saveView(); state.shown = PAGE; snapLooked();
  renderChips(); renderStatus(); renderList(); renderFilterBar(); scrollFeedTop();
}
// Long press on a slab: three quick choices
function ogSheet(it){
  document.querySelectorAll(".og-sheet").forEach(n => n.remove());
  const f = feedById(it.feedId);
  const sh = el("div", "og-sheet"); sh.setAttribute("role", "dialog"); sh.setAttribute("aria-label", "Story options");
  const add = (label, fn) => { const b = el("button", "og-sheetb", label); b.type = "button"; b.onclick = () => { sh.remove(); fn(); }; sh.append(b); return b; };
  if (f) add("ONLY THIS FEED", () => selectFeed(f.id));
  if (f) add("EDIT THIS FEED", () => { openMenu("edit"); setTimeout(() => openEdit(f.id), 200); });
  if (it.audioUrl && !it.videoId){
    const played = pod.played.has(it.id);
    add(played ? "MARK NOT PLAYED" : "MARK PLAYED", () => {
      if (played){ pod.played.delete(it.id); store.set("yf.played", [...pod.played]); }
      else { if (pod.item && pod.item.id === it.id) pod.audio.pause(); markPlayed(it.id); }
      refreshPodTags(); renderList(); toast(played ? "MARKED NOT PLAYED" : "MARKED PLAYED");
    });
    if (watch.link && (watch.connected || watch.on.has(it.id)))
      add(watch.on.has(it.id) ? "REMOVE FROM WATCH" : "SEND TO WATCH", () => watch.on.has(it.id) ? removeFromWatch(it) : sendToWatch(it));  } else {
    // Articles and videos: the same choice, kept in the read list (opened / watched); the slab turns white once done
    const done = state.read.has(it.id), word = it.videoId || typeOf(it) === "videos" ? "WATCHED" : "READ";
    add(done ? "MARK NOT " + word : "MARK " + word, () => {
      if (done) state.read.delete(it.id); else { state.read.add(it.id); markLooked(it.id); }
      save(); renderChips(); renderList(); toast(done ? "MARKED NOT " + word : "MARKED " + word);
    });
  }
  if (it.link) add("COPY LINK", () => { navigator.clipboard.writeText(it.link).then(() => toast("LINK COPIED"), () => toast("COULDN'T COPY")); });
  add("CANCEL", () => {});
  document.body.append(sh);
  sh.querySelector("button").focus();
  setTimeout(() => document.addEventListener("pointerdown", function off(e){ if (!sh.contains(e.target)){ sh.remove(); document.removeEventListener("pointerdown", off); } }), 0);
}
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
const picShape = new Map();   // story id → picture shape, so redraws keep the same heights
// What a podcast slab's big button says
function ogPodWord(id){
  const st = podStatus(id);
  return pod.item && pod.item.id === id && !pod.audio.paused ? "PAUSE" : pod.item && pod.item.id === id ? "PLAY" : st.played ? "PLAY AGAIN" : st.pos ? "CONTINUE" : "LISTEN";
}
// Off-grid download button (cards and the episode page)
function ogDlBtn(it){
  const b = el("button", "og-b og-dl"); b.type = "button"; b.dataset.dlFor = it.id;
  let t = 0;
  b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    if (dl.busy[it.id] != null) return;
    if (isDownloaded(it.id)){
      if (!b.dataset.arm){ b.dataset.arm = "1"; paintDl(b, it.id); clearTimeout(t); t = setTimeout(() => { delete b.dataset.arm; paintDl(b, it.id); }, 3000); return; }
      clearTimeout(t); delete b.dataset.arm; deleteDownload(it.id); return;
    }
    downloadEpisode(it);
  };
  paintDl(b, it.id); return b;
}
// Player strip (Off-grid): black, along the bottom of the main area, while an episode is loaded
// CLOSE only hides the bar: the episode carries on, and the side bar's play button (and the phone's own media
// controls) still play and pause it. The bar comes back with the next episode, or by holding the play button.
function hideStrip(){
  pod.stripHidden = true;
  const s = $("#ogStrip"); if (s) s.remove();
  document.body.classList.remove("has-mini");
  toast(pod.audio.paused ? "PLAYER HIDDEN · HOLD ▶ TO BRING IT BACK" : "PLAYER HIDDEN · STILL PLAYING");
}
function ogStrip(){
  let s = $("#ogStrip");
  if (!pod.item || pod.stripHidden){ if (s) s.remove(); return; }
  if (!s){
    s = el("div", "og-strip"); s.id = "ogStrip"; s.setAttribute("role", "region"); s.setAttribute("aria-label", "Episode player");
    const r1 = el("button", "ogs-info"); r1.type = "button"; r1.onclick = () => { if (pod.item) ogEpisode(pod.item); };
    r1.append(el("span", "ogs-what"), el("span", "ogs-time"));
    const seek = el("input", "ogs-seek"); seek.type = "range"; seek.min = 0; seek.max = 1000; seek.step = 1; seek.value = 0; seek.setAttribute("aria-label", "Position in episode");
    seek.oninput = () => { const d = pod.audio.duration; if (pod.item && d) pod.audio.currentTime = seek.value / 1000 * d; };
    const r3 = el("div", "ogs-btns");
    const b = (cls, label, fn, aria) => { const x = el("button", "ogs-b " + cls, label); x.type = "button"; if (aria) x.setAttribute("aria-label", aria); x.onclick = fn; return x; };
    r3.append(
      b("back", "−" + BACK_S, () => skip(-BACK_S), `Back ${BACK_S} seconds`),
      b("play", "PLAY", () => { if (!pod.item) return; if (pod.failed){ pod.retries = 0; pod.failed = false; recoverPod("retry"); syncPod(); return; } pod.audio.paused ? pod.audio.play().catch(() => {}) : pod.audio.pause(); }),
      b("fwd", "+" + FWD_S, () => skip(FWD_S), `Forward ${FWD_S} seconds`),
      b("speed", "1X", cycleSpeed, "Playback speed"),
      b("web", "WEBSITE", () => { if (pod.item && pod.item.link) openOutside(pod.item.link); }),
      b("close", "CLOSE", hideStrip, "Hide the player. The episode keeps playing; the play button on the side bar still plays and pauses it"));
    s.append(r1, seek, r3);
    document.body.append(s);
  }
  ogSyncPod();
}
const ogSpeed = v => String(v).replace(/^0\./, ".") + "X";
const ogClock = t => fmtTime(t).replace(/^0(\d:)/, "$1");
function ogSyncPod(){
  const a = pod.audio, cur = pod.item, playing = !!cur && !a.paused, d = a.duration, t = a.currentTime || 0;
  const s = $("#ogStrip");
  if (s && cur){
    const f = feedById(cur.feedId) || {};
    s.classList.toggle("failed", !!pod.failed);
    s.querySelector(".ogs-what").textContent = pod.failed ? "CAN'T PLAY THIS" : `${(f.title || cur.feedTitle || "").toUpperCase()} / ${(cur.title || "").toUpperCase()}`;
    s.querySelector(".ogs-time").textContent = pod.failed ? "" : d && isFinite(d) ? `${ogClock(t)} / ${ogClock(d)}` : a.readyState ? ogClock(t) : "LOADING";
    const seek = s.querySelector(".ogs-seek");
    if (document.activeElement !== seek){ seek.value = d ? Math.round(t / d * 1000) : 0; }
    seek.style.setProperty("--p", (d ? t / d * 100 : 0) + "%");
    seek.setAttribute("aria-valuetext", d ? `${fmtTime(t)} of ${fmtTime(d)}` : "Loading");
    const pb = s.querySelector(".ogs-b.play"); pb.textContent = pod.failed ? "TRY AGAIN" : playing ? "PAUSE" : "PLAY";
    s.querySelector(".ogs-b.speed").textContent = ogSpeed(pod.speed);
    s.querySelector(".ogs-b.web").hidden = !(pod.failed && cur.link);
    ["back", "fwd", "speed"].forEach(k => s.querySelector(".ogs-b." + k).hidden = !!pod.failed);
  }
  // Slab buttons and the episode page follow along
  document.querySelectorAll("[data-og-pod]").forEach(b => {
    b.textContent = ogPodWord(b.dataset.ogPod);
  });
  const ep = document.querySelector(".og-epi");
  if (ep){
    const mine = cur && ep.dataset.id === cur.id, dd = mine ? d : (pod.dur[ep.dataset.id] || 0), tt = mine ? t : (pod.pos[ep.dataset.id] || 0);
    ep.querySelector(".oge-main").textContent = mine && playing ? "PAUSE" : "PLAY";
    ep.querySelector(".oge-speed").textContent = ogSpeed(pod.speed);
    const sc = ep.querySelector(".oge-scrub");
    if (document.activeElement !== sc){ sc.value = dd ? Math.round(tt / dd * 1000) : 0; }
    sc.style.setProperty("--p", (dd ? tt / dd * 100 : 0) + "%");
    sc.setAttribute("aria-valuetext", dd ? `${fmtTime(tt)} of ${fmtTime(dd)}` : "Not started");
    ep.querySelector(".oge-t1").textContent = ogClock(tt);
    ep.querySelector(".oge-t2").textContent = dd ? "−" + ogClock(Math.max(0, dd - tt)) : "";
  }
}
// Episode page (Off-grid): opened from the strip, a long press on the rail's Play, or an episode's title
function ogEpisode(it){
  const page = $("#articlePage"), body = $("#artBody"), f = feedById(it.feedId) || {};
  page.classList.remove("og-rd");
  page.classList.add("is-pod", "og-ep");
  body.textContent = "";
  const ep = el("div", "og-epi"); ep.dataset.id = it.id;
  const back = el("button", "oge-back", "BACK"); back.type = "button"; back.onclick = () => page.close();
  const art = el("div", "oge-art");
  const pic = it.image || f.icon;
  if (pic){ const im = el("img"); im.alt = ""; im.referrerPolicy = "no-referrer"; im.src = hiRes(pic); im.onerror = () => { im.remove(); art.append(srcIcon(f, 194)); }; art.append(im); }
  else art.append(srcIcon(f, 194));
  const pub = el("button", "oge-pub", f.title || it.feedTitle || ""); pub.type = "button";
  pub.onclick = () => { page.close(); if (f.id) selectFeed("feed:" + f.id); };
  const len = itemDur(it);
  const when = it.date ? new Date(it.date).toLocaleDateString("en-GB", {weekday: "short", day: "numeric", month: "short", year: "numeric"}).replace(/,/g, "") : "";
  const lenTxt = len ? (len >= 3600 ? `${Math.floor(len / 3600)} H ${Math.round(len % 3600 / 60)} MIN` : `${Math.max(1, Math.round(len / 60))} MIN`) : "";
  const meta = el("div", "oge-meta", [when.toUpperCase(), lenTxt].filter(Boolean).join(" · "));
  // Scrubber
  const sw = el("div", "oge-scrubw");
  const sc = el("input", "oge-scrub"); sc.type = "range"; sc.min = 0; sc.max = 1000; sc.step = 1; sc.setAttribute("aria-label", "Position in episode");
  sc.oninput = () => {
    if (pod.item && pod.item.id === it.id && pod.audio.duration) pod.audio.currentTime = sc.value / 1000 * pod.audio.duration;
    else if (pod.dur[it.id]){ pod.pos[it.id] = Math.floor(sc.value / 1000 * pod.dur[it.id]); store.set("tl.podPos", pod.pos); ogSyncPod(); }
  };
  const times = el("div", "oge-times"); times.append(el("span", "oge-t1"), el("span", "oge-t2"));
  sw.append(sc, times);
  // Transport
  const tr = el("div", "oge-tr");
  const mine = () => pod.item && pod.item.id === it.id;
  const tb = (cls, label, fn, aria) => { const b = el("button", cls, label); b.type = "button"; if (aria) b.setAttribute("aria-label", aria); b.onclick = fn; return b; };
  tr.append(
    tb("oge-sq", "−" + BACK_S, () => { if (mine()) skip(-BACK_S); }, `Back ${BACK_S} seconds`),
    tb("oge-main", "PLAY", () => playEpisode(it)),
    tb("oge-sq", "+" + FWD_S, () => { if (mine()) skip(FWD_S); }, `Forward ${FWD_S} seconds`),
    tb("oge-speed", "1X", cycleSpeed, "Playback speed"));
  // Actions
  const acts = el("div", "og-acts oge-acts");
  const on = isSaved(it.id);
  const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button";
  sv.onclick = () => { toggleSave(it, null); const n = isSaved(it.id); sv.textContent = n ? "SAVED" : "SAVE"; sv.classList.toggle("on", n); };
  const sh = el("button", "og-b", "SHARE"); sh.type = "button"; sh.onclick = () => sharePost(it);
  acts.append(sv, sh);
  if (CAN_DOWNLOAD) acts.append(ogDlBtn(it));
  // WEBSITE: the episode's own page, or the show's site when the feed gives episodes no page of their own
  const web = [it.link && it.link !== it.audioUrl ? it.link : "", f.site || ""].find(u => /^https?:\/\//i.test(u) && !(isPrivateFeed(f) && isPrivateUrl(u)));
  if (web){ const w = el("button", "og-b", "WEBSITE"); w.type = "button"; w.onclick = () => openOutside(web); acts.append(w); }
  ep.append(back, art, pub, el("h1", "oge-title", it.title || ""), meta, sw, tr, acts);
  if (watch.link && it.audioUrl){ ep.append(ogWatchBtn(it)); checkWatch(); }
  // Episode notes: paragraphs, line breaks, lists and links only
  const notes = (it.summary || "").trim();
  if (notes || it.full){
    const n = el("section", "oge-notes"); n.append(el("h2", null, "EPISODE NOTES"));
    const body2 = el("div", "oge-ntext"); notes.split(/\n{2,}/).forEach(p => body2.append(el("p", null, p))); n.append(body2);
    ep.append(n);
    if (it.full) artDB.get(it.id).then(saved => { if (saved && saved.html && body2.isConnected) body2.replaceChildren(...cleanNotes(saved.html, saved.base || it.link).childNodes); }).catch(() => {});
  }
  body.append(ep);
  if (!page.open) page.showModal();
  ogSyncPod();
  body.scrollTop = 0;
  back.focus({preventScroll: true});
}
function cleanNotes(html, base){
  const w = articleFragment(html, base), keep = new Set(["P", "BR", "UL", "OL", "LI", "A", "DIV"]);
  [...w.querySelectorAll("*")].reverse().forEach(n => {
    if (["IMG", "FIGURE", "PICTURE", "VIDEO", "AUDIO", "IFRAME", "SVG", "TABLE", "STYLE", "SCRIPT"].includes(n.tagName)){ n.remove(); return; }
    if (!keep.has(n.tagName)) n.replaceWith(...n.childNodes);
    else [...n.attributes].forEach(a => { if (!(n.tagName === "A" && ["href", "target", "rel"].includes(a.name))) n.removeAttribute(a.name); });
  });
  return w;
}
// Video page (Off-grid): PLAY opens the video full screen; leaving full screen leaves the page with its details and CLOSE.
// The Trending topic page keeps playing videos in place.
function ogVideo(it){
  if (navigator.onLine === false){ toast("YOU'RE OFFLINE"); return; }
  closeOgVideo();
  if (pod.item && !pod.audio.paused) pod.audio.pause();
  pauseAllVideos();
  state.read.add(it.id); save();
  const f = feedById(it.feedId), short = isShortItem(it);
  const pg = el("div", "og-video" + (short ? " tall" : "")); pg.id = "ogVideo"; pg.setAttribute("role", "dialog"); pg.setAttribute("aria-label", it.title || "Video");
  const pl = el("div", "og-vplayer"), fr = el("iframe");
  fr.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0&playsinline=1&autoplay=1&enablejsapi=1&fs=1`;
  fr.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";
  fr.allowFullscreen = true; fr.referrerPolicy = "strict-origin-when-cross-origin"; fr.title = it.title || "Video";
  watchVideo(fr); pl.append(fr);
  const info = el("div", "og-vinfo");
  const who = el("div", "og-vwho"); who.append(ogLogo(f, "round"), el("span", "og-vsrc", (f && f.title) || it.feedTitle || ""));
  const len = itemDur(it);
  info.append(who, el("div", "og-tag", [ogAgo(it.date || it.seen), short ? "SHORT" : "WATCH", len ? clockLen(len) : ""].filter(Boolean).join(" / ")), el("h2", "og-vtitle", it.title || ""));
  const acts = el("div", "og-acts");
  const on = isSaved(it.id);
  const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button";
  sv.onclick = () => { toggleSave(it, null); const n = isSaved(it.id); sv.textContent = n ? "SAVED" : "SAVE"; sv.classList.toggle("on", n); toast(n ? "SAVED" : "REMOVED"); };
  const sh = el("button", "og-b", "SHARE"); sh.type = "button"; sh.onclick = () => sharePost(it);
  const yt = el("a", "og-b", "OPEN IN YOUTUBE"); yt.href = it.link || ("https://www.youtube.com/watch?v=" + encodeURIComponent(it.videoId)); yt.target = "_blank"; yt.rel = "noopener noreferrer";
  acts.append(sv, sh, yt); info.append(acts);
  const close = el("button", "og-vclose", "CLOSE"); close.type = "button"; close.onclick = closeOgVideo;
  pg.append(pl, info, close);
  // A downward swipe on the details closes the page
  let y0 = null;
  info.addEventListener("touchstart", e => { y0 = pg.scrollTop <= 0 ? e.touches[0].clientY : null; }, {passive: true});
  info.addEventListener("touchend", e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 90) closeOgVideo(); y0 = null; }, {passive: true});
  pg.dataset.y = String(window.scrollY);
  document.body.append(pg); document.body.classList.add("og-vopen");
  try{ if (window.YFNative && window.YFNative.setRotateFull) window.YFNative.setRotateFull(!short); }catch{}
  // Straight to full screen (this runs inside the tap, which browsers require); landscape in the app unless it's a Short
  if (!isWide()) try{ const req = pl.requestFullscreen || pl.webkitRequestFullscreen; if (req) req.call(pl).catch(() => {}); }catch{}
  close.focus({preventScroll: true});
  renderList();
}
function closeOgVideo(){
  const pg = $("#ogVideo"); if (!pg) return;
  const fr = pg.querySelector("iframe"); if (fr) ytCmd(fr, "pauseVideo");
  try{ if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }catch{}
  const y = +pg.dataset.y || 0;
  pg.remove(); document.body.classList.remove("og-vopen");
  if (y){ window.scrollTo(0, y); setTimeout(() => { if (Math.abs(window.scrollY - y) > 40) window.scrollTo(0, y); }, 250); }
}
// Filter panel (Off-grid): every choice applies at once; SHOW says how many stories are left
function openOgFilter(){
  closeOgFilter();
  if (dlg.open) closeMenu();
  const p = el("section", "og-filter"); p.id = "ogFilter"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Feeds and filters");
  document.body.append(p);
  $("#filterBtn").setAttribute("aria-expanded", "true");
  renderOgFilter(true);
}
function closeOgFilter(){ const p = $("#ogFilter"); if (!p) return; p.remove(); $("#filterBtn").setAttribute("aria-expanded", "false"); $("#filterBtn").focus({preventScroll: true}); }
function ogFilterSet(k, v){ view[k] = v; if (k === "source") state.topic = null; saveView(); state.shown = PAGE; snapLooked(); renderChips(); renderList(); renderFilterBar(); renderOgFilter(); scrollFeedTop(); }
const OG_KIND_WORD = {Articles: "Read", Topics: "Topics", Videos: "Watch", Audio: "Listen", Conversations: "Talk"};
function renderOgFilter(first){
  const p = $("#ogFilter"); if (!p) return;
  const keepScroll = p.scrollTop;
  // The words box is kept (not redrawn) so typing isn't interrupted
  let box = p.querySelector("#ogWords");
  const typing = box && document.activeElement === box, sel = typing ? [box.selectionStart, box.selectionEnd] : null;
  p.textContent = "";
  const sec = (label) => { const d = el("div", "ogf-sec"); const h = el("h3", "ogf-lbl", label); d.append(h); p.append(d); return d; };
  const head = el("div", "ogf-head");
  const add = el("button", "ogf-add", "+ Add"); add.type = "button"; add.id = "ogAdd"; add.setAttribute("aria-label", "Add a feed");
  add.onclick = () => { openMenu("add"); };
  head.append(el("h2", "ogf-title", "Feeds"), add); p.append(head);
  const ws = sec("Find words");
  if (!box){
    box = el("input", "ogf-words"); box.id = "ogWords"; box.type = "search"; box.autocomplete = "off"; box.value = view.q || "";
    box.setAttribute("aria-label", "Find words in headlines and feed names");
    let t = 0; box.oninput = () => { clearTimeout(t); t = setTimeout(() => { view.q = box.value; saveView(); state.shown = PAGE; renderList(); renderFilterBar(); renderOgFilter(); }, 200); };
  }
  ws.append(box);
  if (typing){ box.focus({preventScroll: true}); try{ box.setSelectionRange(sel[0], sel[1]); }catch{} }
  // WHAT KIND, two to a row, with counts under the other filters
  const ks = sec("What kind"); const grid = el("div", "ogf-kinds");
  const saved = view.saved;
  const base = saved ? state.saved.filter(i => { const w = wordsMatch(); return !w || w(i); }) : baseItems();
  [["all", "Everything"], ["articles", "Read"], ["topics", "Topics"], ["videos", "Watch"], ["audio", "Listen"], ["conversations", "Talk"]].forEach(([k, name]) => {
    const n = k === "all" ? base.length : base.filter(i => typeOf(i) === k).length;
    const b = el("button", "ogf-row"); b.type = "button"; b.setAttribute("aria-pressed", String(view.type === k));
    b.append(el("span", null, name), el("span", "ogf-n", String(n)));
    b.onclick = () => ogFilterSet("type", k);
    grid.append(b);
  });
  ks.append(grid);
  if (!saved){
    // HOW FAR BACK, with HIDE SEEN on the same row
    const hb = sec("How far back"); const hc = el("div", "ogf-chips");
    [["today", "Today"], ["3d", "3 days"], ["week", "Week"], ["any", "All"]].forEach(([v, t]) => { const b = el("button", "ogf-chip", t); b.type = "button"; b.setAttribute("aria-pressed", String(view.from === v)); b.onclick = () => ogFilterSet("from", v); hc.append(b); });
    const hs = el("button", "ogf-chip seen", "Hide seen"); hs.type = "button"; hs.setAttribute("aria-pressed", String(!!view.unread)); hs.onclick = () => ogFilterSet("unread", !view.unread);
    hc.append(hs); hb.append(hc);
    // YOUR FEEDS: categories folded, each opens to its feeds
    // A type bar narrows the list of feeds below (only the list: what the feed shows is WHAT KIND above).
    // Kept while the app is open (`state.ogFeedType`); picking a type opens every category that has one.
    const ft = state.ogFeedType || "all", typeOf_ = f => sourceType(f) || "Articles";
    const shown = ft === "all" ? state.feeds : state.feeds.filter(f => typeOf_(f) === ft);
    const fsx = sec(ft === "all" ? `Your feeds · ${state.feeds.length}` : `Your feeds · ${shown.length} of ${state.feeds.length}`);
    if (!state.feeds.length){
      const e = el("button", "ogf-empty", "No feeds yet · + Add your first"); e.type = "button"; e.onclick = () => openMenu("add"); fsx.append(e);
    } else {
      const tb = el("div", "ogf-chips ogf-types"); tb.setAttribute("role", "group"); tb.setAttribute("aria-label", "Show feeds of one type");
      const have = new Map(); state.feeds.forEach(f => have.set(typeOf_(f), (have.get(typeOf_(f)) || 0) + 1));
      [["all", "All"], ...Object.entries(OG_KIND_WORD)].filter(([t]) => t === "all" || have.has(t)).forEach(([t, w]) => {
        const b = el("button", "ogf-chip", w); b.type = "button"; b.setAttribute("aria-pressed", String(ft === t));
        if (t !== "all") b.append(el("span", "ogf-tn", String(have.get(t))));
        b.onclick = () => { state.ogFeedType = t; state.ogShutCats = new Set(); renderOgFilter(); };
        tb.append(b);
      });
      fsx.append(tb);
      if (!shown.length) fsx.append(el("p", "ogf-none", "No feeds of that type"));
    }
    const since = new Date().setHours(0, 0, 0, 0);
    const todayN = new Map(), newest = new Map();
    state.items.forEach(i => { newest.set(i.feedId, Math.max(newest.get(i.feedId) || 0, i.date || 0)); if ((i.date || 0) >= since && isNew(i)) todayN.set(i.feedId, (todayN.get(i.feedId) || 0) + 1); });
    // Eye buttons: hide a category or a publisher from the main feed (2 Dec 2026)
    const cats = hiddenCats();
    const eye = (hidden, label, flip) => {
      const b = el("button", "ogf-eye" + (hidden ? " off" : "")); b.type = "button"; b.setAttribute("aria-pressed", String(hidden));
      b.setAttribute("aria-label", (hidden ? "Show " : "Hide ") + label + (hidden ? " in your feed" : " from your feed"));
      b.innerHTML = hidden ? ICONS.eyeOff : ICONS.eye;
      b.onclick = e => { e.stopPropagation(); flip(); sourceMatch.cats = null; baseItems.memo = null; toast(hidden ? "SHOWING IN YOUR FEED" : "HIDDEN FROM YOUR FEED"); renderList(); renderOgFilter(); };
      return b;
    };
    const groups = new Map(), folderN = new Map();
    state.feeds.forEach(f => folderN.set(folderOf(f), (folderN.get(folderOf(f)) || 0) + 1));
    shown.forEach(f => { const g = folderOf(f); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(f); });
    const open = state.ogOpenCats || (state.ogOpenCats = new Set());
    const selFeed = view.source.startsWith("feed:") ? state.feeds.find(f => "feed:" + f.id === view.source) : null;
    if (selFeed && first) open.add(folderOf(selFeed));
    if (view.source.startsWith("folder:") && first) open.add(view.source.slice(7));
    [...groups.keys()].sort((a, b) => a === UNSORTED ? 1 : b === UNSORTED ? -1 : a.localeCompare(b)).forEach(g => {
      const fs = groups.get(g).sort((a, b) => (newest.get(b.id) || 0) - (newest.get(a.id) || 0));
      // Filtered by type: categories start open (tap to fold); otherwise as the person left them
      const shut = state.ogShutCats || (state.ogShutCats = new Set());
      const isOpen = ft === "all" ? open.has(g) : !shut.has(g), fresh = fs.some(f => todayN.get(f.id)), bad = fs.some(isTroubled);
      const catHidden = cats.has(g);
      const cat = el("div", "ogf-cat" + (catHidden ? " hid" : ""));
      const h = el("button", "ogf-cathead"); h.type = "button"; h.setAttribute("aria-expanded", String(isOpen));
      const nm = el("span", "ogf-catname", g);
      if (fresh){ const d = el("span", "ogf-dot", ""); d.setAttribute("aria-label", "new today"); nm.append(d); }
      if (bad){ const w = el("span", "ogf-dot bad", ""); w.setAttribute("aria-label", "a feed isn't working"); nm.append(w); }
      if (view.source === "folder:" + g || (selFeed && folderOf(selFeed) === g)) h.classList.add("on");
      h.append(nm, el("span", "ogf-n", String(fs.length)), el("span", "ogf-chev", isOpen ? "−" : "+"));
      h.onclick = () => { if (ft !== "all") isOpen ? shut.add(g) : shut.delete(g); else isOpen ? open.delete(g) : open.add(g); renderOgFilter(); };
      const hrow = el("div", "ogf-catrow");
      hrow.append(h, eye(catHidden, g, () => { const c = hiddenCats(); c.has(g) ? c.delete(g) : c.add(g); store.set("yf.hiddenCats", [...c]); }));
      cat.append(hrow);
      if (catHidden) cat.append(el("p", "ogf-hidnote", "Hidden from your feed · pick it here to read it"));
      if (isOpen){
        const allOn = view.source === "folder:" + g;
        const all = el("button", "ogf-all"); all.type = "button"; all.setAttribute("aria-pressed", String(allOn));
        all.textContent = allOn ? `Showing all of ${g}` : `Show all of ${g} · ${folderN.get(g) || fs.length}`;
        all.onclick = () => ogFilterSet("source", allOn ? "all" : "folder:" + g);
        cat.append(all);
        fs.forEach(f => {
          const on = view.source === "feed:" + f.id;
          const row = el("div", "ogf-feed" + (on ? " on" : "") + (isHiddenMain(f, cats) ? " hid" : ""));
          const pick = el("button", "ogf-pick"); pick.type = "button"; pick.setAttribute("aria-pressed", String(on));
          let sub;
          if (on) sub = "Only this feed";
          else if (f.paused) sub = "Paused";
          else if (f.hideMain) sub = "Hidden from your feed";
          else if (isTroubled(f)) sub = "Not working · edit for why";
          else { const n = todayN.get(f.id) || 0, last = newest.get(f.id); sub = [n ? `${n} new today` : "", last ? ago(last) : "Nothing yet"].filter(Boolean).join(" · "); }
          // What kind of feed, in the same words as WHAT KIND (READ / TOPICS / WATCH / LISTEN / TALK)
          const kind = el("span", "ogf-kind", OG_KIND_WORD[sourceType(f)] || "Read");
          const nm = el("span", "ogf-fname"); nm.append(document.createTextNode(f.title || "Feed"), kind);
          const txt = el("span", "ogf-ftxt"); txt.append(nm, el("span", "ogf-fsub" + (isTroubled(f) && !on ? " bad" : ""), sub));
          pick.append(srcIcon(f, 30), txt);
          pick.onclick = () => ogFilterSet("source", on ? "all" : "feed:" + f.id);
          const ed = el("button", "ogf-edit", "Edit"); ed.type = "button"; ed.setAttribute("aria-label", `Edit ${f.title || "feed"}`);
          ed.onclick = () => { openMenu("edit"); setTimeout(() => openEdit(f.id), 60); };
          // A publisher in a hidden category is already hidden: its own eye only shows once the category is shown
          row.append(pick, ...(catHidden ? [] : [eye(!!f.hideMain, f.title || "this feed", () => { f.hideMain ? delete f.hideMain : (f.hideMain = true); save(); })]), ed); cat.append(row);
        });
      }
      fsx.append(cat);
    });
    const fixed = INTERESTS.map(([n]) => n), custom = state.folders.filter(n => !fixed.includes(n));
    if (custom.length && ft === "all"){ const used = new Map([...groups].map(([g, fs]) => [g, fs.length])); fsx.append(manageCategories(custom, used)); }
  }
  // Footer
  const foot = el("div", "ogf-foot");
  const clr = el("button", "ogf-clear", "Clear"); clr.type = "button";
  clr.onclick = () => { Object.assign(view, {type: "all", source: "all", unread: false, from: VIEW_DEFAULT.from, sort: VIEW_DEFAULT.sort, q: ""}); state.topic = null; const w = p.querySelector("#ogWords"); if (w) w.value = ""; saveView(); state.shown = PAGE; snapLooked(); renderChips(); renderList(); renderFilterBar(); renderOgFilter(); };
  const n = visibleItems().length;
  const go = el("button", "ogf-show", `Show ${n}`); go.type = "button"; go.onclick = closeOgFilter;
  foot.append(clr, go); p.append(foot);
  p.scrollTop = keepScroll;
  if (first) (p.querySelector('.ogf-row[aria-pressed="true"]') || box).focus({preventScroll: true});
}
// "53M AGO", "2H AGO", "3D AGO", then the date
function ogAgo(ms){
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "JUST NOW";
  if (s < 3600) return Math.floor(s / 60) + "M AGO";
  if (s < 86400) return Math.floor(s / 3600) + "H AGO";
  if (s < 86400 * 7) return Math.floor(s / 86400) + "D AGO";
  return new Date(ms).toLocaleDateString(undefined, {day: "numeric", month: "short"}).toUpperCase();
}
function ogCard(it){
  const a = el("article", "card og");
  if (state.read.has(it.id)) a.classList.add("read");
  a.dataset.id = it.id;
  queueMicrotask(() => watchLook(a));
  const f = feedById(it.feedId), t = typeOf(it), isPod = !!it.audioUrl && !it.videoId;
  // Done (opened, watched, or a podcast played to the end) turns the slab white with grey pictures; just scrolling
  // past a story changes nothing. Saved keeps its colours.
  const done = isPod ? pod.played.has(it.id) : state.read.has(it.id);
  const seen = !view.saved && done;
  if (seen) a.classList.add("seen");
  if (isPod){ a.classList.add("pod"); a.setAttribute("aria-expanded", String(pod.open === it.id)); }
  // Logo shaped by type: websites square (favicon), channels and accounts round, podcasts rounded artwork
  const top = el("div", "og-top");
  const logo = ogLogo(f, {videos: "round", conversations: "round", audio: "tile"}[t] || "square");
  if (f) logo.onclick = e => { e.stopPropagation(); selectFeed(f.id); };
  top.append(logo);
  if (it.image && !isPod){
    const box = el("div", "og-pic" + (it.videoId ? " vid" : ""));
    const img = el("img"); img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
    // The frame takes the picture's own shape (within reason) so it isn't cropped
    const known = picShape.get(it.id); if (known) box.style.aspectRatio = known;
    img.onload = () => { const w = img.naturalWidth, hh = img.naturalHeight; if (w && hh){ const r = String(Math.min(2.2, Math.max(0.75, w / hh))); picShape.set(it.id, r); if (known !== r) box.style.aspectRatio = r; } };
    const tries = imageCandidates(it); let n = 0;
    img.onerror = () => { n++; if (n < tries.length) img.src = tries[n]; else box.remove(); };
    img.src = tries[0]; box.append(img);
    if (it.videoId) box.append(el("span", "og-play"));
    top.append(box);
  }
  a.append(top);
  const src = el("button", "og-src", (f && f.title) || it.feedTitle || ""); src.type = "button"; src.setAttribute("aria-hidden", "true"); src.tabIndex = -1;
  if (f) src.onclick = e => { e.stopPropagation(); selectFeed(f.id); };
  a.append(src);
  const len = itemDur(it), st = isPod ? podStatus(it.id) : null;
  const kind = it.videoId ? (isShortItem(it) ? "SHORT" : "WATCH") : isPod ? (st.played ? "PLAYED" : st.pos ? "CONTINUE" : "LISTEN")
    : t === "conversations" ? "TALK" : t === "topics" ? "TOPIC" : "READ";
  const left = st && st.pos && st.left ? String(st.left).toUpperCase() + " LEFT" : "";
  const doneWord = done && !isPod ? (it.videoId ? "WATCHED" : "OPENED") : "";
  const tag = [ogAgo(it.date || it.seen), kind, left || (len ? (it.videoId ? clockLen(len) : minsLen(len).toUpperCase()) : ""), isPod && isDownloaded(it.id) ? "DOWNLOADED" : "", isPod && watch.on.has(it.id) ? "ON WATCH" : "", doneWord].filter(Boolean).join(" / ");
  a.append(el("div", "og-tag", tag));
  // Sending to the watch: a live bar on the post itself (the long-press sheet starts it, so it must show here too)
  if (isPod && watch.link){ const w = el("div", "og-wsend"); w.dataset.watchTag = it.id; a.append(w); paintWatchTag(w, it.id); }
  const link = el(it.link ? "a" : "span", "cardlink");
  if (it.link){ link.href = it.link; link.target = "_blank"; link.rel = "noopener noreferrer"; }
  link.textContent = it.title || (it.summary || "").slice(0, 160);
  const h = el("h2", "og-title"); h.append(link); a.append(h);
  const go = e => {
    state.read.add(it.id); save(); a.classList.add("read"); renderChips();
    if (isPod){ e && e.preventDefault(); playEpisode(it); return true; }
    if (it.videoId && state.videoInApp){ e && e.preventDefault(); ogVideo(it); return true; }
    if (state.keepInBrowser && it.link){ const intent = browserIntent(it.link); if (intent){ e && e.preventDefault(); location.href = intent; return true; } }
    return false;
  };
  link.addEventListener("click", e => { go(e); });
  const acts = el("div", "og-acts");
  const main = el("button", "og-b main", isPod ? ogPodWord(it.id) : it.videoId ? "PLAY" : "OPEN");
  main.type = "button"; main.setAttribute("aria-label", main.textContent.toLowerCase() + ": " + (it.title || ""));
  if (isPod) main.dataset.ogPod = it.id;
  main.onclick = () => { if (!go(null) && it.link) link.click(); };
  // Podcasts have no picture, so the big LISTEN button sits in that space beside the artwork
  if (isPod){ main.classList.add("big"); top.append(main); } else acts.append(main);
  if (it.link || it.audioUrl){
    const on = isSaved(it.id);
    const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button"; sv.setAttribute("aria-pressed", String(on));
    sv.onclick = () => {
      const was = state.saved.find(x => x.id === it.id);
      toggleSave(it, null);
      const now = isSaved(it.id); sv.textContent = now ? "SAVED" : "SAVE"; sv.classList.toggle("on", now); sv.setAttribute("aria-pressed", String(now));
      if (!now && was) toast("REMOVED", {label: "UNDO", run: () => { if (!isSaved(was.id)){ state.saved.unshift(was); saveSaved(); renderChips(); renderList(); toast("PUT BACK"); } }});
      else if (now) toast("SAVED");
    };
    const sh = el("button", "og-b", "SHARE"); sh.type = "button"; sh.onclick = () => sharePost(it);
    acts.append(sv, sh);
    if (isPod && CAN_DOWNLOAD) acts.append(ogDlBtn(it));
  }
  a.append(acts);
  // Long press: ONLY THIS SOURCE / EDIT THIS SOURCE / COPY LINK
  let lp = 0, sx = 0, sy = 0, fired = false;
  a.addEventListener("pointerdown", e => { fired = false; sx = e.clientX; sy = e.clientY; clearTimeout(lp); lp = setTimeout(() => { fired = true; ogSheet(it); }, 550); });
  a.addEventListener("pointermove", e => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 10) clearTimeout(lp); });
  ["pointerup", "pointercancel", "pointerleave"].forEach(ev => a.addEventListener(ev, () => clearTimeout(lp)));
  a.addEventListener("click", e => { if (fired){ e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  a.addEventListener("contextmenu", e => e.preventDefault());
  return a;
}
const shortsGrid = () => view.type === "videos" && view.vkind === "shorts" && !state.hideShorts;
// The Videos | Shorts switch at the top of the Videos tab (only when there are Shorts)
function videoSwitch(){
  if (view.type !== "videos" || state.hideShorts) return null;
  const pool = view.saved ? state.saved : baseItems();
  const shorts = pool.filter(isShortItem).length, vids = pool.filter(i => i.videoId && !isShortItem(i)).length;
  if (!shorts && view.vkind !== "shorts") return null;
  const g = el("div", "vswitch"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Videos or Shorts");
  [["videos", "Videos", vids], ["shorts", "Shorts", shorts]].forEach(([k, label, n]) => {
    const b = el("button", null); b.type = "button"; b.setAttribute("aria-pressed", String(view.vkind === k));
    b.append(document.createTextNode(label), el("span", "n", String(n)));
    b.onclick = () => { if (view.vkind === k) return; view.vkind = k; saveView(); state.shown = PAGE; stopCardVideos(); renderList(); scrollFeedTop(); };
    g.append(b);
  });
  return g;
}
// If Android closes YourFeed in the background while a story is open in the browser tab, it starts again from
// scratch when you come back. Remember the story at the top of the screen and go back to it (within 30 minutes).
function firstOnScreen(){
  const bar = ($("#ogBar") || {}).getBoundingClientRect?.().bottom || 0;
  for (const c of document.querySelectorAll("#list > .card[data-id]")){ const r = c.getBoundingClientRect(); if (r.bottom > bar + 1) return {id: c.dataset.id, off: r.top}; }
  return null;
}
function notePlace(){
  if (window.scrollY < 200 || state.topic){ store.set("yf.place", null); return; }
  const f = firstOnScreen(); if (f) store.set("yf.place", {...f, t: Date.now(), v: JSON.stringify(view)});
}
document.addEventListener("visibilitychange", () => { if (document.hidden) notePlace(); });
addEventListener("pagehide", notePlace);
function restorePlace(tries = 0){
  try{ restorePlaceNow(tries); }catch{}
}
function restorePlaceNow(tries){
  const p = store.get("yf.place", null);
  if (!p || Date.now() - p.t > 30 * 60000 || p.v !== JSON.stringify(view)){ return; }
  if (window.scrollY > 50) return;                       // they've already moved
  const idx = listUnits().findIndex(u => u.it && u.it.id === p.id);
  if (idx < 0){ if (tries < 6) setTimeout(() => restorePlace(tries + 1), 500); return; }
  if (idx >= state.shown){ state.shown = idx + PAGE; renderListNow(); }
  const c = document.querySelector(`#list > .card[data-id="${CSS.escape(p.id)}"]`);
  if (c){ window.scrollBy(0, c.getBoundingClientRect().top - p.off); store.set("yf.place", null); }
}
setTimeout(restorePlace, 400);
// Redrawing the feed keeps your place: the first story on screen stays where it was. Views that should start at
// the top (a new filter, a topic, Saved) call scrollFeedTop() themselves afterwards.
function renderList(){
  const bar = ($("#ogBar") || {}).getBoundingClientRect?.().bottom || 0;
  let anchor = null, top = 0;
  const y = window.scrollY;
  if (y > 0){
    for (const c of document.querySelectorAll("#list > .card[data-id]")){
      const r = c.getBoundingClientRect();
      if (r.bottom > bar + 1){ anchor = c.dataset.id; top = r.top; break; }
    }
  }
  renderListNow();
  if (!y) return;
  const same = anchor && document.querySelector(`#list > .card[data-id="${CSS.escape(anchor)}"]`);
  if (same) window.scrollBy(0, same.getBoundingClientRect().top - top);
  else if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
}
function renderListNow(){
  const list = $("#list"); state.listStale = false;   // anything waiting is drawn now
  if (io) io.disconnect();
  list.textContent = "";
  list.classList.toggle("shortgrid", shortsGrid());
  const vs = videoSwitch(); if (vs) list.append(vs);
  if (state.topic && !view.saved){ list.append(topicPage(currentTopic())); return; }
  { const ts = trendStrip(); if (ts) list.append(ts); }
  const all = listUnits();
  if (!all.length){
    const e = el("div", "empty");
    if (view.saved && !state.saved.length){
      e.append(el("h3", null, "Nothing saved"), el("p", null, "Tap SAVE on any story to keep it here."));
      list.append(e); return;
    }
    if (state.busy && !state.items.length){
      for (let k = 0; k < 3; k++){ const sk = el("article", "card og skel"); sk.setAttribute("aria-hidden", "true");
        const tp = el("div", "og-top"); tp.append(el("span", "og-logo square"), el("div", "og-pic")); sk.append(tp, el("div", "og-src", "LOADING"), el("div", "og-tag", "…")); list.append(sk); }
      return;
    }
    if (state.busy && !state.items.length){ e.append(el("h3", null, "Loading your feeds…"), el("p", null, "This takes a few seconds the first time.")); }
    else if (!state.feeds.length){
      e.classList.add("welcome");
      const h = el("h3"); h.append(document.createTextNode("Everything you follow, "), el("span", "accent", "in one feed."));
      e.append(h, el("p", "curated", "Curated by you."),
        el("p", null, "You decide what you see. No recommended posts and no AI-generated channels you never followed: your feed is 100% yours."),
        el("p", null, "Search for websites, YouTube channels, social feeds, podcasts and news topics, and see them side by side in one simple feed. No account and no tracking: your list stays on your device."));
      const done = store.get("yf.onboarded", false);
      const go = el("button", "btn primary", done ? "Add your first feed" : "Get started"); go.type = "button";
      go.onclick = done ? () => { openMenu("add"); setTimeout(() => $("#addInput").focus(), 250); } : startOnboarding;
      const imp = el("button", "btn", "Import a list"); imp.type = "button"; imp.onclick = () => { openMenu("settings"); ogSetPage($("#sf-sources")); setTimeout(() => { $("#importBtn").scrollIntoView({block: "center"}); $("#importBtn").focus(); }, 250); };
      const row = el("div", "iorow welcome-acts"); row.append(go, imp); e.append(row);
    }
    else if (state.items.length && shortsGrid()){
      e.append(el("h3", null, "No Shorts right now"), el("p", null, "Shorts from the YouTube channels you follow will show here."));
    }
    else if (state.items.length){
      e.append(el("h3", null, "Nothing matches"), el("p", null, view.unread ? "You've seen everything here. Turn off Hide seen, or pick another type or source." : "No stories match this type or filter."));
      const b = el("button", "btn", "Clear filters"); b.type = "button";
      b.onclick = () => { Object.assign(view, VIEW_DEFAULT); setView("type", "all"); };
      e.append(b);
    }
    else { e.append(el("h3", null, "Nothing here yet"), el("p", null, "Try refreshing, or check the menu for sources that couldn't load.")); }
    list.append(e); return;
  }
  const help = !view.saved && TYPE_HELP[view.type];
  if (help && !store.get("yf.tabHelp", []).includes(view.type)){
    const b = el("div", "tabhelp"), ok = el("button", null, "Got it"); ok.type = "button";
    b.append(el("p", null, help), ok);
    ok.onclick = () => { store.set("yf.tabHelp", [...store.get("yf.tabHelp", []), view.type]); b.remove(); };
    list.append(b);
  }
  if (view.type === "audio" && !view.saved){ const c = continueListening(); if (c) list.append(c); }
  all.slice(0, state.shown).forEach(u => list.append(unitEl(u)));
  if (!isWide() && state.activeId) placeInline();
  placePodPanel();
  addSentinel(all.length);
}
// Episodes you've started and not finished, most recent first
// Every episode you've started, most recent first
function startedEpisodes(){
  const pool = new Map([...state.saved, ...state.items].filter(i => i.audioUrl && !i.videoId).map(i => [i.id, i]));
  return [...pool.values()].filter(i => podStatus(i.id).pos).sort((a, b) => (pod.last[b.id] || 0) - (pod.last[a.id] || 0));
}
function continueListening(){
  // The latest is on show, the rest drop down
  const eps = startedEpisodes();
  if (!eps.length) return null;
  const box = el("section", "cont"); box.setAttribute("aria-label", "Continue listening");
  box.append(el("h3", null, "Continue listening"));
  const rows = el("div", "cont-rows");
  eps.forEach((it, n) => {
    const st = podStatus(it.id), f = feedById(it.feedId) || {};
    const row = el("div", "cont-row");
    const b = el("button", "pod-btn"); b.type = "button"; b.innerHTML = ICONS.play; b.setAttribute("aria-label", "Continue " + it.title);
    b.onclick = () => playEpisode(it);
    const txt = el("div"); txt.style.minWidth = "0";
    txt.append(el("b", null, it.title), el("small", null, [f.title || it.feedTitle || "", st.left ? st.left + " left" : ""].filter(Boolean).join(" · ")));
    const bar = el("div", "cont-bar"), fill = el("i"); fill.style.width = st.dur ? Math.min(100, st.pos / st.dur * 100) + "%" : "8%"; bar.append(fill); txt.append(bar);
    if (n > 0 && !state.contOpen) row.hidden = true;
    // ✕ takes it off the list (forgets where you'd got to)
    const x = el("button", "cont-x"); x.type = "button"; x.innerHTML = ATTN_ICONS.dismiss; x.setAttribute("aria-label", "Remove from Continue listening: " + it.title); x.title = "Remove";
    x.onclick = () => {
      if (pod.item && pod.item.id === it.id) stopPod();
      delete pod.pos[it.id]; delete pod.last[it.id];
      store.set("tl.podPos", pod.pos); store.set("yf.podLast", pod.last);
      toast("Removed from Continue listening"); renderList();
    };
    row.append(b, txt, x); rows.append(row);
  });
  box.append(rows);
  if (eps.length > 1){
    const t = el("button", "cont-toggle"); t.type = "button";
    const label = () => { t.textContent = state.contOpen ? "Show less" : `${eps.length - 1} more started`; t.setAttribute("aria-expanded", String(!!state.contOpen)); };
    t.onclick = () => { state.contOpen = !state.contOpen; [...rows.children].forEach((r, i) => { if (i) r.hidden = !state.contOpen; }); label(); };
    label(); box.append(t);
  }
  return box;
}
function addSentinel(total){
  const list = $("#list");
  if (state.shown >= total){ list.append(el("div", "more", "END OF THE LIST. THAT IS ALL OF IT.")); return; }
  const s = el("div", "more", "Loading more…"); list.append(s);
  io = new IntersectionObserver(es => {
    if (!es.some(e => e.isIntersecting)) return;
    io.disconnect(); s.remove();
    const all = listUnits();
    all.slice(state.shown, state.shown + PAGE).forEach(u => list.append(unitEl(u)));
    state.shown += PAGE;
    addSentinel(all.length);
  }, {rootMargin: "600px"});
  io.observe(s);
}
function markActive(){
  document.querySelectorAll(".card").forEach(c => {
    c.classList.toggle("active", c.dataset.id === state.activeId);
    if (state.read.has(c.dataset.id)) c.classList.add("read");
  });
}

