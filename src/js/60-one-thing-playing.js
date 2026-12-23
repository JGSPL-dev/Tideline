// One thing plays at a time: YouTube players are told to pause when something else starts, and the screen stays on
// while a video plays.

/* one thing playing at a time
   YouTube players are told what to do with postMessage (enablejsapi=1) and report back when they start playing. */
const ytCmd = (f, func) => { try{ f.contentWindow.postMessage(JSON.stringify({event: "command", func, args: []}), "*"); }catch{} };
function pauseAllVideos(except){ document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]').forEach(f => { if (f !== except) ytCmd(f, "pauseVideo"); }); }
function watchVideo(f){
  // Ask the player to send its state changes to us
  f.addEventListener("load", () => { try{ f.contentWindow.postMessage(JSON.stringify({event: "listening", id: "yf", channel: "widget"}), "*"); }catch{} });
}
addEventListener("message", e => {
  if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
  let d; try{ d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; }catch{ return; }
  const st = d && (d.event === "onStateChange" ? d.info : d.info && d.info.playerState);
  const src0 = [...document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]')].find(f => f.contentWindow === e.source);
  if (typeof st === "number" && src0){ if (st === 1 || st === 3) vidPlaying.add(src0); else vidPlaying.delete(src0); syncAwake(); }   // 3 = buffering
  if (st !== 1) return;                                   // 1 = playing
  // A video started: pause the podcast and any other video
  if (pod.item && !pod.audio.paused) pod.audio.pause();
  const src = [...document.querySelectorAll('iframe[src*="youtube-nocookie.com/embed"]')].find(f => f.contentWindow === e.source);
  pauseAllVideos(src);
});
// Keep the screen on while a video plays (in the feed, on a topic page, on the video page or full screen).
// Android's WebView only does this for the view the video started in, so after leaving and re-entering
// full screen the phone dimmed mid-video (26 Nov 2026). Paused, finished or closed: the screen may dim again.
const vidPlaying = new Set();
let awakeNow = false;
function syncAwake(){
  for (const f of vidPlaying) if (!f.isConnected) vidPlaying.delete(f);   // a player that was closed or redrawn away
  const on = vidPlaying.size > 0;
  if (on === awakeNow) return; awakeNow = on;
  try{ if (window.YFNative && window.YFNative.keepAwake) window.YFNative.keepAwake(on); }catch{}
}
// Players disappear without saying so (closed, redrawn): check now and then while one is meant to be playing
setInterval(() => { if (vidPlaying.size) syncAwake(); }, 5000);
// Videos in the feed pause once they're scrolled (mostly) out of view
const vidSeen = new IntersectionObserver(entries => entries.forEach(en => {
  if (!en.isIntersecting || en.intersectionRatio < 0.25){ const f = en.target.querySelector("iframe"); if (f) ytCmd(f, "pauseVideo"); }
}), {threshold: [0, 0.25]});
// Full screen: remember which card, and on the way out pause it and put it back where it was on screen
let fsCard = null, fsTop = 0;
window.yfVideoEnter = () => { fsCard = document.querySelector(".card.vplaying"); fsTop = fsCard ? fsCard.getBoundingClientRect().top : 0; };
window.yfVideoExit = () => {
  const c = fsCard || document.querySelector(".card.vplaying"); fsCard = null;
  if (!c) return;
  const f = c.querySelector(".vbox iframe");
  try{ f && f.contentWindow.postMessage(JSON.stringify({event: "command", func: "pauseVideo", args: []}), "*"); }catch{}
  // The page reflows as the phone turns back upright; settle, then restore
  const put = () => { if (!c.isConnected) return; const d = c.getBoundingClientRect().top - Math.max(70, Math.min(fsTop, innerHeight * 0.4)); window.scrollBy(0, d); $("#list").scrollTop += d; };
  [80, 350, 800].forEach(t => setTimeout(put, t));
};
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement && document.fullscreenElement.closest && document.fullscreenElement.closest(".vbox")) window.yfVideoEnter();
  else if (!document.fullscreenElement && fsCard) window.yfVideoExit();
});
