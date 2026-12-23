// Picking a feed, the status line and health light, the strip's heading.

// Any new (not seen) post from today, for the menu's dots
function newToday(feedId){
  const since = new Date().setHours(0, 0, 0, 0);
  return state.items.some(i => i.feedId === feedId && (i.date || 0) >= since && isNew(i));
}
function scrollFeedTop(){ window.scrollTo({top: 0}); $("#list").scrollTop = 0; }
// Show one source, folder or platform ("all" for everything)
function selectFeed(src){
  state.topic = null;
  view.source = src === "all" || /^(feed|folder|platform):/.test(src) ? src : "feed:" + src;
  view.type = "all"; view.saved = false;
  saveView(); state.shown = PAGE; snapLooked();
  renderChips(); renderStatus(); renderList(); scrollFeedTop();
}
function renderChips(){
  checkView();
  const c = $("#chips"); const keep = c.scrollLeft; c.textContent = "";
  const base = baseItems();
  const present = new Set(state.items.map(typeOf));
  const sb = $("#savedBtn"), sc = $("#savedCount");
  sb.setAttribute("aria-pressed", String(!!view.saved));
  sb.setAttribute("aria-label", view.saved ? "Back to your feed" : `Saved posts, ${state.saved.length}`);
  sc.hidden = !state.saved.length || view.saved; sc.textContent = state.saved.length > 99 ? "99+" : String(state.saved.length);
  sb.setAttribute("aria-label", view.saved ? "Back to your feed" : `Saved, ${state.saved.length} item${state.saved.length === 1 ? "" : "s"}`);
  if (view.saved){
    // Saved: the same tabs, counting saved posts of each kind
    const kinds = new Set(state.saved.map(typeOf));
    TYPES.forEach(([k, label]) => {
      if (k !== "all" && !kinds.has(k) && view.type !== k) return;
      const n = k === "all" ? state.saved.length : state.saved.filter(i => typeOf(i) === k).length;
      const b = el("button", "chip saved-tab"); b.type = "button";
      b.setAttribute("aria-pressed", String(view.type === k));
      b.setAttribute("aria-label", `Saved ${label.toLowerCase()}, ${n}`);
      b.append(document.createTextNode(k === "all" ? "All saved" : label), el("span", "count zero", String(n)));
      b.onclick = () => setView("type", k);
      c.append(b);
    });
    c.scrollLeft = keep; updateChipFades(); renderFilterBar(); return;
  }
  TYPES.forEach(([k, label]) => {
    if (k !== "all" && !present.has(k) && view.type !== k) return;
    const its = k === "all" ? base : base.filter(i => typeOf(i) === k);
    const n = its.filter(isNew).length;
    const b = el("button", "chip" + (n ? "" : " zero"));
    b.type = "button";
    b.setAttribute("aria-pressed", String(view.type === k));
    b.setAttribute("aria-label", `${label}, ${n ? n + " new" : "no new stories"}`);
    b.append(document.createTextNode(label));
    b.append(el("span", "count", String(n)));
    b.onclick = () => setView("type", k);
    c.append(b);
  });
  c.scrollLeft = keep;
  const on = c.querySelector('[aria-pressed="true"]');
  if (on){
    const cr = c.getBoundingClientRect(), r = on.getBoundingClientRect();
    if (r.left < cr.left + 16 || r.right > cr.right - 16) c.scrollLeft += (r.left + r.width / 2) - (cr.left + cr.width / 2);
  }
  updateChipFades();
  renderFilterBar();
}
function updateChipFades(){
  const c = $("#chips");
  c.classList.toggle("fade-l", c.scrollLeft > 4);
  c.classList.toggle("fade-r", c.scrollLeft + c.clientWidth < c.scrollWidth - 4);
}
function renderStatus(){
  paintHealth();
  const s = $("#status"); s.textContent = "";
  if (view.saved){ s.append(el("span", "savedhead", `Saved · ${state.saved.length} post${state.saved.length === 1 ? "" : "s"}, kept until you remove them`)); return; }
  if (state.busy){ s.append(el("span", "hdot idle"), document.createTextNode("Checking for new stories…")); return; }
  const n = state.feeds.length;
  if (!n){ s.append(document.createTextNode("No sources yet")); return; }
  const troubled = state.feeds.filter(isTroubled), bad = troubled.filter(f => !f.dismissed).length, down = troubled.length;
  if (bad === n){ s.append(el("span", "hdot warn"), el("b", null, "Couldn't reach any sources."), document.createTextNode(" Check you're online, then tap refresh.")); return; }
  // Dismissed problems lose the warning dot, but the count stays honest
  s.append(el("span", "hdot" + (bad ? " warn" : "")));
  s.append(document.createTextNode(down ? `${n - down} of ${n} sources working` : `All ${n} source${n === 1 ? "" : "s"} working`));
  if (state.note === "upToDate"){
    const next = soonestCheck(), mins = Math.max(1, Math.ceil((next - Date.now()) / 60000));
    s.append(document.createTextNode(next > Date.now() ? ` · up to date, next check in ${mins} min` : " · up to date"));
  } else if (state.lastUpdated) s.append(document.createTextNode(` · ${ago(state.lastUpdated)}`));
  if (redditGone() && state.feeds.some(isRedditFeed)) s.append(el("p", "pop-note", "Reddit no longer offers feeds. Remove your Reddit sources in Your feeds."));
  // With problems, name them (plain words); the full detail is in Source health
  const issues = troubled.filter(f => !f.dismissed);
  if (issues.length){
    const ul = el("ul", "pop-issues");
    issues.slice(0, 4).forEach(f => { const li = el("li"); li.append(el("b", null, f.title || "A source"), document.createTextNode(" " + plainTrouble(f))); ul.append(li); });
    if (issues.length > 4) ul.append(el("li", null, `and ${issues.length - 4} more`));
    s.append(ul);
  }
  // YouTube pauses and backup routes fix themselves: they're in Source health, not here
}
// The light in the refresh button and the (i)/(!) box beside it
function paintHealth(){
  const dot = $("#healthDot"), ib = $("#infoBtn"), link = $("#healthLink");
  const bad = state.feeds.filter(f => isTroubled(f) && !f.dismissed).length;
  const idle = state.busy || !state.feeds.length;
  dot.className = "hdot" + (idle ? " idle" : bad ? " warn" : "");
  ib.className = "infobtn" + (bad ? " warn" : idle ? " idle" : "");
  ib.textContent = bad ? "!" : "i";
  const os = $("#ogStatus");
  { const rf = $("#refresh"); if (rf) rf.classList.toggle("spin", !!state.busy); }
  if (os){
    os.textContent = "";
    const off = navigator.onLine === false;
    const pr = state.progress;
    os.append(el("span", "og-dot" + (off ? " off" : state.busy ? " busy" : bad ? " warn" : "")),
      document.createTextNode(off ? "OFFLINE" : state.busy ? (pr ? `CHECKING ${pr.done}/${pr.total}` : "CHECKING") : bad ? `${bad} NOT WORKING` : "ALL OK" + (state.lastUpdated ? " · " + ogAgo(state.lastUpdated) : "")));
    os.setAttribute("aria-label", ib.getAttribute("aria-label"));
  }
  ib.setAttribute("aria-label", bad ? `${bad} source${bad === 1 ? " needs" : "s need"} attention. Show summary` : "All sources working. Show summary");
  link.hidden = !bad;
}
function toggleStatusPop(open){
  const pop = $("#statusPop"), ib = $("#infoBtn");
  open = open == null ? pop.hidden : open;
  pop.hidden = !open; ib.setAttribute("aria-expanded", String(open));
}
function renderFilterBar(){
  const pill = $("#activeFilter");
  const typeName = ({articles: "Read", topics: "Topics", videos: "Watch", audio: "Listen", conversations: "Talk"})[view.type];
  const label = [typeName, state.topic ? "Trending: " + state.topic.label : view.source !== "all" ? sourceLabel() : ""].filter(Boolean).join(" · ");
  if (!label){ pill.hidden = true; }
  else {
    pill.hidden = false; pill.textContent = "";
    pill.append(el("span", null, label));
    pill.insertAdjacentHTML("beforeend", '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>');
    pill.setAttribute("aria-label", `Showing ${label}. Show everything`);
  }
  const n = (view.type !== "all" ? 1 : 0) + (view.unread ? 1 : 0) + (view.source !== "all" ? 1 : 0) + (view.from !== "week" ? 1 : 0) + (view.sort !== "newest" ? 1 : 0) + (String(view.q || "").trim() ? 1 : 0);
  const oh = $("#ogHead");
  if (oh){
    const head = [view.saved ? "SAVED" : typeName ? typeName.toUpperCase() : (view.source !== "all" || state.topic ? "" : "EVERYTHING"), state.topic ? state.topic.label.toUpperCase() : view.source !== "all" ? sourceLabel().toUpperCase() : ""].filter(Boolean);
    if (!state.topic){ try{ head.push(String(visibleItems().length)); }catch{} }
    oh.textContent = head.join(" · ");
    const clr = $("#ogClear");
    if (clr){ const on = n > 0 || !!state.topic; clr.hidden = !(on || view.saved); clr.textContent = view.saved && !on ? "BACK TO FEED" : "CLEAR"; }
  }
  const fc = $("#filterCount"); fc.hidden = !n; fc.textContent = String(n);
  $("#filterBtn").setAttribute("aria-label", n ? `Feeds and filters, ${n} on` : "Feeds and filters");
}
