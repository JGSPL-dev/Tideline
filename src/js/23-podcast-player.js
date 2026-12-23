/* ---------- podcast player ---------- */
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
