// Sending episodes to the watch and keeping places in step (most recent change wins).

// The YourFeed watch app (Wear OS): episodes sent from here play on the watch without the phone. The Android app
// talks to the watch through YFNative (MainActivity → WatchLink.java); answers come back through window.yfWatch.
const watch = {link: !!(window.YFNative && window.YFNative.watchStatus), connected: false, name: "",
  on: new Set(store.get("yf.onWatch", [])), busy: {}, failed: {}, arm: {}, viaPhone: {},
  stopped: {}, lastPct: {}, lastMove: {}};
// A send that hasn't moved for this long is stopped by itself (shown as COULDN'T SEND, with RETRY)
const WATCH_STALL_MS = 3 * 60 * 1000;
state.dlWifi = store.get("yf.dlWifi", true); state.dlAutoDelete = store.get("yf.dlAutoDelete", true);

// ---- Send to watch ---------------------------------------------------------------------------------------------
// SEND TO WATCH (episode page, long-press sheet): downloads the episode first if it isn't on the phone, then sends
// the file and its details; the watch answers "saved" and the button reads ON WATCH (tap twice to remove it there).
function saveOnWatch(){ store.set("yf.onWatch", [...watch.on]); }
// Places in episodes on the watch: each side sends {id, posMs, at, played} and the most recent change wins.
function watchPlaces(){
  return [...watch.on].filter(id => pod.last[id]).map(id => ({id, posMs: (pod.pos[id] || 0) * 1000, at: pod.last[id], played: pod.played.has(id)}));
}
// Also runs with nothing left on the watch: episodes it finished and removed still report "played" back
function syncWatch(){ if (watch.link && window.YFNative.watchSync && (watch.on.size || watch.connected)) try{ window.YFNative.watchSync(JSON.stringify({places: watchPlaces(), autoRemove: store.get("yf.watchAutoRemove", true)})); }catch(e){ logError(e); } }
// After pausing or finishing an episode that's also on the watch, the watch gets the new place straight away
let watchSyncT = 0;
function syncWatchSoon(id){ if (!watch.link || !watch.on.has(id)) return; clearTimeout(watchSyncT); watchSyncT = setTimeout(syncWatch, 800); }
function renderWatchSettings(){
  const box = $("#watchSettings"); if (!box) return;
  box.hidden = !watch.link; if (!watch.link) return;
  $("#watchState").textContent = watch.connected ? "Connected: " + (watch.name || "your watch") : "No watch connected. Install YourFeed on your Wear OS watch and keep it near the phone.";
  const n = watch.on.size;
  $("#watchCount").textContent = n ? `${n} episode${n === 1 ? "" : "s"} on the watch` : "No episodes on the watch";
  const b = $("#watchClear"); b.disabled = !n;
  if (!b.dataset.arm) b.textContent = "Remove all from the watch";
}
// One-off (0.3.120): earlier watch builds saved the show's starting point (e.g. 1:00) as a place when an episode
// arrived and synced it back, so unplayed episodes on the watch looked started here. Drop places that are exactly the
// show's starting point for episodes on the watch.
function repairWatchStarts(){
  if (store.get("yf.watchStartFix", false)) return;
  let missing = false, changed = false;
  for (const id of watch.on){
    const it = itemById(id); if (!it){ missing = true; continue; }
    const sp = startPoint(feedById(it.feedId));
    if (sp && pod.pos[id] === sp && !(pod.item && pod.item.id === id)){ delete pod.pos[id]; delete pod.last[id]; changed = true; }
  }
  if (changed){ store.set("tl.podPos", pod.pos); store.set("yf.podLast", pod.last); refreshPodTags(); }
  if (!missing) store.set("yf.watchStartFix", true);
}
function takeWatchPlaces(list){
  let changed = false;
  for (const p of list || []){
    const id = p && p.id; if (!id || !(p.at > (pod.last[id] || 0))) continue;
    // An episode playing on the phone right now keeps its own place
    if (pod.item && pod.item.id === id && !pod.audio.paused) continue;
    if (p.played){ pod.played.add(id); delete pod.pos[id]; }
    else { pod.pos[id] = Math.floor((p.posMs || 0) / 1000); pod.played.delete(id); }
    pod.last[id] = p.at; changed = true;
    if (pod.item && pod.item.id === id && !p.played) try{ pod.audio.currentTime = pod.pos[id]; }catch{}
  }
  if (!changed) return;
  store.set("tl.podPos", pod.pos); store.set("yf.podLast", pod.last); store.set("yf.played", [...pod.played].slice(-500));
  refreshPodTags(); ogSyncPod(); renderList();
}
function checkWatch(){ if (watch.link) try{ window.YFNative.watchStatus(); }catch(e){ logError(e); } }
function watchWord(id){
  if (dl.busy[id] != null && watch.busy[id] === -1) return "DOWNLOADING " + dl.busy[id] + "%";
  if (watch.busy[id] != null) return watch.busy[id] >= 100 ? "FINISHING…" : watch.busy[id] === -1 ? "DOWNLOADING…" : "SENDING " + watch.busy[id] + "%";
  if (watch.on.has(id)) return watch.arm[id] ? "REMOVE FROM WATCH?" : "ON WATCH";
  return watch.failed[id] ? "RETRY SEND TO WATCH" : "SEND TO WATCH";
}
function paintWatch(b, id){
  const show = watch.link && (watch.connected || watch.on.has(id) || watch.busy[id] != null);
  b.hidden = !show;
  const busy = watch.busy[id] != null;
  b.textContent = watchWord(id) + (busy ? "  ✕" : "");
  b.classList.toggle("on", watch.on.has(id));
  b.setAttribute("aria-label", busy ? watchWord(id).toLowerCase() + ", tap to stop" : watchWord(id).toLowerCase());
}
function refreshWatchButtons(id){
  document.querySelectorAll(id ? `[data-watch-for="${CSS.escape(id)}"]` : "[data-watch-for]").forEach(b => paintWatch(b, b.dataset.watchFor));
  document.querySelectorAll(id ? `[data-watch-tag="${CSS.escape(id)}"]` : "[data-watch-tag]").forEach(w => paintWatchTag(w, w.dataset.watchTag));
}
// The bar on a feed post while an episode goes to the watch: "TO WATCH · SENDING 43%" with a fill, or a failure
function paintWatchTag(w, id){
  const busy = watch.busy[id] != null, failed = !busy && watch.failed[id];
  w.hidden = !busy && !failed;
  if (w.hidden) return;
  const pct = busy ? (watch.busy[id] === -1 ? (dl.busy[id] | 0) : watch.busy[id]) : 0;
  w.textContent = failed ? "COULDN'T SEND TO WATCH · HOLD TO RETRY" : "TO WATCH · " + watchWord(id);
  if (busy){
    const x = el("button", "og-wstop", "✕"); x.type = "button"; x.setAttribute("aria-label", "Stop sending to the watch");
    // pointerdown too: the post's long-press timer mustn't start from a tap on the ✕
    x.addEventListener("pointerdown", e => e.stopPropagation());
    x.onclick = e => { e.preventDefault(); e.stopPropagation(); stopWatchSend(id); };
    w.append(x);
  }
  w.style.setProperty("--p", Math.max(0, Math.min(100, pct)) + "%");
  w.classList.toggle("bad", !!failed);
}
function ogWatchBtn(it){
  const b = el("button", "og-b oge-watch"); b.type = "button"; b.dataset.watchFor = it.id;
  b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    if (watch.busy[it.id] != null){ stopWatchSend(it.id); return; }
    if (watch.on.has(it.id)){
      if (!watch.arm[it.id]){ watch.arm[it.id] = setTimeout(() => { delete watch.arm[it.id]; refreshWatchButtons(it.id); }, 3000); refreshWatchButtons(it.id); return; }
      clearTimeout(watch.arm[it.id]); delete watch.arm[it.id]; removeFromWatch(it); return;
    }
    sendToWatch(it);
  };
  paintWatch(b, it.id); return b;
}
// Stops sending an episode (the ✕, or no progress for 3 minutes): the watch stops downloading and throws away what
// it has, and a Bluetooth send from the phone ends. A phone download already under way can't be stopped; it finishes
// as an ordinary download on the phone, but isn't sent on.
function stopWatchSend(id, stalled){
  if (watch.busy[id] == null) return;
  watch.stopped[id] = Date.now();
  delete watch.busy[id]; delete watch.lastPct[id]; delete watch.lastMove[id];
  try{ if (window.YFNative.cancelWatch) window.YFNative.cancelWatch(id); }catch(e){ logError(e); }
  if (stalled){ watch.failed[id] = 1; logError("Send to watch stopped: no progress for 3 minutes"); }
  refreshWatchButtons(id);
  toast(stalled ? "SENDING STOPPED · NO PROGRESS FOR 3 MIN" : "STOPPED SENDING TO WATCH");
}
const stoppedLately = id => watch.stopped[id] && Date.now() - watch.stopped[id] < 10 * 60 * 1000;
if (watch.link) setInterval(() => {
  for (const id of Object.keys(watch.busy)){
    const pct = watch.busy[id] === -1 ? "d" + (dl.busy[id] | 0) : watch.busy[id];
    if (watch.lastPct[id] !== pct){ watch.lastPct[id] = pct; watch.lastMove[id] = Date.now(); continue; }
    if (Date.now() - (watch.lastMove[id] || Date.now()) > WATCH_STALL_MS) stopWatchSend(id, true);
  }
}, 15000);
// The watch downloads the episode itself from the podcast, over its own Wi-Fi when it can (sending the file from
// the phone goes over Bluetooth: ~40% of an episode in 5 min in testing). Only if the watch can't download it
// does the phone send the file (sendFileToWatch), downloading it here first if needed.
function sendToWatch(it){
  if (!watch.link || watch.busy[it.id] != null) return;
  delete watch.stopped[it.id];
  if (!window.YFNative.watchFetch || !it.audioUrl) return sendFileToWatch(it);
  delete watch.failed[it.id]; delete watch.viaPhone[it.id];
  const f = feedById(it.feedId);
  const meta = {
    id: it.id, url: it.audioUrl, title: it.title || "", show: (f && f.title) || "",
    lengthMs: Math.round((itemDur(it) || 0) * 1000),
    posMs: pod.played.has(it.id) ? 0 : Math.round((pod.pos[it.id] || 0) * 1000),
    startMs: Math.round(startPoint(f) * 1000),
  };
  watch.busy[it.id] = 0; refreshWatchButtons(it.id);
  try{ window.YFNative.watchFetch(JSON.stringify(meta)); }
  catch(e){ logError(e); delete watch.busy[it.id]; watch.failed[it.id] = 1; refreshWatchButtons(it.id); toast("COULDN'T SEND TO WATCH"); }
}
async function sendFileToWatch(it){
  if (!watch.link) return;
  watch.viaPhone[it.id] = 1;
  delete watch.failed[it.id];
  if (!isDownloaded(it.id)){
    // Downloaded on the phone first (Wi-Fi-only rule still applies), then sent
    watch.busy[it.id] = -1; refreshWatchButtons(it.id);
    await downloadEpisode(it);
    if (watch.stopped[it.id]) return;   // stopped while the phone was downloading: keep the download, don't send
    if (!isDownloaded(it.id)){ delete watch.busy[it.id]; refreshWatchButtons(it.id); return; }
  }
  const f = feedById(it.feedId), d = dl.list[it.id];
  const meta = {
    id: it.id, path: d.path, title: it.title || "", show: (f && f.title) || "",
    lengthMs: Math.round((itemDur(it) || 0) * 1000),
    posMs: pod.played.has(it.id) ? 0 : Math.round((pod.pos[it.id] || 0) * 1000),
    startMs: Math.round(startPoint(f) * 1000),
  };
  watch.busy[it.id] = 0; refreshWatchButtons(it.id);
  try{ window.YFNative.sendToWatch(JSON.stringify(meta)); }
  catch(e){ logError(e); delete watch.busy[it.id]; watch.failed[it.id] = 1; refreshWatchButtons(it.id); toast("COULDN'T SEND TO WATCH"); }
}
function removeFromWatch(it){
  try{ window.YFNative.removeFromWatch(it.id); }catch(e){ logError(e); }
  watch.on.delete(it.id); saveOnWatch(); refreshWatchButtons(it.id); refreshPodTags(); renderList();
  toast("REMOVED FROM WATCH");
}
// Answers from the watch (via MainActivity): status, list, progress, sent, saved, removed, failed
window.yfWatch = ev => {
  try{ handleWatch(ev); }catch(e){ logError(e); }
  try{ renderWatchSettings(); }catch(e){ logError(e); }
};
function handleWatch(ev){
  {
    const id = ev.id;
    if (ev.type === "status"){
      watch.connected = !!ev.connected; watch.name = ev.name || "";
      refreshWatchButtons();
    } else if (ev.type === "list"){
      watch.connected = true;
      watch.on = new Set(ev.ids || []); saveOnWatch(); refreshWatchButtons(); refreshPodTags(); renderList();
      repairWatchStarts();
      syncWatch();
    } else if (ev.type === "crash"){
      // The watch app closed unexpectedly: keep the details for Source health's "Recent app problems"
      logError("App crashed on the watch" + (ev.at ? " (" + new Date(ev.at).toLocaleString() + ")" : "") + ": " + String(ev.text || "").slice(0, 1400));
      toast("THE WATCH APP CLOSED UNEXPECTEDLY · DETAILS IN SOURCE HEALTH");
    } else if (ev.type === "places"){
      takeWatchPlaces(ev.places);
    } else if ((ev.type === "progress" || ev.type === "failed" || ev.type === "sent") && stoppedLately(id)){
      // a stopped send: ignore what was still on its way
    } else if (ev.type === "progress"){
      watch.busy[id] = Math.max(0, Math.min(100, ev.pct | 0)); refreshWatchButtons(id);
    } else if (ev.type === "sent"){
      watch.busy[id] = 100; refreshWatchButtons(id);
    } else if (ev.type === "saved"){
      delete watch.busy[id]; watch.on.add(id); saveOnWatch(); refreshWatchButtons(id); refreshPodTags(); renderList();
      const it = itemById(id); toast("ON YOUR WATCH" + (it && it.title ? ": " + it.title : ""));
    } else if (ev.type === "removed"){
      watch.on.delete(id); saveOnWatch(); refreshWatchButtons(id); refreshPodTags(); renderList();
      // Usually it was played to the end there: ask for the watch's places so "played" reaches the phone too
      clearTimeout(watchSyncT); watchSyncT = setTimeout(syncWatch, 800);
    } else if (ev.type === "failed"){
      delete watch.busy[id];
      // The watch couldn't download it itself: send the file from the phone instead (slower, over Bluetooth)
      const it = itemById(id);
      if (ev.phone && it && !watch.viaPhone[id]){ toast("THE WATCH COULDN'T DOWNLOAD IT · SENDING FROM THE PHONE"); sendFileToWatch(it); return; }
      watch.failed[id] = 1; refreshWatchButtons(id);
      toast("COULDN'T SEND TO WATCH" + (ev.why ? " · " + String(ev.why).toUpperCase().slice(0, 60) : ""));
      logError(new Error("Send to watch failed: " + (ev.why || "unknown")));
    }
  }
}
if (watch.link){
  // Settings → Content → Watch
  const ar = $("#watchAutoRemove");
  if (ar){ ar.checked = store.get("yf.watchAutoRemove", true); ar.onchange = e => { store.set("yf.watchAutoRemove", e.target.checked); syncWatch(); }; }
  const wc = $("#watchClear");
  if (wc) wc.onclick = () => {
    if (!wc.dataset.arm){ wc.dataset.arm = "1"; wc.textContent = "Tap again to remove all"; setTimeout(() => { delete wc.dataset.arm; renderWatchSettings(); }, 3000); return; }
    delete wc.dataset.arm;
    [...watch.on].forEach(id => { try{ window.YFNative.removeFromWatch(id); }catch(e){ logError(e); } });
    watch.on.clear(); saveOnWatch(); refreshWatchButtons(); refreshPodTags(); renderList(); renderWatchSettings();
    toast("REMOVED FROM WATCH");
  };
  renderWatchSettings();
  setTimeout(checkWatch, 4000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkWatch(); });
}
