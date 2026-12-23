// Videos: playing inside the feed, and the full-screen video page.

// Video page (Off-grid): PLAY opens the video full screen; leaving full screen leaves the page with its details and CLOSE.
// The Trending topic page keeps playing videos in place.
function ogVideo(it){
  if (navigator.onLine === false){ toast("YOU'RE OFFLINE"); return; }
  closeOgVideo();
  if (pod.item && !pod.audio.paused) pod.audio.pause();
  pauseAllVideos();
  state.read.add(it.id); save();
  const f = feedById(it.feedId), short = isShortItem(it);
  const pg = el("div", "og-video" + (short ? " tall" : "")); pg.id = "ogVideo"; pg.setAttribute("role", "dialog"); pg.setAttribute("aria-label", it.title || "Video");
  const pl = el("div", "og-vplayer"), fr = el("iframe");
  fr.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0&playsinline=1&autoplay=1&enablejsapi=1&fs=1`;
  fr.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";
  fr.allowFullscreen = true; fr.referrerPolicy = "strict-origin-when-cross-origin"; fr.title = it.title || "Video";
  watchVideo(fr); pl.append(fr);
  const info = el("div", "og-vinfo");
  const who = el("div", "og-vwho"); who.append(ogLogo(f, "round"), el("span", "og-vsrc", (f && f.title) || it.feedTitle || ""));
  const len = itemDur(it);
  info.append(who, el("div", "og-tag", [ogAgo(it.date || it.seen), short ? "SHORT" : "WATCH", len ? clockLen(len) : ""].filter(Boolean).join(" / ")), el("h2", "og-vtitle", it.title || ""));
  const acts = el("div", "og-acts");
  const on = isSaved(it.id);
  const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button";
  sv.onclick = () => { toggleSave(it, null); const n = isSaved(it.id); sv.textContent = n ? "SAVED" : "SAVE"; sv.classList.toggle("on", n); toast(n ? "SAVED" : "REMOVED"); };
  const sh = el("button", "og-b", "SHARE"); sh.type = "button"; sh.onclick = () => sharePost(it);
  const yt = el("a", "og-b", "OPEN IN YOUTUBE"); yt.href = it.link || ("https://www.youtube.com/watch?v=" + encodeURIComponent(it.videoId)); yt.target = "_blank"; yt.rel = "noopener noreferrer";
  acts.append(sv, sh, yt); info.append(acts);
  const close = el("button", "og-vclose", "CLOSE"); close.type = "button"; close.onclick = closeOgVideo;
  pg.append(pl, info, close);
  // A downward swipe on the details closes the page
  let y0 = null;
  info.addEventListener("touchstart", e => { y0 = pg.scrollTop <= 0 ? e.touches[0].clientY : null; }, {passive: true});
  info.addEventListener("touchend", e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 90) closeOgVideo(); y0 = null; }, {passive: true});
  pg.dataset.y = String(window.scrollY);
  document.body.append(pg); document.body.classList.add("og-vopen");
  try{ if (window.YFNative && window.YFNative.setRotateFull) window.YFNative.setRotateFull(!short); }catch{}
  // Straight to full screen (this runs inside the tap, which browsers require); landscape in the app unless it's a Short
  if (!isWide()) try{ const req = pl.requestFullscreen || pl.webkitRequestFullscreen; if (req) req.call(pl).catch(() => {}); }catch{}
  close.focus({preventScroll: true});
  renderList();
}
function closeOgVideo(){
  const pg = $("#ogVideo"); if (!pg) return;
  const fr = pg.querySelector("iframe"); if (fr) ytCmd(fr, "pauseVideo");
  try{ if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }catch{}
  const y = +pg.dataset.y || 0;
  pg.remove(); document.body.classList.remove("og-vopen");
  if (y){ window.scrollTo(0, y); setTimeout(() => { if (Math.abs(window.scrollY - y) > 40) window.scrollTo(0, y); }, 250); }
}

const ICON_EXT = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
let viewerEl = null;

const cardFor = id => [...document.querySelectorAll(".card")].find(c => c.dataset.id === id);
function placeInline(){
  document.querySelectorAll(".inline").forEach(n => n.remove());
  const card = cardFor(state.activeId);
  if (!card || !viewerEl) return;
  const wrap = el("div", "inline"); wrap.append(viewerEl);
  card.after(wrap);
}
// Phones: the video plays in the card itself, where its picture was. Tapping the card again stops it.
// A video playing inside the list (a story card, or the player on a topic page) would stop if the list were redrawn
const videoInList = () => !!document.querySelector("#list .card.vplaying, #list .tp-player:not([hidden]) iframe");
function stopCardVideos(except){
  document.querySelectorAll(".card.vplaying").forEach(c => { if (c === except) return; c.classList.remove("vplaying"); const b = c.querySelector(".vbox"); if (b){ vidSeen.unobserve(b); b.remove(); } });
  if (!except && state.listStale){ state.listStale = false; renderList(); }
}
function closeViewer(){
  state.activeId = null; viewerEl = null;
  document.querySelectorAll(".inline").forEach(n => n.remove());
  renderPaneEmpty(); markActive();
}
