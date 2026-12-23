// The add-a-feed search screen: running searches, results, ADD / ADDED / FOLLOWING buttons and pictures.

// One search, shown in the add screen (top results, or every result grouped by kind after "See all")
const search = {q: "", filter: store.get("tl.searchFilter", "all"), seq: 0, results: {}, status: {}};
if (search.filter !== "all" && !PILLS.some(p => p.key === search.filter)) search.filter = "all";   // old platform pills
function startSearch(q){
  search.full = false;
  if (q === search.q && Object.keys(search.status).length){ renderAllResults(); return; }
  const seq = ++search.seq;
  search.q = q; search.results = {}; search.status = {};
  SOURCES.forEach(({key}) => {
    search.status[key] = "loading";
    SEARCHERS[key](q).then(list => { if (seq !== search.seq) return; search.results[key] = list; search.status[key] = list.length ? "done" : "empty"; })
      .catch(() => { if (seq !== search.seq) return; search.results[key] = []; search.status[key] = "error"; })
      .finally(() => { if (seq === search.seq) renderAllResults(); });
  });
  renderAllResults();
}
// Mix sources fairly: exact matches first, then take one from each source in turn
function mixed(keys, limit){
  const lists = keys.map(k => listFor(k).slice());
  const out = [];
  lists.forEach(l => { for (let i = l.length - 1; i >= 0; i--) if (l[i].exact){ out.push(l[i]); l.splice(i, 1); } });
  while (out.length < limit && lists.some(l => l.length)) for (const l of lists){ if (l.length && out.length < limit) out.push(l.shift()); }
  return out.slice(0, limit);
}
function filterKeys(f){ return f === "all" ? PILLS.map(s => s.key) : [f]; }
function countFor(f){ const sub = search.sub; search.sub = ""; const n = filterKeys(f).reduce((n, k) => n + listFor(k).length, 0); search.sub = sub; return n; }
function loadingNames(f){ return filterKeys(f).filter(pillLoading).map(k => PILLS.find(s => s.key === k).label.toLowerCase()); }

function renderFilterChips(box, onPick){
  box.textContent = "";
  [{key: "all", label: "All"}, ...PILLS].forEach(({key, label}) => {
    const b = el("button", "chip"); b.type = "button";
    b.setAttribute("aria-pressed", String(search.filter === key));
    b.append(document.createTextNode(label));
    if (search.q && !pillLoading(key) && key !== "all") b.append(el("span", "count" + (countFor(key) ? "" : " zero"), String(countFor(key))));
    b.onclick = () => { search.filter = key; search.sub = ""; store.set("tl.searchFilter", key); onPick(); };
    box.append(b);
  });
}
function renderAllResults(){ renderTopResults(); }
function renderTopResults(){
  const box = $("#searchResults");
  renderFilterChips($("#searchFilters"), renderAllResults);
  if (!search.q){ box.hidden = true; return; }
  box.hidden = false; box.textContent = "";
  if (search.filter === "conversations") box.append(serviceBar(renderAllResults));
  // "See all" opens every result here, grouped by kind (it used to open a separate page in the old look; 1 Dec 2026)
  if (search.full){ renderSections(box); return; }
  const list = mixed(filterKeys(search.filter), 10);
  const waiting = loadingNames(search.filter);
  const ul = el("ul", "rlist");
  list.forEach(r => ul.append(resultEl(r, search.filter === "all")));
  if (list.length) box.append(ul);
  if (waiting.length) box.append(el("p", "rnote-line", "Searching " + waiting.join(", ") + "…"));
  else if (!list.length) box.append(el("p", "rnote-line", "Nothing found. Try other words, another source, or paste the site's address."));
  const total = countFor(search.filter);
  if (total > list.length || (waiting.length && list.length)){
    const more = el("button", "btn more-btn", total > list.length ? `See all ${total} results` : "See all results"); more.type = "button";
    more.onclick = () => { search.full = true; renderTopResults(); box.scrollIntoView({block: "start"}); };
    box.append(more);
  }
}
function renderSections(box){
  const keys = filterKeys(search.filter);
  keys.forEach(k => {
    const label = PILLS.find(s => s.key === k).label;
    const list = listFor(k);
    const sec = el("section", "rsec");
    sec.append(el("h3", null, label + (list.length ? ` · ${list.length}` : "")));
    if (pillLoading(k) && !list.length) sec.append(el("p", "rnote-line", "Searching…"));
    else if (pillError(k)) sec.append(el("p", "rnote-line", `${label} isn't reachable right now. Try again in a minute, or paste an address instead.`));
    else if (!list.length) sec.append(el("p", "rnote-line", "Nothing found."));
    else {
      // On "All", show the first few from each source, with a button to see the rest
      const cap = keys.length > 1 ? 5 : list.length;
      const ul = el("ul", "rlist"); list.slice(0, cap).forEach(r => ul.append(resultEl(r, false))); sec.append(ul);
      if (list.length > cap){
        const m = el("button", "btn more-btn", `Show all ${list.length} ${label.toLowerCase()}`); m.type = "button";
        m.onclick = () => { search.filter = k; store.set("tl.searchFilter", k); renderAllResults(); box.scrollIntoView({block: "start"}); };
        sec.append(m);
      }
    }
    if (keys.length > 1 && !list.length && !pillLoading(k)) sec.classList.add("quiet");
    box.append(sec);
  });
}
// Load missing channel pictures a few at a time, after the results are on screen
const picQueue = []; let picBusy = 0;

function fetchChannelPicture(r, ic){
  picQueue.push(async () => {
    const page = /^UC[\w-]{22}$/.test(r.url) ? "https://www.youtube.com/channel/" + r.url : "https://www.youtube.com/" + r.url.replace(/^youtube\.com\//, "");
    const ch = await findChannel(page);
    if (!ch) return;
    if (!r.id){ r.id = ch.id; }            // also makes Add instant
    if (ch.avatar && ic.isConnected){
      const im = el("img"); im.alt = ""; im.referrerPolicy = "no-referrer"; im.src = ch.avatar;
      im.onload = () => { ic.textContent = ""; ic.append(im); };
    }
  });
  pump();
}
function pump(){
  while (picBusy < 3 && picQueue.length){
    const job = picQueue.shift(); picBusy++;
    job().catch(() => {}).finally(() => { picBusy--; pump(); });
  }
}
function resultLink(r){
  if (r.noFeed) return "https://" + r.site;
  if (r.website) return r.website;
  if (r.yt) return /^UC[\w-]{22}$/.test(r.url) ? "https://www.youtube.com/channel/" + r.url : "https://www.youtube.com/" + r.url.replace(/^youtube\.com\//, "");
  return r.website || (() => { try{ return new URL(r.url).origin; }catch{ return r.url; } })();
}
function resultEl(r, showKind){
  const li = el("li", "ritem");
  const ic = el("div", "ricon" + (r.yt || r.person ? " yt" : ""));
  if (r.icon){ const im = el("img"); im.alt = ""; im.referrerPolicy = "no-referrer"; im.src = r.icon; im.onerror = () => { im.remove(); ic.textContent = (r.title || "?")[0]; }; ic.append(im); }
  else {
    ic.textContent = (r.title || r.url || "?").replace(/^@/, "").trim()[0] || "?";
    if (r.yt) fetchChannelPicture(r, ic);
  }
  const info = el("a", "rinfo");
  info.href = resultLink(r); info.target = "_blank"; info.rel = "noopener noreferrer";
  info.title = "Open to check it's the right one";
  if (r.exact || (showKind && r.kind)){
    const tags = el("div", "rtags");
    if (r.exact) tags.append(el("span", "rmatch", "Exact match"));
    if (showKind && r.kind) tags.append(el("span", "rkind k-" + r.kind, KIND_LABEL[r.kind] || ""));
    info.append(tags);
  }
  info.append(el("div", "rtitle", r.title || r.site));
  const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M" : n >= 1000 ? Math.round(n / 1000) + "k" : String(n);
  const meta = [r.site, r.followers ? fmt(r.followers) + (r.kind === "reddit" ? " members" : " followers") : ""].filter(Boolean).join(" · ");
  const metaEl = el("div", "rmeta", meta);
  metaEl.insertAdjacentHTML("beforeend", '<svg class="ext" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>');
  info.append(metaEl);
  if (r.desc) info.append(el("div", "rdesc", r.desc));
  if (r.noFeed){
    li.classList.add("nofeed");
    const b = el("button", "btn", "No feed"); b.type = "button"; b.disabled = true; b.title = "This site doesn't offer a feed";
    li.append(ic, info, b); return li;
  }
  // Add / Added / Following. Added wrong thing? Tap ADDED to take it straight off again (1 Dec 2026); a feed you
  // already followed asks first (FOLLOWING → REMOVE? → gone), so an old one can't go by a stray tap
  const mine = () => state.feeds.find(f => (!r.yt && f.url === r.url) || (r.yt && r.id && f.url.endsWith("channel_id=" + r.id)));
  const b = el("button", "btn"); b.type = "button";
  let added = null, armed = 0;
  const show = () => {
    const f = mine();
    b.disabled = false; b.classList.toggle("primary", !f); b.classList.remove("danger");
    b.textContent = !f ? "Add" : added === f.id ? "Added" : "Following";
    b.setAttribute("aria-label", !f ? "Add " + r.title : (added === f.id ? "Added. Tap to remove " : "Following. Tap twice to remove ") + (f.title || r.title));
  };
  show();
  b.onclick = async () => {
    const f = mine();
    if (f){
      if (added !== f.id && !armed){
        armed = setTimeout(() => { armed = 0; show(); }, 3000);
        b.textContent = "Remove?"; b.classList.add("danger"); return;
      }
      clearTimeout(armed); armed = 0; added = null;
      removeFeed(f); $("#addFolder").hidden = true; toast("REMOVED"); show(); return;
    }
    b.disabled = true; b.textContent = "Adding…";
    li.querySelector(".rerr")?.remove();
    try{
      const {feed, count} = await addFeed(r.yt && r.id ? r.id : r.url, !r.yt, r.kind);
      added = feed.id; show();
      setMsg(`Added ${feed.title} with ${storyCount(count)}.`);
    }catch(err){
      b.disabled = false; b.textContent = "Try again";
      info.append(el("div", "rerr", err.message.replace(/\.$/, "") + "."));
    }
  };
  li.append(ic, info, b);
  if (r.sections && r.sections.length){
    // "N sections": chips to add any of the publisher's section feeds
    const tog = el("button", "linkbtn rsec-tog", `Choose sections (${r.sections.length})`); tog.type = "button";
    tog.setAttribute("aria-expanded", "false");
    const chips = el("div", "fb-chips rsec-chips"); chips.hidden = true;
    r.sections.forEach(sec => {
      const on = state.feeds.some(f => f.url === sec.url);
      const c = el("button", "chip" + (on ? " on" : ""), (on ? "✓ " : "+ ") + sec.title); c.type = "button"; c.disabled = on;
      c.setAttribute("aria-label", (on ? "Following " : "Add ") + sec.title);
      c.onclick = async () => {
        c.disabled = true; c.textContent = "Adding…";
        try{ const {feed, count} = await addFeed(sec.url, true, "web"); c.textContent = "✓ " + sec.title; c.classList.add("on"); setMsg(`Added ${feed.title} with ${storyCount(count)}.`); }
        catch(err){ c.disabled = false; c.textContent = "+ " + sec.title; setMsg(err.message, true); }
      };
      chips.append(c);
    });
    tog.onclick = () => { chips.hidden = !chips.hidden; tog.setAttribute("aria-expanded", String(!chips.hidden)); tog.textContent = chips.hidden ? `Choose sections (${r.sections.length})` : "Hide sections"; };
    const wrap = el("div", "rsec-wrap"); wrap.append(tog, chips); li.append(wrap);
  }
  return li;
}

$("#addInput").addEventListener("input", e => {
  const t = e.target.value.trim();
  $("#addBtn").textContent = !t || isAddress(t) ? "Add" : "Search";
  if (!t){ search.q = ""; search.seq++; renderTopResults(); }
});
$("#addForm").addEventListener("submit", async e => {
  e.preventDefault();
  const input = $("#addInput"), btn = $("#addBtn");
  const raw = input.value.trim(); if (!raw) return;
  setMsg("");
  if (!isAddress(raw)){ startSearch(raw); return; }
  search.q = ""; renderTopResults();
  // Website: a private link needs the person's say-so before it goes through our service
  const looksPriv = isPrivateUrl(raw) || (!/^[a-z]+:/i.test(raw) && isPrivateUrl("https://" + raw));
  if (!IS_APP && looksPriv && webPrivAllow !== raw){ privOffer(raw); return; }
  btn.disabled = true; setMsg(looksPriv ? (IS_APP ? "Private feed: loading it straight from this device…" : "Private feed: loading it through YourFeed's service…") : "Looking for the feed…");
  try{
    const {feed, count} = await addFeed(raw);
    input.value = ""; btn.textContent = "Add";
    webPrivAllow = "";
    setMsg(`Added ${feed.title} with ${storyCount(count)}.` + (feed.private ? (feed.webOk ? " It's private: on the website it's read through YourFeed's service (never stored), and its link is left out of reports and exports." : " It's private: only this device fetches it, and its link is left out of reports and exports.") : ""));
  }catch(err){
    if (err && err.gnEmpty){ gnEmptyOffer(err.gnEmpty); return; }
    // Website: the link turned out to be a private feed (found by following it): ask, then try again
    if (err && err.needsConsent && !IS_APP && webPrivAllow !== raw){ privOffer(raw); return; }
    const m = String(err && err.message || "");
    setMsg(/failed to fetch|networkerror|load failed|couldn't connect/i.test(m) ? "Couldn't reach that address. Check the link, or try again when you're online." : m.replace(/\.$/, "") + ".", true);
  }finally{ btn.disabled = false; }
});
renderFilterChips($("#searchFilters"), renderAllResults);
