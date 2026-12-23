// Merging newly read stories into history (mergeHistory): duplicates within a feed, a story's date never moving
// later, history limits.

// Combine stories from several routes; when the same story comes twice, keep the fullest version
function mergeItems(lists){
  const byId = new Map();
  lists.flat().forEach(i => {
    const had = byId.get(i.id);
    if (!had) byId.set(i.id, i);
    else byId.set(i.id, {...had, _full: (i._full || "").length > (had._full || "").length ? i._full : had._full,
      audioUrl: had.audioUrl || i.audioUrl, audio: had.audio || i.audio, image: had.image || i.image});
  });
  return [...byId.values()].sort((x, y) => y.date - x.date);
}
function storyKey(i){
  if (i.videoId || i.audioUrl) return "";
  let t = i.title || "";
  if (isGNItem(i) && !isGNSiteFeed(feedById(i.feedId))) t = t.replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, "");   // site feeds: already gone
  t = t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return t.length >= 20 ? t : "";
}
// A story's address without tracking bits (utm_, CMP, oc…), "www." or #fragment; nothing for Google News redirect links
function linkKey(link){
  try{
    const u = new URL(link); if (/news\.google\.com$/.test(u.hostname)) return "";
    [...u.searchParams.keys()].forEach(k => { if (/^(utm_|cmp$|oc$|fbclid|gclid|ref$|src$|at_|ito$|ns_)/i.test(k)) u.searchParams.delete(k); });
    u.hash = ""; return u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "") + (u.search || "");
  }catch{ return ""; }
}
// Same headline in the same source = the same story only for Google News (it re-wraps links), or within 20 hours (a re-posted story).
// A daily "Morning briefing: what you need to know" is a new story each day.
function sameStory(a, b){ return !!a && (isGNItem(a) || isGNItem(b) || Math.abs((a.date || 0) - (b.date || 0)) < 20 * 3600000); }
function mergeHistory(oldItems, newItems){
  const now = Date.now(), cutoff = now - KEEP_DAYS * 86400000;
  const byId = new Map();
  // Same headline again in the same feed under a new address (Google News re-wraps its links): one story
  const byStory = new Map();
  // The same YouTube video under two addresses (older copies): keep one
  const vids = new Map();
  oldItems.forEach(i => {
    if (i.videoId){
      const k = i.feedId + "|" + i.videoId, had = vids.get(k);
      if (had){ had.dur = had.dur || i.dur; had.short = had.short || i.short || /\/shorts\//.test(i.link || "") || undefined; return; }
      i = {...i, short: i.short || /\/shorts\//.test(i.link || "") || undefined, link: /youtube\.com\/shorts\//.test(i.link || "") ? "https://www.youtube.com/watch?v=" + i.videoId : i.link};
      i.id = i.feedId + "|" + i.link; vids.set(k, i);
    }
    const sk = storyKey(i);
    if (sk){ const k = i.feedId + "|" + sk, had = byStory.get(k); if (had && had !== i.id && sameStory(byId.get(had), i)) return; byStory.set(k, i.id); }
    byId.set(i.id, i);
  });
  newItems.forEach(i => {
    const sk = storyKey(i);
    if (sk && !byId.has(i.id)){ const had = byStory.get(i.feedId + "|" + sk); if (had && byId.has(had) && sameStory(byId.get(had), i)) i = {...i, id: had, link: byId.get(had).link || i.link}; }
    const prev = byId.get(i.id);
    if (sk) byStory.set(i.feedId + "|" + sk, i.id);
    // Keep a story where it first appeared: updates (live blogs, re-dated news) don't push it back to the top
    const date = prev && prev.date && i.date ? Math.min(prev.date, i.date) : (i.date || (prev && prev.date) || 0);
    byId.set(i.id, {...i, date, seen: prev && prev.seen || now, full: i.full || (prev && prev.full) || undefined, dur: i.dur || (prev && prev.dur) || undefined, short: i.short || (prev && prev.short) || undefined});
  });
  const counts = {};
  // Newest first; each feed always keeps its MIN_PER_FEED newest stories, however old,
  // so weekly podcasts and quiet channels never vanish. Beyond that, only the last KEEP_DAYS.
  return [...byId.values()]
    .map(i => i.seen ? i : {...i, seen: now})
    .sort((x, y) => (y.date || y.seen) - (x.date || x.seen))
    .filter(i => {
      const when = i.date || i.seen;
      if (when < now - MIN_MAX_AGE_DAYS * 86400000) return false;     // nothing older than ~6 months, ever
      const n = counts[i.feedId] = (counts[i.feedId] || 0) + 1;
      return n <= MIN_PER_FEED || (when >= cutoff && n <= MAX_PER_FEED);
    });
}
async function pool(arr, n, fn){
  const out = new Array(arr.length); let i = 0;
  await Promise.all(Array.from({length: Math.min(n, arr.length)}, async () => {
    while (i < arr.length){ const k = i++; out[k] = await fn(arr[k], k); }
  }));
  return out;
}
