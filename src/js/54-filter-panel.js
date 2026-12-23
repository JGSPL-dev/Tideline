// The FEEDS panel: find words, what kind, how far back, your feeds by category; own categories.

// Your own categories: rename, or move their sources into the fixed list
function manageCategories(custom, used){
  const d = el("details", "fb-manage"); d.append(el("summary", null, `Your own categories (${custom.length})`));
  if (state.manageOpen) d.open = true;
  d.addEventListener("toggle", () => { state.manageOpen = d.open; });
  custom.forEach(name => {
    const row = el("div", "fb-mrow");
    const inp = el("input", "fb-select"); inp.value = name; inp.setAttribute("aria-label", "Rename " + name);
    inp.onchange = () => {
      const nn = inp.value.trim().replace(/\s+/g, " ");
      if (!nn || nn === name) { inp.value = name; return; }
      const target = INTERESTS.map(([n]) => n).find(n => n.toLowerCase() === nn.toLowerCase()) || state.folders.find(n => n.toLowerCase() === nn.toLowerCase()) || nn;
      state.feeds.forEach(f => { if (f.folder === name){ f.folder = target; f.folderSet = true; } });
      state.folders = state.folders.filter(n => n !== name); if (!state.folders.includes(target)) state.folders.push(target);
      if (view.source === "folder:" + name) view.source = "folder:" + target;
      saveFolders(); save(); saveView(); toast(`Renamed to ${target}`); renderFeedList(); renderChips(); renderList();
    };
    const move = el("select", "fb-select"); move.setAttribute("aria-label", `Move ${name} into`);
    const m0 = el("option", null, `Move ${used.get(name) || 0} into…`); m0.value = ""; move.append(m0);
    const ma = el("option", null, "Sort them automatically"); ma.value = "*auto"; move.append(ma);
    INTERESTS.forEach(([n]) => { const o = el("option", null, n); o.value = n; move.append(o); });
    move.onchange = () => {
      if (!move.value) return;
      let moved = 0;
      state.feeds.forEach(f => {
        if (f.folder !== name) return;
        const c = move.value === "*auto" ? categorise(f, state.items.filter(i => i.feedId === f.id)) : move.value;
        f.folder = c ? makeFolder(c) : ""; f.folderSet = true; moved++;
      });
      state.folders = state.folders.filter(n => n !== name);
      if (view.source === "folder:" + name) view.source = "all";
      saveFolders(); save(); saveView();
      toast(`${moved} source${moved === 1 ? "" : "s"} moved; ${name} removed`);
      renderFeedList(); renderChips(); renderList();
    };
    row.append(inp, move); d.append(row);
  });
  return d;
}
$("#filterBtn").onclick = () => { $("#ogFilter") ? closeOgFilter() : openOgFilter(); };
$("#activeFilter").onclick = () => { state.topic = null; selectFeed("all"); };   // clears the source, the type and a topic
// (i)/(!) opens the summary; "Open Source health" goes to Settings with Needs attention unfolded
$("#infoBtn").onclick = e => { e.stopPropagation(); toggleStatusPop(); };
$("#healthLink").onclick = () => {
  toggleStatusPop(false);
  state.attnOpen = true; openMenu("settings"); ogSetPage($("#sf-sources")); renderAttention();
  setTimeout(() => { const b = $("#attnBox"); if (b && !b.hidden) b.scrollIntoView({block: "center"}); }, 250);
};
document.addEventListener("pointerdown", e => { const pop = $("#statusPop"); if (!pop.hidden && !pop.contains(e.target) && !$("#infoBtn").contains(e.target)){ toggleStatusPop(false); eatTap(); } });
// Tapping outside an open filter box or summary only closes it: that tap doesn't also open a post
let swallowTap = false;
const eatTap = () => { swallowTap = true; setTimeout(() => { swallowTap = false; }, 700); };
document.addEventListener("click", e => { if (swallowTap){ swallowTap = false; e.preventDefault(); e.stopPropagation(); } }, true);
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
