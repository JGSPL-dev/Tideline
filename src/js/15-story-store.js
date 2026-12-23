// Saving and loading stories (IndexedDB, at most one write every 0.4 s, written at once when the app goes to the
// background).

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
