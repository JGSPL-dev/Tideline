/* ---------- helpers ---------- */
const feedById = id => state.feeds.find(f => f.id === id);
const itemById = id => state.items.find(i => i.id === id) || state.saved.find(i => i.id === id);
const isWide = () => matchMedia("(min-width:900px)").matches;
function ago(ms){
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
  return new Date(ms).toLocaleDateString(undefined, {day:"numeric", month:"short", year: s > 86400 * 300 ? "numeric" : undefined});
}
function el(tag, cls, text){
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
// Lengths: videos as a clock (4:05, 1:02:03), episodes in minutes (45 min, 1 h 5 min)
const clockLen = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const minsLen = s => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? " " + m % 60 + " min" : ""}` : `${m} min`; };
const itemDur = it => it.dur || (it.audioUrl && pod.dur[it.id]) || 0;
// The type flag and length boxes (VIDEO 12:34, LISTEN 45 min, CONTINUE · 12 min left)
function flagsEl(it){
  const f = el("span", "flags"), len = itemDur(it);
  if (it.videoId){
    f.append(el("span", "tag", isShortItem(it) ? "Short" : "Watch"));
    if (len) f.append(el("span", "tag len", clockLen(len)));
  } else if (it.audioUrl){
    // Grey like the others; orange only for an episode you're part-way through
    const st = podStatus(it.id);
    f.append(st.played ? el("span", "tag tag-done", "Played") : st.pos ? el("span", "tag tag-in", "Continue" + (st.left ? ` · ${st.left} left` : "")) : el("span", "tag", "Listen"));
    if (len && !st.pos) f.append(el("span", "tag len", minsLen(len)));
    if (isDownloaded(it.id)) f.append(el("span", "tag tag-dl", "Downloaded"));
  } else f.append(el("span", "tag", typeOf(it) === "conversations" ? "Comment" : "Read"));
  return f;
}
function metaRow(it, withFlags = true){
  const f = feedById(it.feedId) || {title:"", color:"#888"};
  const m = el("div", "meta");
  m.append(iconFor(feedById(it.feedId), 16));
  m.append(el("span", "src", f.title || "Feed"));
  if (it.date){ m.append(el("span", null, "·")); const t = el("time", null, ago(it.date)); t.dateTime = new Date(it.date).toISOString(); m.append(t); }
  if (withFlags){ const fl = flagsEl(it); if (fl.childNodes.length) m.append(fl); }
  return m;
}
let itemsTimer = 0, itemsOk = true, itemsLoaded = false;
// At most one write every 0.4 s, always of the latest list (frequent small saves can't keep putting it off)
function saveItems(now){
  if (itemsTimer && !now) return;
  clearTimeout(itemsTimer);
  itemsTimer = setTimeout(() => {
    itemsTimer = 0;
    if (!itemsLoaded) return;   // never overwrite the stored list before it has been read
    itemsDB.put("items", state.items).then(() => { itemsOk = true; })
      .catch(() => { if (itemsOk){ itemsOk = false; toast("Couldn't save stories on this device. They'll load again from your sources."); } });
  }, now ? 0 : 400);
}
// Going to the background (or being closed): write straight away
document.addEventListener("visibilitychange", () => { if (document.hidden && itemsTimer) saveItems(true); });
// Read stories at start; move an older localStorage copy across once (and free that space)
const itemsReady = (async () => {
  let list = null;
  try{ list = await itemsDB.get("items"); }catch{}
  const legacy = store.get("tl.items", null);
  if (!Array.isArray(list) || (!list.length && legacy && legacy.length)) list = legacy || [];
  state.items = mergeHistory(list, []);
  // Stories saved before Google News site headlines lost their " - Publisher" ending (25 Nov 2026)
  { const gs = new Set(state.feeds.filter(isGNSiteFeed).map(f => f.id)); state.items.forEach(i => { if (gs.has(i.feedId)) i.title = gnTail(i.title); }); }
  itemsLoaded = true;
  if (legacy){ try{ await itemsDB.put("items", state.items); localStorage.removeItem("tl.items"); }catch{} }
})();
function save(){
  if (state.items.some(i => i._full)) state.items = stashArticles(state.items);   // full text lives in the article store, not here
  store.set("tl.feeds", state.feeds.map(({_checking, _phoneErr, ...f}) => f));
  saveItems();
  store.set("tl.read", [...state.read].slice(-3000));
  store.set("tl.updated", state.lastUpdated);
}
function nextColor(){
  const used = new Set(state.feeds.map(f => f.color));
  return COLORS.find(c => !used.has(c)) || COLORS[state.feeds.length % COLORS.length];
}
const uid = () => Math.random().toString(36).slice(2, 9);

