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
  b.textContent = watchWord(id);
  b.classList.toggle("on", watch.on.has(id));
  b.setAttribute("aria-label", watchWord(id).toLowerCase());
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
  w.style.setProperty("--p", Math.max(0, Math.min(100, pct)) + "%");
  w.classList.toggle("bad", !!failed);
}
function ogWatchBtn(it){
  const b = el("button", "og-b oge-watch"); b.type = "button"; b.dataset.watchFor = it.id;
  b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    if (watch.busy[it.id] != null) return;
    if (watch.on.has(it.id)){
      if (!watch.arm[it.id]){ watch.arm[it.id] = setTimeout(() => { delete watch.arm[it.id]; refreshWatchButtons(it.id); }, 3000); refreshWatchButtons(it.id); return; }
      clearTimeout(watch.arm[it.id]); delete watch.arm[it.id]; removeFromWatch(it); return;
    }
    sendToWatch(it);
  };
  paintWatch(b, it.id); return b;
}
// The watch downloads the episode itself from the podcast, over its own Wi-Fi when it can (sending the file from
// the phone goes over Bluetooth: ~40% of an episode in 5 min in testing). Only if the watch can't download it
// does the phone send the file (sendFileToWatch), downloading it here first if needed.
function sendToWatch(it){
  if (!watch.link || watch.busy[it.id] != null) return;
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
function renderDlSummary(){
  const box = $("#dlSummary"); if (!box) return;
  const ids = Object.keys(dl.list), mb = Math.round(ids.reduce((n, id) => n + (dl.list[id].size || 0), 0) / 1048576);
  $("#dlCount").textContent = ids.length ? `${ids.length} episode${ids.length === 1 ? "" : "s"} downloaded · ${mb} MB` : "No episodes downloaded";
  $("#dlClear").disabled = !ids.length;
}
function placePodPanel(){
  document.querySelectorAll("#list .pod-panel").forEach(n => n.remove());
  if (!pod.open) return;
  const card = cardFor(pod.open), it = itemById(pod.open);
  if (!card || !it) return;
  card.after(podControls(it, true));
  syncPod();
}
// Mini player along the bottom, on every page while an episode is loaded
function renderMini(){
  const m = $("#mini");
  ogStrip();
  const nb = $("#nowBtn"); if (nb){ nb.hidden = false; nb.classList.toggle("playing", !!pod.item && !pod.audio.paused); nb.classList.toggle("loaded", !!pod.item); }
  // Off-grid: the rail's Play button mirrors the strip (pause sign while playing)
  if (nb){ if (!nb.dataset.icon) nb.dataset.icon = nb.innerHTML; const never = !pod.item && !Object.keys(pod.pos).length && !pod.played.size;
    const want = never ? '<span class="og-playword">PLAY</span>' : pod.item && !pod.audio.paused ? ICONS.pause : nb.dataset.icon; if (nb.innerHTML !== want) nb.innerHTML = want; nb.setAttribute("aria-label", pod.item ? (pod.audio.paused ? "Play" : "Pause") + ". Hold for the episode page" : "Listen"); }
  if (!pod.item){ m.hidden = true; document.body.classList.remove("has-mini"); return; }
  m.hidden = false; document.body.classList.toggle("has-mini", !pod.stripHidden);
  const f = feedById(pod.item.feedId) || {};
  $("#miniTitle").textContent = pod.item.title;
  $("#miniSrc").textContent = f.title || "";
  const art = $("#miniArt"); art.textContent = "";
  const mpic = pod.item.image || f.icon;
  if (mpic){ const im = el("img"); im.alt = ""; im.referrerPolicy = "no-referrer"; im.src = mpic; im.onerror = () => im.remove(); art.append(im); }
}
let lastPosSave = 0;
function syncPod(){
  renderMini();
  const a = pod.audio, cur = pod.item && pod.item.id, playing = !!cur && !a.paused;
  const d = a.duration, t = a.currentTime;
  document.querySelectorAll("[data-pod-for]").forEach(box => {
    const mine = box.dataset.podFor === cur;
    const main = box.querySelector(".pod-btn.main");
    main.innerHTML = mine && playing ? ICONS.pause : ICONS.play;
    main.setAttribute("aria-label", mine && playing ? "Pause" : (mine ? "Play" : (pod.pos[box.dataset.podFor] ? "Resume" : "Play")));
    box.querySelectorAll(".pod-btn.back, .pod-btn.fwd").forEach(b => b.disabled = !mine);
    box.querySelector(".pod-btn.speed").textContent = pod.speed + "×";
    const range = box.querySelector(".pod-range");
    if (mine && d){ range.value = Math.round(t / d * 1000); box.querySelector(".cur").textContent = fmtTime(t); box.querySelector(".dur").textContent = "-" + fmtTime(d - t); range.setAttribute("aria-valuetext", `${fmtTime(t)} of ${fmtTime(d)}`); }
  });
  document.querySelectorAll("[data-pod-badge]").forEach(b => {
    const on = b.dataset.podBadge === cur && playing;
    b.innerHTML = on ? ICONS.pause : ICONS.play; b.classList.toggle("on", on);
    b.setAttribute("aria-label", (on ? "Pause " : "Play ") + (b.closest(".card")?.querySelector(".title")?.textContent || "episode"));
  });
  const mini = $("#mini");
  if (pod.item){
    $("#miniPlay").innerHTML = playing ? ICONS.pause : ICONS.play;
    $("#miniPlay").setAttribute("aria-label", playing ? "Pause" : "Play");
    $("#miniSpeed").textContent = pod.speed + "×";
    $("#miniProg").style.width = d ? (t / d * 100) + "%" : "0%";
    $("#miniTime").textContent = d ? `${fmtTime(t)} / ${fmtTime(d)}` : (a.readyState ? "" : "Loading…");
    mini.classList.toggle("playing", playing);
  }
  if ("mediaSession" in navigator && pod.item){
    try{ navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      if (d && isFinite(d)) navigator.mediaSession.setPositionState({duration: d, position: Math.min(t, d), playbackRate: a.playbackRate}); }catch{}
  }
  if (NativeMS && pod.item){
    const st = playing ? "playing" : "paused";
    if (st !== nmsState){ nmsState = st; nms("setPlaybackState", {playbackState: st}); nmsPosAt = 0; }
    if (d && isFinite(d) && Date.now() - nmsPosAt > 10000){ nmsPosAt = Date.now(); nms("setPositionState", {duration: d, position: Math.min(t, d), playbackRate: a.playbackRate || 1}); }
  }
  if (playing && Date.now() - lastPosSave > 5000){ lastPosSave = Date.now(); savePos(); }
  ogSyncPod();
}
// Native notification and lock-screen buttons
if (NativeMS){
  const on = (action, fn) => nms("setActionHandler", {action}, d => { fn(d || {}); syncPod(); });
  on("play", () => { if (pod.item) pod.audio.play().catch(() => {}); });
  on("pause", () => pod.audio.pause());
  on("seekbackward", () => skip(-BACK_S));
  on("seekforward", () => skip(FWD_S));
  on("seekto", d => { if (d.seekTime != null) pod.audio.currentTime = d.seekTime; });
  on("stop", () => stopPod());
}
// Stall guard: if an episode is meant to be playing but the clock hasn't moved (the stream
// dropped, or the phone froze the app), reconnect and carry on from the same spot.
function recoverPod(why){
  if (pod.item && (pod.retries || 0) >= 5 && why === "error"){ pod.failed = true; syncPod(); return; }
  if (!pod.item || (pod.retries || 0) >= 5) return;
  pod.retries = (pod.retries || 0) + 1;
  const a = pod.audio, t = a.currentTime || pod.pos[pod.item.id] || 0, src = podSrc(pod.item);
  a.addEventListener("loadedmetadata", () => { try{ a.currentTime = t; }catch{} }, {once: true});
  a.src = src; a.playbackRate = pod.speed;
  a.play().catch(() => {});
  pod.lastMove = Date.now();
}
function checkPod(){
  const a = pod.audio;
  if (!pod.item || a.paused || a.ended) return;
  if (a.currentTime !== pod.lastT){ pod.lastT = a.currentTime; pod.lastMove = Date.now(); if (a.currentTime > 0) pod.retries = 0; return; }
  const still = Date.now() - (pod.lastMove || 0);
  // Stuck for over a minute means Android stopped it (headphones gone, the app frozen in the background):
  // leave it paused rather than bursting into sound when YourFeed is next opened
  if (still > 60000){
    pod.audio.pause(); savePos(); syncPod();
    if (!document.hidden) toast("PAUSED · THE EPISODE STOPPED LOADING");
    return;
  }
  if (still > 20000) recoverPod("stalled");
}
setInterval(checkPod, 5000);
// The stall clock starts again whenever playing starts or the spot changes: a pause you chose (or a seek)
// isn't a stall. Without this, pressing play after a pause of over a minute paused again within 5 s
// if the stream took a moment to come back.
["play", "seeked"].forEach(ev => pod.audio.addEventListener(ev, () => { pod.lastT = pod.audio.currentTime; pod.lastMove = Date.now(); }));
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkPod(); });
// Headphones unplugged or Bluetooth disconnected (Android tells the app): pause, like every podcast app
window.yfNoisy = () => {
  const was = pod.item && !pod.audio.paused;
  if (was){ pod.audio.pause(); savePos(); syncPod(); }
  pauseAllVideos();
  if (was) toast("PAUSED · HEADPHONES DISCONNECTED");
};
pod.audio.addEventListener("error", () => {
  if (!pod.item || !pod.audio.getAttribute("src")) return;
  if (pod.local) localFailed(pod.item); else setTimeout(() => recoverPod("error"), 2000);
});
// The downloaded file wouldn't play. Only if the file is really gone is the download forgotten; otherwise it
// is tried once more, then this play streams (the download is kept for next time).
// For the browser tests only (tests/browser/test_downloads.py): podcast playback from outside the app's scope
window.__yfPod = {play: playEpisode, recover: recoverPod, get src(){ return pod.audio.src; }, isDownloaded};
async function localFailed(it){
  const d = dl.list[it.id];
  let there = false;
  try{ there = !!(d && FS() && (await FS().stat({path: d.path, directory: "DATA"})).size); }catch{}
  if (pod.item !== it) return;
  if (!there){
    delete dl.list[it.id]; saveDl(); refreshDlButtons(it.id); renderDlSummary(); refreshPodTags();
    logError && logError(new Error("Downloaded episode file missing: " + (it.title || "").slice(0, 60)));
    pod.streamOnly = it.id;
    toast(navigator.onLine === false ? "THE DOWNLOAD IS MISSING" : "THE DOWNLOAD IS MISSING · STREAMING INSTEAD");
  } else if (++pod.localErrs >= 2){
    logError && logError(new Error("Downloaded episode wouldn't play: " + (it.title || "").slice(0, 60)));
    pod.streamOnly = it.id;
    if (navigator.onLine !== false) toast("COULDN'T PLAY THE DOWNLOAD · STREAMING INSTEAD");
  }
  setTimeout(() => recoverPod("error"), 1000);
}
["play", "pause", "timeupdate", "loadedmetadata", "durationchange", "ratechange", "waiting", "playing"].forEach(ev => pod.audio.addEventListener(ev, syncPod));
pod.audio.addEventListener("ended", () => {
  if (!pod.item) return;
  const done = pod.item; markPlayed(done.id); refreshPodTags();
  // Saved episodes as a queue: the next one down in Saved → Audio
  let next = null;
  if (state.podQueue){
    const q = state.saved.filter(i => i.audioUrl && !i.videoId).sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
    const at = q.findIndex(i => i.id === done.id);
    if (at >= 0) next = q.slice(at + 1).find(i => !pod.played.has(i.id));
  }
  if (next){ toast("Up next: " + next.title); playEpisode(next); if ($("#articlePage").open && $("#articlePage").classList.contains("is-pod")) openPlayer(next); return; }
  // Nothing next: clear the finished episode away (mini player, lock screen, full-screen player)
  stopPod();
  if ($("#articlePage").open && $("#articlePage").classList.contains("is-pod")) $("#articlePage").close();
  renderMini();
  if (view.type === "audio" && !view.saved) renderList();
  toast("Finished: " + done.title);
});
// Update the Listen / Continue / Played labels on cards already on screen
function refreshPodTags(){
  document.querySelectorAll("#list .card.pod").forEach(c => {
    const it = itemById(c.dataset.id); const old = c.querySelector(".flags");
    if (it && old) old.replaceWith(flagsEl(it));
  });
}
pod.audio.addEventListener("pause", () => setTimeout(refreshPodTags, 50));
pod.audio.addEventListener("play", () => pauseAllVideos());
// Nothing should ever play once the player is closed
pod.audio.addEventListener("playing", () => { if (!pod.item) pod.audio.pause(); });
pod.audio.addEventListener("playing", () => { if (pod.failed){ pod.failed = false; syncPod(); } });
pod.audio.addEventListener("pause", savePos);
pod.audio.addEventListener("pause", () => { if (pod.item) syncWatchSoon(pod.item.id); });
addEventListener("pagehide", savePos);
$("#miniPlay").onclick = () => { if (pod.item) pod.audio.paused ? pod.audio.play().catch(() => {}) : pod.audio.pause(); };
$("#miniBack").onclick = () => skip(-BACK_S);
$("#miniFwd").onclick = () => skip(FWD_S);
$("#miniSpeed").onclick = cycleSpeed;
$("#miniClose").onclick = stopPod;
$("#miniInfo").onclick = () => { if (pod.item) openArticle(pod.item); };
$("#miniBack").innerHTML = ICONS.back; $("#miniFwd").innerHTML = ICONS.fwd; $("#miniClose").innerHTML = ICONS.close;

