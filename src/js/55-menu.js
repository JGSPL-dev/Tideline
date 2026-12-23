// The menu screens (add, edit, settings): opening, going back, titles and settings pages.

const dlg = $("#dlg");
let editingId = null;
const ICON_EDIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
const ICON_BIN = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>';
const ICON_CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function setMsg(t, err){ const m = $("#addMsg"); m.textContent = t; m.classList.toggle("err", !!err); }
function showTab(which){
  const feeds = which !== "settings";
  store.set("yf.menuTab", feeds ? "feeds" : "settings"); ogSetPage(null);
  $("#panelFeeds").hidden = !feeds; $("#panelSettings").hidden = feeds;
  [["#tab-feeds", feeds], ["#tab-settings", !feeds]].forEach(([id, on]) => { $(id).setAttribute("aria-selected", String(on)); $(id).setAttribute("aria-pressed", String(on)); });
  if (feeds){ renderFeedList(); }
  else { renderDesign(); $("#keepBrowser").checked = state.keepInBrowser; $("#videoInApp").checked = state.videoInApp; $("#hideShorts").checked = state.hideShorts; $("#showTrending").checked = store.get("yf.trending", true); $("#podQueue").checked = state.podQueue; $("#proxyInput").value = state.service || SERVICE_DEFAULT; }
}
const MENU_TITLES = {add: "Add a feed", edit: "Edit feed", settings: "Settings"};
function openMenu(tab){
  // Three screens: add a feed, edit feeds (from the FEEDS panel), settings (the gear)
  const mode = tab === "settings" ? "settings" : tab === "edit" ? "edit" : "add";
  dlg.dataset.mode = mode; $("#ogMenuTitle").textContent = MENU_TITLES[mode];
  dlg.setAttribute("aria-label", MENU_TITLES[mode]);
  $("#ogMenuBack").textContent = mode === "settings" ? "Back to the feed" : "Back to feeds";
  setMsg(""); showTab(mode === "settings" ? "settings" : "feeds");
  // Start clean: no leftover search, no source open for editing
  if ($("#addInput").value || search.q){ $("#addInput").value = ""; $("#addBtn").textContent = "Add"; search.q = ""; search.seq++; renderTopResults(); }
  if (editingId){ editingId = null; renderFeedList(); }
  dlg.classList.remove("closing");
  closeOgFilter(); if (!dlg.open) dlg.show();
  // Don't open the keyboard by itself: focus the menu, not the search box
  if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)){ document.activeElement.blur(); dlg.tabIndex = -1; dlg.focus({preventScroll: true}); }
  $("#manage").setAttribute("aria-expanded", String(mode === "settings"));
}
// Add and edit screens come from the FEEDS panel, so going back returns there
function menuBack(){ const toPanel = dlg.dataset.mode !== "settings"; closeMenu(); if (toPanel) openOgFilter(); }
function closeMenu(){
  if (!dlg.open || dlg.classList.contains("closing")) return;
  const done = () => { if (!dlg.classList.contains("closing")) return; dlg.classList.remove("closing"); dlg.close(); };
  if (matchMedia("(prefers-reduced-motion:reduce)").matches){ dlg.close(); return; }
  dlg.classList.add("closing"); setTimeout(done, 180);
}
const menuShowing = () => dlg.open && !dlg.classList.contains("closing");
dlg.addEventListener("close", () => {
  $("#manage").setAttribute("aria-expanded", "false");
  // The "Added to X · Change" note is for the moment you add something: gone once the menu closes
  const fn = $("#addFolder"); fn.hidden = true; fn.textContent = "";
});
dlg.addEventListener("cancel", e => { e.preventDefault(); closeMenu(); });
$("#manage").onclick = () => { if (menuShowing() && dlg.dataset.mode === "settings") closeMenu(); else openMenu("settings"); };
$("#ogMenuBack").onclick = menuBack;
$("#ogSetBack").onclick = () => ogSetPage(null);
// Off-grid settings: six rows, each opens as a page inside the panel
function ogSetPage(d){
  const ps = $("#panelSettings");
  document.querySelectorAll(".setfold").forEach(x => { if (x !== d) x.open = false; });
  ps.classList.toggle("og-sub", !!d);
  if (d){ d.open = true; ps.scrollTop = 0; dlg.querySelector(".dlg").scrollTop = 0; $("#ogSetBack").focus({preventScroll: true}); }
}
document.querySelectorAll(".setfold > summary").forEach(sm => sm.addEventListener("click", e => {
  e.preventDefault(); const d = sm.parentElement; ogSetPage(d.open ? null : d);
}));
$("#dlgClose").onclick = closeMenu;
$("#tab-feeds").onclick = () => showTab("feeds");
$("#tab-settings").onclick = () => showTab("settings");
dlg.addEventListener("click", e => { if (e.target === dlg) closeMenu(); });
// When a box is tapped, keep it in view above the keyboard
dlg.addEventListener("focusin", e => {
  if (!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || /checkbox|radio/.test(e.target.type)) return;
  const t = e.target, form = t.closest(".editform");
  const fit = () => {
    if (document.activeElement !== t) return;
    // Editing a source: line the keyboard up just above "Health", so all three boxes stay in view
    const health = form && form.querySelector(".ef-health");
    if (health){
      const vh = window.visualViewport ? window.visualViewport.height : innerHeight;
      let sc = form.parentElement; while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      const d = health.getBoundingClientRect().top - (vh - 8);
      const formTop = form.getBoundingClientRect().top;
      // never push the top of the form off the screen
      const move = Math.min(d, formTop - 8);
      if (sc && sc !== document.body) sc.scrollBy({top: move, behavior: "smooth"}); else window.scrollBy({top: move, behavior: "smooth"});
      return;
    }
    t.scrollIntoView({block: "center", behavior: "smooth"});
  };
  setTimeout(fit, 350);
  // the keyboard may still be opening: fit again once the screen has resized
  if (window.visualViewport) window.visualViewport.addEventListener("resize", () => setTimeout(fit, 60), {once: true});
});
$("#showTrending").addEventListener("change", e => { store.set("yf.trending", e.target.checked); renderList(); });
$("#hideShorts").addEventListener("change", e => { state.hideShorts = e.target.checked; store.set("yf.hideShorts", state.hideShorts); state.shown = PAGE; renderChips(); renderList(); });
$("#videoInApp").addEventListener("change", e => { state.videoInApp = e.target.checked; store.set("yf.videoInApp", state.videoInApp); });
