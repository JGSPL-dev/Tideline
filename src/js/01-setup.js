// App-wide basics: app or website, build number, opening links outside, settings storage (store), the error log, the
// story database (itemsDB), the shared state and view, and the website's no-zoom rule.

// The website doesn't zoom, like the app (1 Dec 2026). The viewport tag covers Android and stops iPhones zooming
// into text boxes, but iPhone Safari ignores user-scalable=no for pinching, so block its pinch gestures here.
if (!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())){
  const stop = e => e.preventDefault();
  ["gesturestart", "gesturechange", "gestureend"].forEach(t => document.addEventListener(t, stop, {passive: false}));
  document.addEventListener("touchmove", e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, {passive: false});
}
// Convention: an empty `catch{}` means the failure is expected and harmless, and the code carries on:
// storage full or blocked, an address that doesn't parse, an optional phone feature that isn't there,
// a media call the browser refuses, or one of several routes failing while the next is tried. Real
// failures are shown to the person (toasts, feed errors, the status report) or kept by logError().
// Inside the Android/iPhone app (Capacitor), requests go out natively from the phone: no browser
// cross-site rules, and sites see an ordinary phone on home or mobile internet. The YourFeed service is the backup.
const IS_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// The Android build stamps this with its version, commit and date (see .github/workflows/android.yml)
const APP_BUILD = "__APP_BUILD__";
if (IS_APP){
  // The native request layer may ignore "cancel" signals, so make timeouts reject anyway
  const nativeFetch = window.fetch.bind(window);
  // Look like the phone's own browser (sites refuse the bare Android default), and space out
  // Reddit requests: it answers 403/429 to bursts from one connection
  const browserUA = navigator.userAgent.replace(/; wv\)/, ")").replace(/\s*Version\/[\d.]+/, "");
  let redditGate = Promise.resolve();
  const REDDIT_GAP = 1100;
  let ytGate = Promise.resolve();
  const YT_GAP = 1500;
  window.fetch = (u, init = {}) => {
    const url = String(u && u.url || u);
    init = {...init, headers: {"User-Agent": browserUA, "Accept-Language": navigator.language || "en-GB", ...(init.headers || {})}};
    let p;
    if (/^https:\/\/(www\.|old\.)?reddit\.com\//.test(url)){
      const turn = redditGate.then(() => nativeFetch(u, init));
      redditGate = turn.catch(() => {}).then(() => new Promise(r => setTimeout(r, REDDIT_GAP)));
      p = turn;
    } else if (/^https:\/\/(www\.|m\.)?youtube\.com\//.test(url)){
      // YouTube treats bursts from one connection as automated and blocks it for a while: one request at a time, spaced out
      const turn = ytGate.then(() => nativeFetch(u, init));
      ytGate = turn.catch(() => {}).then(() => new Promise(r => setTimeout(r, YT_GAP)));
      p = turn;
    } else p = nativeFetch(u, init);
    const sig = init.signal;
    if (!sig) return p;
    return new Promise((res, rej) => {
      const stop = () => rej(new DOMException("Aborted", "AbortError"));
      if (sig.aborted) return stop();
      sig.addEventListener("abort", stop, {once: true});
      p.then(res, rej);
    });
  };
  document.documentElement.classList.add("is-app");
  // Links open in an in-app browser tab (Android Custom Tab) on top of YourFeed: back returns to the feed
  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button) return;
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || !/^https?:/i.test(a.href)) return;
    e.preventDefault();
    openOutside(a.href);
  });
}
function openOutside(url){
  const B = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
  // Black, like the app's own bars (it was the old orange brand colour, which tinted the phone's status bar orange)
  if (B && B.open) B.open({url, toolbarColor: "#000000"}).catch(() => window.open(url, "_blank"));
  else window.open(url, "_blank");
}
const $ = s => document.querySelector(s);
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch{ return d; } },
  // Returns false when the browser refuses (storage full or blocked), and says so once instead of failing silently
  set(k, v){
    try{ localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch{ if (!store.warned){ store.warned = true; setTimeout(() => typeof toast === "function" && toast("Couldn't save your settings: this device's storage for YourFeed is full or blocked"), 0); } return false; }
  }
};
// Errors after start-up go to a short log (see the safety net script above); start-up errors show a rescue screen
function logError(msg){ try{ const l = store.get("yf.errlog", []); l.push({t: Date.now(), m: String(msg).slice(0, /^App crashed/.test(msg) ? 1500 : 300)}); localStorage.setItem("yf.errlog", JSON.stringify(l.slice(-20))); }catch{} }
// Stories live in IndexedDB (no 5 MB limit); localStorage keeps only small settings. One record holds the list.
const itemsDB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    try{ const r = indexedDB.open("yourfeed", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error("blocked"));
    }catch(e){ rej(e); }
  }));
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction("kv", mode), st = t.objectStore("kv"); const req = fn(st);
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return {
    get: key => run("readonly", st => st.get(key)),
    put: (key, value) => run("readwrite", st => st.put(value, key))
  };
})();
const COLORS = ["#d9480f","#1c7ed6","#2b8a3e","#ae3ec9","#e67700","#c2255c","#0c8599","#5f3dc4","#5c940d","#1864ab"];
const PAGE = 30;
const READER_ENABLED = false;   // Reader view is off for now: stories show the live website instead
const KEEP_DAYS = 7, MAX_PER_FEED = 300, MIN_PER_FEED = 20, MIN_MAX_AGE_DAYS = 180;   // story history kept per feed

const state = {
  feeds: store.get("tl.feeds", null) || [],
  items: [],   // loaded from IndexedDB at start (itemsReady); older installs had them in localStorage "tl.items"
  read: new Set(store.get("tl.read", [])),
  looked: new Set(store.get("yf.looked", [])),   // stories you've had on screen (seen), not just tapped
  filter: "all",
  shown: PAGE,
  activeId: null,
  modes: {},
  lastUpdated: store.get("tl.updated", 0),
  // Stories that arrived after this moment and haven't been opened count as "new" on the publisher pills.
  // It moves to the previous update time when the app opens, and to "now" when you tap refresh.
  baseline: store.get("tl.updated", 0),
  busy: false,
  service: store.get("yf.service", ""),
  keepInBrowser: store.get("tl.keepbrowser", false),
  readInApp: store.get("tl.readinapp", true),
  videoInApp: store.get("yf.videoInApp", true),
  hideShorts: store.get("yf.hideShorts", false)
};
state.folders = store.get("tl.folders", []);
// Renamed 8 Nov 2026: Boxing & MMA → Combat Sports
if (state.folders.includes("Boxing & MMA")){
  state.folders = state.folders.map(n => n === "Boxing & MMA" ? "Combat Sports" : n); store.set("tl.folders", state.folders);
  state.feeds.forEach(f => { if (f.folder === "Boxing & MMA") f.folder = "Combat Sports"; }); store.set("tl.feeds", state.feeds);
}
state.organise = store.get("tl.organise", "category");
if (state.organise === "platform") state.organise = "type";   // "Organise by Platform" became "by Type" (Nov 2026)
state.collapsed = new Set(store.get("tl.collapsed", []));
state.stackShown = {};
// Saved posts are kept whole, so they stay after the story drops out of the feed's history
state.saved = store.get("yf.saved", []);
const saveSaved = () => store.set("yf.saved", state.saved);
const isSaved = id => state.saved.some(x => x.id === id);
const VIEW_DEFAULT = {type: "all", unread: false, source: "all", from: "week", sort: "newest", saved: false, vkind: "videos", q: ""};
const view = {...VIEW_DEFAULT, ...store.get("tl.view", {})};
// Tabs renamed Nov 2026: Reddit + Social → Conversations, Podcasts → Audio, Saved → its own button
view.type = {reddit: "conversations", social: "conversations", podcasts: "audio"}[view.type] || view.type;
if (view.type === "saved"){ view.type = "all"; view.saved = true; }
// 9 Nov 2026: the feed opens on the past week by default
if (!store.get("yf.fromWeek", false)){ view.from = "week"; store.set("tl.view", view); store.set("yf.fromWeek", true); }
const saveView = () => store.set("tl.view", view);
const readerCache = new Map();
state.feeds.forEach(f => { const m = (f.url || "").match(/^(https:\/\/www\.reddit\.com\/r\/\w+)\/new\/\.rss$/i); if (m) f.url = m[1] + "/.rss"; });
