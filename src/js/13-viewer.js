/* ---------- viewer ---------- */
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
