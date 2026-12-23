// The podcast player (pod, playEpisode): places, played, speed, skips, the phone's media controls, reconnecting and
// the stall guard.

// One player for the whole app: it keeps playing while you scroll, switch feeds or open other pages.
const pod = {audio: new Audio(), item: null, open: null, speed: store.get("tl.podSpeed", 1), pos: store.get("tl.podPos", {}),
  dur: store.get("yf.podDur", {}), last: store.get("yf.podLast", {}), played: new Set(store.get("yf.played", []))};
state.podQueue = store.get("yf.podQueue", true);
// Where you are with an episode: played to the end, part-way (with time left), or not started
function podStatus(id){
  if (pod.played.has(id)) return {played: true};
  const t = pod.pos[id] || 0, d = pod.dur[id] || 0;
  if (!t) return {};
  const left = d > t ? Math.max(1, Math.round((d - t) / 60)) : 0;
  return {pos: t, dur: d, left: left ? (left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${left} min`) : ""};
}
function markPlayed(id){
  if (state.dlAutoDelete && dl.list[id]) deleteDownload(id, true);
  pod.played.add(id); delete pod.pos[id]; pod.last[id] = Date.now();
  if (typeof syncWatchSoon === "function") syncWatchSoon(id);
  store.set("yf.played", [...pod.played].slice(-500)); store.set("tl.podPos", pod.pos);
}
pod.audio.preload = "metadata";
// In the Android app, a native media session runs a foreground service while an episode plays.
// Without it Android freezes the app in the background after a few minutes and the audio just stops.
const NativeMS = IS_APP && window.Capacitor ? ((window.Capacitor.Plugins && window.Capacitor.Plugins.MediaSession) || (window.Capacitor.registerPlugin && window.Capacitor.registerPlugin("MediaSession")) || null) : null;
const nms = (fn, ...args) => { try{ const r = NativeMS && NativeMS[fn] && NativeMS[fn](...args); if (r && r.catch) r.catch(() => {}); }catch{} };
let nmsState = "none", nmsPosAt = 0;
let BACK_S = store.get("yf.skipBack", 15), FWD_S = store.get("yf.skipFwd", 30);
const OG_SPEEDS = [1, 1.25, 1.5, 2];
const fmtTime = t => { if (!isFinite(t) || t < 0) t = 0; t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`; };
const ICONS = {
  play: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  pause: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none">15</text></svg>',
  fwd: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none">30</text></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
function savePos(){
  if (!pod.item) return;
  const t = pod.audio.currentTime || 0, d = pod.audio.duration || 0, id = pod.item.id;
  if (d && isFinite(d)){ pod.dur[id] = Math.round(d); }
  if (d && t > d - 15) markPlayed(id);
  // The time of a change is only stamped when the place really moved: re-saving a paused episode must not make an
  // old place look newer than one from the watch (most recent change wins)
  else if (t > 5){ const p = Math.floor(t); if (p !== pod.pos[id] || pod.played.has(id)){ pod.pos[id] = p; pod.last[id] = Date.now(); } pod.played.delete(id); }
  for (const m of [pod.dur, pod.last]){ const k = Object.keys(m); if (k.length > 300) k.slice(0, k.length - 300).forEach(x => delete m[x]); }
  store.set("yf.podDur", pod.dur); store.set("yf.podLast", pod.last);
  const keys = Object.keys(pod.pos); if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete pod.pos[k]);
  store.set("tl.podPos", pod.pos);
}
function playEpisode(it){
  if (pod.item && pod.item.id === it.id){ pod.audio.paused ? pod.audio.play().catch(() => {}) : pod.audio.pause(); return; }
  savePos();
  pod.item = it; pod.stripHidden = false;
  if (pod.played.has(it.id)){ pod.played.delete(it.id); store.set("yf.played", [...pod.played]); }
  // A downloaded episode always plays from the file on the phone (`podSrc`); every reconnect does too
  pod.streamOnly = null; pod.localErrs = 0;
  pod.audio.src = podSrc(it);
  { const ss = store.get("yf.startSpeed", 0); if (ss){ pod.speed = ss; store.set("tl.podSpeed", ss); } }
  pod.audio.playbackRate = pod.speed;
  // Where to start: where you left off, otherwise your chosen starting point (skips most intros and adverts at
  // the top; never past a third of a short episode)
  // The starting point is set per show (edit form → START NEW EPISODES AT, `f.startAt`)
  const startAt = pod.played.has(it.id) ? 0 : startPoint(feedById(it.feedId));
  const resume = pod.pos[it.id] || 0;
  if (resume) pod.audio.addEventListener("loadedmetadata", () => { pod.audio.currentTime = resume; }, {once: true});
  else if (startAt) pod.audio.addEventListener("loadedmetadata", () => { const d = pod.audio.duration; if (!isFinite(d) || d > startAt * 3) pod.audio.currentTime = startAt; }, {once: true});
  pod.audio.play().catch(() => {});
  pod.lastT = -1; pod.lastMove = Date.now(); pod.retries = 0; pod.failed = false;
  state.read.add(it.id); save(); renderChips();
  const card = cardFor(it.id); if (card) card.classList.add("read");
  setMediaSession(it);
  syncPod();
}
const skip = s => { if (!pod.item) return; pod.audio.currentTime = Math.max(0, Math.min((pod.audio.duration || 1e9) - 1, pod.audio.currentTime + s)); syncPod(); };
function cycleSpeed(){
  const list = OG_SPEEDS;
  pod.speed = list.at((list.indexOf(pod.speed) + 1) % list.length) || 1;
  pod.audio.playbackRate = pod.speed; store.set("tl.podSpeed", pod.speed); syncPod();
}
function stopPod(){
  // CLOSE means gone: the episode is unloaded, the strip and the phone's media notification go away.
  // Each step is guarded so one failing step (on some phones the WebView throws on media calls) can't
  // leave the bar on screen with the show merely paused.
  try{ savePos(); }catch{}
  pod.item = null; pod.failed = false;
  const a = pod.audio;
  try{ a.pause(); }catch{}
  try{ a.currentTime = 0; }catch{}
  try{ a.removeAttribute("src"); a.load(); }catch{}
  setTimeout(() => { if (!pod.item && !a.paused) try{ a.pause(); }catch{} }, 300);
  try{ if ("mediaSession" in navigator){ navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; } }catch{}
  nms("setPlaybackState", {playbackState: "none"}); nmsState = "none";
  { const st = $("#ogStrip"); if (st) st.remove(); }
  try{ syncPod(); }catch(e){ logError && logError(e); }
  try{ renderMini(); }catch{}
}
function setMediaSession(it){
  const f = feedById(it.feedId) || {};
  const art = it.image || f.icon;
  nms("setMetadata", {title: it.title || "", artist: f.title || "", album: "YourFeed", artwork: art ? [{src: art, sizes: "512x512"}] : []});
  if (!("mediaSession" in navigator)) return;
  try{
    navigator.mediaSession.metadata = new MediaMetadata({title: it.title, artist: f.title || "", album: "YourFeed",
      artwork: art ? [{src: art, sizes: "512x512"}] : []});
    navigator.mediaSession.setActionHandler("play", () => pod.audio.play());
    navigator.mediaSession.setActionHandler("pause", () => pod.audio.pause());
    navigator.mediaSession.setActionHandler("seekbackward", () => skip(-BACK_S));
    navigator.mediaSession.setActionHandler("seekforward", () => skip(FWD_S));
    navigator.mediaSession.setActionHandler("seekto", d => { if (d.seekTime != null) pod.audio.currentTime = d.seekTime; syncPod(); });
    // Headphone next/previous buttons: skip within the episode (the app handles these natively)
    if (!NativeMS){
      navigator.mediaSession.setActionHandler("nexttrack", () => skip(FWD_S));
      navigator.mediaSession.setActionHandler("previoustrack", () => skip(-BACK_S));
    }
  }catch{}
}
// Controls for one episode: used under the card in the feed and on the description page
function podControls(it, withDescription){
  const box = el("div", "pod-panel"); box.dataset.podFor = it.id;
  const row = el("div", "pod-row");
  const mk = (cls, label, html, fn) => { const b = el("button", "pod-btn " + cls); b.type = "button"; b.setAttribute("aria-label", label); b.innerHTML = html; b.onclick = e => { e.stopPropagation(); fn(); }; return b; };
  row.append(
    mk("back", `Back ${BACK_S} seconds`, ICONS.back, () => { if (pod.item && pod.item.id === it.id) skip(-BACK_S); }),
    mk("main", "Play", ICONS.play, () => playEpisode(it)),
    mk("fwd", `Forward ${FWD_S} seconds`, ICONS.fwd, () => { if (pod.item && pod.item.id === it.id) skip(FWD_S); }),
    mk("speed", "Playback speed", "", cycleSpeed)
  );
  const bar = el("div", "pod-bar");
  const t1 = el("span", "pod-t cur", fmtTime(pod.pos[it.id] || 0)), t2 = el("span", "pod-t dur", "");
  const range = el("input", "pod-range"); range.type = "range"; range.min = 0; range.max = 1000; range.value = 0; range.step = 1;
  range.setAttribute("aria-label", "Position in episode");
  range.oninput = () => { if (pod.item && pod.item.id === it.id && pod.audio.duration) pod.audio.currentTime = range.value / 1000 * pod.audio.duration; };
  bar.append(t1, range, t2);
  box.append(row, bar);
  return box;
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
