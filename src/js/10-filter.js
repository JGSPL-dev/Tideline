/* ---------- filter box ---------- */
function setView(k, v, focusId){
  if (k === "source" || k === "saved") state.topic = null;
  view[k] = v; saveView(); state.shown = PAGE; snapLooked();
  renderChips(); renderList(); scrollFeedTop();
  if (focusId){ const b = document.getElementById(focusId); if (b) b.focus(); }
}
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

