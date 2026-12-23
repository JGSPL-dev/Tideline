/* ---------- Android back button: close what's open, then go back to the main feed ---------- */
function goBack(){
  if (document.querySelector(".spot-tip")){ document.querySelectorAll(".spot,.spot-tip").forEach(n => n.remove()); return true; }
  const ob = document.querySelector("dialog.onboard[open]"); if (ob){ ob.close(); ob.remove(); return true; }
  if ($("#articlePage").open){ $("#articlePage").close(); return true; }
  if ($("#reportPage").open){ $("#reportPage").close(); return true; }
  if (dlg.open){
    if (editingId){ editingId = null; renderFeedList(); return true; }
    if ($("#panelSettings").classList.contains("og-sub")){ ogSetPage(null); return true; }
    menuBack(); return true;
  }
  if ($("#ogVideo")){ closeOgVideo(); return true; }
  if ($("#ogFilter")){ closeOgFilter(); return true; }
  if (document.querySelector(".og-sheet")){ document.querySelectorAll(".og-sheet").forEach(n => n.remove()); return true; }
  if (state.activeId){ closeViewer(); return true; }
  if (state.topic){ closeTopic(); return true; }
  if (view.source !== "all" || view.type !== "all" || view.saved){ view.source = "all"; view.type = "all"; view.saved = false; saveView(); state.shown = PAGE; renderChips(); renderStatus(); renderList(); scrollFeedTop(); return true; }
  return false;
}
if (IS_APP){
  const AppP = window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (AppP && AppP.addListener){
    // At the main feed, Back sends the app to the background (a podcast keeps playing) rather than closing it
    AppP.addListener("backButton", () => { if (!goBack() && AppP.minimizeApp) AppP.minimizeApp(); });
  }
}

