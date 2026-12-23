// What kind each source is (typeOf, sourceType, platformOf), folders, and hiding sources or categories from the main
// feed.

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
function sourceLabel(){
  const s = view.source;
  if (s.startsWith("feed:")) return (feedById(s.slice(5)) || {}).title || "One source";
  return s.replace(/^(folder|platform):/, "");
}
