/* ---------- sources: platforms, folders, story types ---------- */
const UNSORTED = "Uncategorised";
function platformOf(f){
  const u = f.url || "";
  if (/youtube\.com/.test(u)) return "YouTube";
  if (/reddit\.com/.test(u)) return "Reddit";
  if (f.audio) return "Podcasts";
  if (/news\.google\.com/.test(u)) return (newsQuery(u) || {}).site ? "Websites" : "News topics";
  if (f.kind === "web" || /flipboard\.(com|social)/.test(u)) return "Websites";   // Flipboard magazines are articles
  if (f.kind === "social" || /bsky\.app\/profile\/|bsky\.brid\.gy|\/@[\w.-]+\.rss$|\/users\/[\w.-]+\.rss$|\/feeds\/c\/[\w.-]+\.xml/.test(u)) return "Social";
  return "Websites";
}
const folderOf = f => f.folder && state.folders.includes(f.folder) ? f.folder : UNSORTED;
const byName = (a, b) => (a.title || "").localeCompare(b.title || "", undefined, {sensitivity: "base", numeric: true});
const saveFolders = () => { store.set("tl.folders", state.folders); };
const TYPES = [["all", "Everything"], ["articles", "Articles"], ["topics", "Topics"], ["videos", "Videos"], ["audio", "Audio"], ["conversations", "Conversations"]];
// What each tab holds, shown the first time it's opened
const TYPE_HELP = {
  articles: "Pieces straight from websites, blogs, newsletters and news feeds.",
  topics: "Headlines about the subjects you follow, gathered from many publishers through Google News.",
  videos: "Videos from any source you follow: YouTube channels, and video posts from other feeds.",
  conversations: "Community chat and social posts: Bluesky, Mastodon, Lemmy and forums.",
  audio: "Podcasts and radio feeds. Tap play to listen; YourFeed remembers where you stopped."
};
function typeOf(it){
  if (it.videoId) return "videos";
  const f = feedById(it.feedId), p = f ? platformOf(f) : "";
  if (f && f.kind === "video") return "videos";            // PeerTube channels
  if (p === "News topics") return "topics";
  if (p === "Reddit" || p === "Social") return "conversations";
  // A website that sometimes posts an episode (e.g. a blog with a weekly podcast) stays in Articles
  if (it.audioUrl && (!f || f.audio)) return "audio";
  return "articles";
}
// A podcast feed: most of its posts are something to listen to
const isPodcastFeed = items => { const n = items.length, a = items.filter(i => i.audio).length; return a > 0 && a >= n * 0.6; };
// What a source mostly brings: the same five types as the filter and search
const SOURCE_TYPES = ["Articles", "Topics", "Videos", "Audio", "Conversations"];
function sourceType(f){
  const p = platformOf(f);
  if (p === "News topics") return "Topics";
  if (p === "YouTube" || f.kind === "video") return "Videos";
  if (p === "Reddit" || p === "Social") return "Conversations";
  if (p === "Podcasts") return "Audio";
  return "Articles";
}
// Groups shown in the menu and the filter box: folders (A–Z, Unsorted last) or types
function groupList(mode = state.organise){
  if (mode === "type"){
    return SOURCE_TYPES.map(t => [t, state.feeds.filter(f => sourceType(f) === t).sort(byName)]).filter(([, fs]) => fs.length);
  }
  const names = [...state.folders].sort((a, b) => a.localeCompare(b, undefined, {sensitivity: "base"}));
  const out = names.map(n => [n, state.feeds.filter(f => folderOf(f) === n).sort(byName)]);
  const loose = state.feeds.filter(f => folderOf(f) === UNSORTED).sort(byName);
  if (loose.length) out.push([UNSORTED, loose]);
  return out;
}
// Hidden from the main feed (FEEDS panel eye buttons, 2 Dec 2026): a publisher (f.hideMain) or a whole category
// (yf.hiddenCats). Still checked, and still shown when that feed or category is picked.
const hiddenCats = () => new Set(store.get("yf.hiddenCats", []));
const isHiddenMain = (f, cats = hiddenCats()) => !!f && (!!f.hideMain || cats.has(folderOf(f)));
function sourceMatch(feedId){
  const s = view.source;
  if (s === "all"){ const f = feedById(feedId); return !isHiddenMain(f, sourceMatch.cats || (sourceMatch.cats = hiddenCats())); }
  const f = feedById(feedId); if (!f) return false;
  if (s.startsWith("feed:")) return f.id === s.slice(5);
  if (s.startsWith("folder:")) return folderOf(f) === s.slice(7);
  if (s.startsWith("platform:")) return platformOf(f) === s.slice(9);
  return true;
}
function sourceLabel(){
  const s = view.source;
  if (s.startsWith("feed:")) return (feedById(s.slice(5)) || {}).title || "One source";
  return s.replace(/^(folder|platform):/, "");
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

