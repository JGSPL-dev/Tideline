// Which stories are on screen: the filters (setView, baseItems, visibleItems), duplicates across feeds (dupeIds),
// find words, and seen tracking (markLooked).

function sourceMatch(feedId){
  const s = view.source;
  if (s === "all"){ const f = feedById(feedId); return !isHiddenMain(f, sourceMatch.cats || (sourceMatch.cats = hiddenCats())); }
  const f = feedById(feedId); if (!f) return false;
  if (s.startsWith("feed:")) return f.id === s.slice(5);
  if (s.startsWith("folder:")) return folderOf(f) === s.slice(7);
  if (s.startsWith("platform:")) return platformOf(f) === s.slice(9);
  return true;
}
function checkView(){
  if (view.source.startsWith("feed:") && !feedById(view.source.slice(5))) view.source = "all";
  if (view.source === "folder:Unsorted") view.source = "folder:" + UNSORTED;
  if (view.source.startsWith("folder:") && view.source !== "folder:" + UNSORTED && !state.folders.includes(view.source.slice(7))) view.source = "all";
  if (!TYPES.some(([k]) => k === view.type)) view.type = "all";
}
// Every filter except the story type
// Shorts: only when YouTube says so (its feed links them as /shorts/, our service checks the rest).
// Length alone isn't enough: plenty of trailers are under a minute.
const isShortItem = it => !!it.videoId && it.short === true;
// Videos tab: Videos or Shorts (and Shorts can be hidden everywhere in Settings)
function videoKind(list){
  if (state.hideShorts) return list.filter(i => !isShortItem(i));
  if (view.type !== "videos") return list;
  return list.filter(i => (view.vkind === "shorts") === isShortItem(i));
}
// The same story from two sources (e.g. The Guardian and a Google News topic, or two Guardian section feeds):
// show it once, preferring the publisher's own feed over Google News, then whichever arrived first
// Duplicates are worked out within what's on screen (after the source, date and seen filters), so a story never
// vanishes from a folder just because its copy lives in another one
function dupeIds(list = state.items, memoKey = ""){
  const c = (dupeIds.cache = dupeIds.cache || {})[memoKey ? "view" : "all"];
  if (!memoKey && c && c.src === list && c.n === list.length) return c.set;
  const keep = new Map(), out = new Set();
  const viaGN = i => /news\.google\.com/.test((feedById(i.feedId) || {}).url || "");
  const rank = i => (viaGN(i) ? 1e15 : 0) + (i.seen || 0);
  [...list].filter(i => ["articles", "topics"].includes(typeOf(i))).sort((a, b) => rank(a) - rank(b)).forEach(i => {
    const keys = [["l", linkKey(i.link)], ["t", storyKey(i)]].filter(([, k]) => k).map(([p, k]) => p + ":" + k);
    const hit = keys.find(k => keep.has(k) && keep.get(k).feedId !== i.feedId);
    if (hit){ out.add(i.id); return; }
    keys.forEach(k => { if (!keep.has(k)) keep.set(k, i); });
  });
  dupeIds.cache[memoKey ? "view" : "all"] = {src: list, n: list.length, set: out};
  return out;
}
// FIND WORDS (Off-grid filter): every word must appear in the headline or the source's name
function wordsMatch(){
  const q = String(view.q || "").trim().toLowerCase(); if (!q) return null;
  const ws = q.split(/\s+/);
  return i => { const hay = ((i.title || "") + " " + ((feedById(i.feedId) || {}).title || i.feedTitle || "")).toLowerCase(); return ws.every(w => hay.includes(w)); };
}
function baseItems(){
  let cut = 0;
  if (view.from === "today"){ const d = new Date(); d.setHours(0, 0, 0, 0); cut = d.getTime(); }
  else if (view.from === "3d") cut = Date.now() - 3 * 86400000;
  else if (view.from === "week") cut = Date.now() - 7 * 86400000;
  const tp = state.topic && currentTopic();
  const words = wordsMatch();
  const shown = state.items.filter(i => (state.topic ? !!tp && tp.ids.has(i.id) : sourceMatch(i.feedId)) && (!view.unread || !(state.lookSnap.has(i.id) || state.read.has(i.id))) && (!cut || (i.date || i.seen || 0) >= cut) && (!words || words(i)));
  // Showing one source: everything from it. Otherwise each story once, judged within what's shown
  if (view.source.startsWith("feed:")) return shown;
  const memo = baseItems.memo || {};
  const key = [state.topic ? "topic:" + state.topic.key + ":" + (tp ? tp.ids.size : 0) : view.source, view.from, view.q || "", view.unread, cut && Math.floor(cut / 60000), state.lookSnap.size, state.read.size].join("|");
  if (memo.items !== state.items || memo.n !== state.items.length || memo.key !== key){
    baseItems.memo = {items: state.items, n: state.items.length, key, dup: dupeIds(shown, key)};
  }
  const dup = baseItems.memo.dup;
  return shown.filter(i => !dup.has(i.id));
}
function visibleItems(){
  if (view.saved){
    const words = wordsMatch();
    const all = [...state.saved].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).filter(i => !words || words(i));
    // Saved audio is a queue: first saved, first played
    if (view.type === "audio") return all.filter(i => typeOf(i) === "audio").reverse();
    return videoKind(view.type === "all" ? all : all.filter(i => typeOf(i) === view.type));
  }
  const base = baseItems();
  const list = videoKind(view.type === "all" ? base : base.filter(i => typeOf(i) === view.type));
  if (view.sort === "source"){
    const name = id => ((feedById(id) || {}).title || "").toLowerCase();
    return [...list].sort((a, b) => name(a.feedId).localeCompare(name(b.feedId)) || (b.date || 0) - (a.date || 0));
  }
  return list;
}
// New = not seen yet: never on screen long enough to read the headline, and never tapped
const isNew = i => !state.looked.has(i.id) && !state.read.has(i.id);
// Nov 2026: "new" changed from "arrived since you last pressed Refresh" to "not seen yet". Seen tracking starts now:
// only stories you've tapped count as seen to begin with (a first try marked everything older than the last refresh,
// which made Hide seen hide the whole feed)
// Hide seen uses a snapshot, taken when you change the filter, refresh or come back, so cards never vanish under your thumb
state.lookSnap = new Set(state.looked);
const snapLooked = () => { state.lookSnap = new Set(state.looked); };
// A card counts as seen once it's mostly on screen (or fills half the screen) for two seconds
const LOOK_MS = 2000;
let lookSave = 0;
const lookTimers = new Map();
function markLooked(id){
  if (!id || state.looked.has(id)) return;
  state.looked.add(id);
  clearTimeout(lookSave);
  lookSave = setTimeout(() => {
    store.set("yf.looked", [...state.looked].slice(-6000));
    renderChips(); renderStatus && renderStatus();
    if (dlg.open && !$("#panelFeeds").hidden && !editingId) renderFeedList();
  }, 1500);
}
const lookObs = "IntersectionObserver" in window ? new IntersectionObserver(entries => entries.forEach(e => {
  const card = e.target, id = card.dataset.id;
  const vh = (e.rootBounds && e.rootBounds.height) || innerHeight;
  const ok = e.isIntersecting && (e.intersectionRatio >= 0.6 || e.intersectionRect.height >= vh * 0.5) && !document.hidden;
  if (ok && !lookTimers.has(card) && !state.looked.has(id)) lookTimers.set(card, setTimeout(() => { lookTimers.delete(card); markLooked(id); lookObs.unobserve(card); }, LOOK_MS));
  else if (!ok && lookTimers.has(card)){ clearTimeout(lookTimers.get(card)); lookTimers.delete(card); }
}), {threshold: [0, 0.25, 0.5, 0.6, 0.75, 1]}) : null;
function watchLook(card){ if (lookObs && card.dataset.id && !state.looked.has(card.dataset.id) && !view.saved) lookObs.observe(card); }
// Coming back to the app after a while: drop what you saw last time from Hide seen
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden){ hiddenAt = Date.now(); lookTimers.forEach(t => clearTimeout(t)); lookTimers.clear(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 10 * 60000 && view.unread){ snapLooked(); state.shown = PAGE; renderList(); renderChips(); }
});

function setView(k, v, focusId){
  if (k === "source" || k === "saved") state.topic = null;
  view[k] = v; saveView(); state.shown = PAGE; snapLooked();
  renderChips(); renderList(); scrollFeedTop();
  if (focusId){ const b = document.getElementById(focusId); if (b) b.focus(); }
}
