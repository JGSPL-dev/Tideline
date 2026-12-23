/* ---------- keyboard + layout ---------- */
document.addEventListener("keydown", e => {
  if (dlg.open || $("#articlePage").open || /input|textarea/i.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k !== "j" && k !== "k") return;
  const cards = [...document.querySelectorAll("#list .card")]; if (!cards.length) return;
  let i = cards.indexOf(document.activeElement && document.activeElement.closest(".card"));
  i = i < 0 ? 0 : Math.min(cards.length - 1, Math.max(0, i + (k === "j" ? 1 : -1)));
  const l = cards[i].querySelector(".cardlink"); if (l) l.focus(); cards[i].scrollIntoView({block: "nearest"});
});
let wasWide = isWide();
matchMedia("(min-width:900px)").addEventListener("change", () => {
  const now = isWide(); if (now === wasWide) return; wasWide = now;
  const id = state.activeId;
  document.querySelectorAll(".inline").forEach(n => n.remove());
  if (now){ if (viewerEl) $("#pane").replaceChildren(viewerEl); else renderPaneEmpty(); }
  else if (id) placeInline();
});
// Back-to-top button once you've scrolled a couple of screens down (the page scrolls on phones, the list on desktop)
{
  const tt = $("#toTop"), lst = $("#list");
  const check = () => { tt.hidden = Math.max(window.scrollY, lst.scrollTop) < innerHeight * 1.5; };
  addEventListener("scroll", check, {passive: true}); lst.addEventListener("scroll", check, {passive: true});
  tt.onclick = () => { window.scrollTo({top: 0, behavior: "smooth"}); lst.scrollTo({top: 0, behavior: "smooth"}); };
}
// Play button, always there: the episode that's loaded, else the last one you started (ready to continue), else the Audio feed
$("#nowBtn").onclick = () => {
  if (nowLong){ nowLong = false; return; }
  {
    if (pod.item){ pod.audio.paused ? pod.audio.play().catch(() => {}) : pod.audio.pause(); return; }
    const st = startedEpisodes()[0]; if (st){ playEpisode(st); return; }
  }
  const it = pod.item || startedEpisodes()[0];
  if (it){ openArticle(it); return; }
  view.saved = false; renderStatus();
  setView("type", "audio");
};
let nowLong = false;
{ let t = 0; const nb = $("#nowBtn");
  // Holding the rail's play button opens the full episode page (the bar comes back too, if it was hidden)
  const openFull = () => {
    const it = pod.item || startedEpisodes()[0]; if (!it) return;
    nowLong = true;
    if ($("#articlePage").open && $("#articlePage").classList.contains("og-ep")) return;
    try{ ogEpisode(it); }catch(e){ logError(e); }
    if (pod.stripHidden){ pod.stripHidden = false; try{ ogStrip(); }catch{} }
  };
  nb.addEventListener("pointerdown", () => { nowLong = false; clearTimeout(t); t = setTimeout(openFull, 550); });
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => nb.addEventListener(ev, () => clearTimeout(t)));
  // Android's own long press arrives as a context menu: treat it the same
  nb.addEventListener("contextmenu", e => { e.preventDefault(); clearTimeout(t); openFull(); }); }
$("#savedBtn").onclick = () => {
  view.saved = !view.saved; view.type = "all"; saveView(); state.shown = PAGE;
  renderChips(); renderStatus(); renderList(); scrollFeedTop();
};
$("#refresh").onclick = async () => {
  if (state.busy) return;
  state.baseline = Date.now(); store.set("tl.baseline", state.baseline);
  snapLooked(); state.shown = PAGE; if (!videoInList()) renderList(); renderChips();
  await refreshAll(true);
  if (state.note === "upToDate") setTimeout(() => { state.note = ""; renderStatus(); }, 4000);
};
$("#chips").addEventListener("scroll", updateChipFades, {passive: true});
$("#chips").addEventListener("wheel", e => { const c = e.currentTarget; if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && c.scrollWidth > c.clientWidth){ e.preventDefault(); c.scrollLeft += e.deltaY; } }, {passive: false});
addEventListener("resize", updateChipFades);
setInterval(renderStatus, 60000);
setInterval(() => { if (document.visibilityState === "visible" && soonestCheck() <= Date.now()) refreshAll(); }, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && soonestCheck() <= Date.now()) refreshAll(); });

