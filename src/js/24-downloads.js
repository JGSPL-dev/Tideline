/* ---------- downloads for offline listening (app only) ----------
   Files go in the app's own storage; a downloaded episode is also saved, so it stays after the feed moves on.
   Played downloads are deleted (setting), and everything can be cleared in Settings. */
const FS = () => IS_APP && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
const FT = () => IS_APP && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.FileTransfer;
const CAN_DOWNLOAD = !!(IS_APP && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem && (window.Capacitor.Plugins.FileTransfer || window.Capacitor.Plugins.Filesystem.downloadFile));
const dl = {list: store.get("yf.downloads", {}), busy: {}, failed: {}};
// The YourFeed watch app (Wear OS): episodes sent from here play on the watch without the phone. The Android app
// talks to the watch through YFNative (MainActivity → WatchLink.java); answers come back through window.yfWatch.
const watch = {link: !!(window.YFNative && window.YFNative.watchStatus), connected: false, name: "",
  on: new Set(store.get("yf.onWatch", [])), busy: {}, failed: {}, arm: {}, viaPhone: {}};
state.dlWifi = store.get("yf.dlWifi", true); state.dlAutoDelete = store.get("yf.dlAutoDelete", true);
const saveDl = () => store.set("yf.downloads", dl.list);
const isDownloaded = id => !!dl.list[id];
// Where an episode plays from: the downloaded file whenever there is one (unless it failed this time), else the stream
function podSrc(it){
  const local = pod.streamOnly !== it.id && isDownloaded(it.id) && dlSrc(it.id);
  pod.local = !!local;
  return local || it.audioUrl;
}
const dlSrc = id => { const d = dl.list[id]; try{ return d && window.Capacitor.convertFileSrc(d.uri); }catch{ return null; } };
function dlName(it){ let h = 0; for (const c of it.id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return "episodes/" + h.toString(36) + "-" + Date.now().toString(36) + "." + (((it.audioUrl.match(/\.(mp3|m4a|aac|ogg|opus|wav)(\?|$)/i) || [])[1] || "mp3").toLowerCase()); }
async function downloadEpisode(it){
  if (!CAN_DOWNLOAD || dl.busy[it.id] || isDownloaded(it.id)) return;
  const c = navigator.connection;
  if (state.dlWifi && c && c.type === "cellular"){ toast("Downloads are set to Wi-Fi only (Settings → Podcasts)"); return; }
  const path = dlName(it);
  delete dl.failed[it.id];
  dl.busy[it.id] = 0; refreshDlButtons(it.id);
  let sub = null;
  try{
    const onProg = p => { if (!p || !p.contentLength) return; dl.busy[it.id] = Math.round(p.bytes / p.contentLength * 100); refreshDlButtons(it.id); };
    try{ await FS().mkdir({path: "episodes", directory: "DATA", recursive: true}); }catch{}
    const {uri} = await FS().getUri({path, directory: "DATA"});
    if (FT()){
      // Capacitor's File Transfer plugin: streams straight to the file, follows the podcast's redirects
      sub = await FT().addListener("progress", onProg);
      await FT().downloadFile({url: it.audioUrl, path: uri, progress: true});
    } else {
      sub = await FS().addListener("progress", onProg);
      await FS().downloadFile({url: it.audioUrl, path, directory: "DATA", recursive: true, progress: true});
    }
    let size = 0; try{ size = (await FS().stat({path, directory: "DATA"})).size || 0; }catch{}
    dl.list[it.id] = {path, uri, size, at: Date.now(), title: it.title};
    saveDl();
    if (!isSaved(it.id)) toggleSave(it, document.querySelector(`.card[data-id="${CSS.escape(it.id)}"] .cacts .cact`));   // keep it, even after it drops out of the feed
    toast("Downloaded: " + it.title);
  }catch(e){
    try{ await FS().deleteFile({path, directory: "DATA"}); }catch{}
    dl.failed[it.id] = 1;
    toast("Couldn't download that episode" + (e && e.message ? ": " + String(e.message).slice(0, 90) : ". Check your connection and try again"));
  }finally{
    delete dl.busy[it.id]; if (sub && sub.remove) sub.remove();
    refreshDlButtons(it.id); renderDlSummary(); refreshPodTags();
  }
}
async function deleteDownload(id, quiet){
  const d = dl.list[id]; if (!d) return;
  try{ await FS().deleteFile({path: d.path, directory: "DATA"}); }catch{}
  delete dl.list[id]; saveDl();
  if (!quiet) toast("Download removed");
  refreshDlButtons(id); renderDlSummary(); refreshPodTags();
}
const ICON_DL = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';
const ICON_DL_DONE = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>';
function paintDl(b, id){
  const busy = dl.busy[id];
  if (b.classList.contains("og-dl")){
    // Off-grid: DOWNLOAD, 43%, DOWNLOADED (filled; tap once more within 3 s to remove), RETRY
    const done = isDownloaded(id);
    b.textContent = busy != null ? busy + "%" : done ? (b.dataset.arm ? "REMOVE?" : "DOWNLOADED") : dl.failed[id] ? "RETRY" : "DOWNLOAD";
    b.classList.toggle("on", done);
    b.setAttribute("aria-label", busy != null ? `Downloading, ${busy} percent` : done ? (b.dataset.arm ? "Tap again to remove the download" : "Downloaded. Tap to remove") : "Download for offline listening");
    return;
  }
  if (b.classList.contains("dl-icon")){
    // Small icon next to Save and Share: arrow, then the percentage, then a tick when it's on the phone
    if (busy != null) b.innerHTML = `<span class="dl-pct">${busy}%</span>`;
    else b.innerHTML = isDownloaded(id) ? ICON_DL_DONE : ICON_DL;
    b.title = busy != null ? "Downloading" : isDownloaded(id) ? "Downloaded (tap to remove)" : "Download for offline listening";
    b.setAttribute("aria-label", busy != null ? `Downloading, ${busy} percent` : isDownloaded(id) ? "Downloaded. Tap to remove the download" : "Download for offline listening");
    b.classList.toggle("on", isDownloaded(id));
    return;
  }
  if (b.classList.contains("pp-dl")){
    // Player button: icon and a one-word label, like Save and Share
    b.innerHTML = busy != null ? `<span class="dl-pct">${busy}%</span>` : isDownloaded(id) ? ICON_DL_DONE : ICON_DL;
    b.append(el("span", null, busy != null ? "Downloading" : isDownloaded(id) ? "Downloaded" : "Download"));
    b.setAttribute("aria-label", busy != null ? `Downloading, ${busy} percent` : isDownloaded(id) ? "Downloaded. Tap to remove the download" : "Download for offline listening");
    b.classList.toggle("on", isDownloaded(id));
    return;
  }
  b.textContent = busy != null ? `Downloading ${busy}%` : isDownloaded(id) ? "Downloaded ✓ · Remove" : "Download";
  b.setAttribute("aria-label", busy != null ? `Downloading, ${busy} percent` : isDownloaded(id) ? "Downloaded. Tap to remove the download" : "Download for offline listening");
  b.classList.toggle("on", isDownloaded(id));
}
function refreshDlButtons(id){ document.querySelectorAll(`[data-dl-for="${CSS.escape(id)}"]`).forEach(b => paintDl(b, id)); refreshWatchButtons(id); }

