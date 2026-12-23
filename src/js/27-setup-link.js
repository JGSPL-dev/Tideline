/* ---------- set-up link: …/#service=<address> saves the YourFeed service address ---------- */
(() => {
  const m = location.hash.match(/^#service=(.+)$/);
  if (!m) return;
  let addr = ""; try{ addr = decodeURIComponent(m[1]); }catch{}
  history.replaceState(null, "", location.pathname + location.search);
  if (!/^https:\/\//.test(addr)) return;
  saveService(addr); state.forceRefresh = true;
})();
// The old personal relay (with its key) is retired: forget it on this device
try{ localStorage.removeItem("tl.proxy"); localStorage.removeItem("tl.rsskey"); }catch{}

