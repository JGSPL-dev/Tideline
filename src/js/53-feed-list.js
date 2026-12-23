// The feed: colour slabs (ogCard), Shorts, Continue listening, keeping your place when redrawing, saving and sharing
// posts.

let io;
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
  // Long press (635 ms): ONLY THIS FEED / EDIT THIS FEED / MARK … / COPY LINK
  const LONG_PRESS_MS = 635;
  let lp = 0, sx = 0, sy = 0, fired = false;
  a.addEventListener("pointerdown", e => { fired = false; sx = e.clientX; sy = e.clientY; clearTimeout(lp); lp = setTimeout(() => { fired = true; ogSheet(it); }, LONG_PRESS_MS); });
  // Only moving or lifting the finger stops it. Android cancels the pointer when it starts its own long press, and when
  // scrolling starts, so the hold is followed with touch events too (they keep coming while the page scrolls).
  const moved = (x, y) => Math.abs(x - sx) + Math.abs(y - sy) > 10;
  a.addEventListener("pointermove", e => { if (moved(e.clientX, e.clientY)) clearTimeout(lp); });
  a.addEventListener("touchmove", e => { const t = e.touches[0]; if (t && moved(t.clientX, t.clientY)) clearTimeout(lp); }, {passive: true});
  ["pointerup", "touchend", "mouseleave"].forEach(ev => a.addEventListener(ev, () => clearTimeout(lp)));
  // No dragging of the post's links and pictures: Android would start a link drag (the floating link box) mid-hold
  a.addEventListener("dragstart", e => e.preventDefault());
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
