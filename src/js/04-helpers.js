// Small shared helpers: element builder (el), ages and lengths, story flags, colours, ids, icons and toasts.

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
function nextColor(){
  const used = new Set(state.feeds.map(f => f.color));
  return COLORS.find(c => !used.has(c)) || COLORS[state.feeds.length % COLORS.length];
}
const uid = () => Math.random().toString(36).slice(2, 9);
const ICON_SAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
const ICON_SAVED = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
let toastTimer;
function toast(msg, action){
  let t = $(".toast");
  if (!t){ t = el("div", "toast"); t.setAttribute("role", "status"); document.body.append(t); }
  t.textContent = msg; t.hidden = false;
  if (action){ const b = el("button", "toast-act", action.label); b.type = "button"; b.onclick = () => { t.hidden = true; action.run(); }; t.append(document.createTextNode(" · "), b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, action ? 5000 : 1800);
}
