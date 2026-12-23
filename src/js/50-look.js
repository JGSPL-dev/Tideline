// The rail and top strip: placing the controls, which thumb, the long-press sheet, pull to check, and "N NEW · TAP TO SEE".

/* Off-grid look (Settings → Look → Style)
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
  // A see-through cover over the feed while the sheet is open: tapping the feed only closes the sheet, so the tap
  // can't open or play the story underneath. The rail stays usable (a tap there closes the sheet too, below).
  const cover = el("div", "og-sheetcover"); cover.setAttribute("aria-hidden", "true");
  cover.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); sh.remove(); });
  sh.append(cover);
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
      if (watch.busy[it.id] != null) add("STOP SENDING TO WATCH", () => stopWatchSend(it.id));
      else add(watch.on.has(it.id) ? "REMOVE FROM WATCH" : "SEND TO WATCH", () => watch.on.has(it.id) ? removeFromWatch(it) : sendToWatch(it));  } else {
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
