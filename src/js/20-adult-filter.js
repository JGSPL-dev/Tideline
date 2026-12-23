/* ---------- adult content on social sources (always on, no setting; 1 Dec 2026) ---------- */
// Social search results, live posts and posts from social feeds (Bluesky, Mastodon, Lemmy, PeerTube) are checked
// against: the platforms' own adult labels and flags, clearly sexual words, and the block list (servers and accounts:
// built-in, plus the service's /blocklist fetched once a day). Websites, YouTube and podcasts aren't filtered.
// Clearly sexual words and phrases only. Identity words (gay, lesbian, bi, trans, queer) never count on their own;
// "twink" only next to movies/videos/pics. Whole words, so "Cumbria", "Essex", "Scunthorpe", "The Kinks", "Ford
// Escort", "Pussy Riot", "blue tits" and "The Naked Chef" are fine (tested: tests/browser/test_adult.py).
const ADULT_WORDS = /(?:^|[^\p{L}\p{N}])(porn\p{L}*|pr0n|xxx+|nsfw|onlyfans|only\s?fans|fansly|hentai|nudes?|nudity|nudist\p{L}*|fetish\p{L}*|bdsm|camgirls?|cam\s?models?|sex\s?work(?:er|ers|ing)?|erotic\p{L}*|erotica|lewd|horny|milfs?|dilfs?|cumshots?|dick\s?pics?|boobs?|titties|lolicon|shotacon|yiff\p{L}*|rule\s?34|r18|twinks?\s+(?:movies?|videos?|vids|pics|photos|porn|sex)|(?:gay|lesbian|bi)\s+(?:porn|sex\s?videos?|xxx))(?=$|[^\p{L}\p{N}])/iu;
const ADULT_AGE = /(?:^|\s)18\s?\+(?:\s|$|[^\p{L}\p{N}])|\b(?:adults?\s+only|over\s?18s?\s+only|minors?\s+(?:dni|do\s+not\s+interact))\b/iu;
const adultText = t => !!t && (ADULT_WORDS.test(t) || ADULT_AGE.test(t));
const ADULT_LABELS = new Set(["porn", "sexual", "nudity", "graphic-media", "gore", "sexual-figurative"]);
const BLOCK_SERVERS = ["baraag.net", "pawoo.net"];
function loadBlockList(){
  if (!serviceBase() || Date.now() - store.get("yf.blocklistAt", 0) < 86400000) return;
  viaService("/blocklist", {}, 15000).then(t => { const j = JSON.parse(t);
    store.set("yf.blocklist", {servers: (j.servers || []).slice(0, 5000), accounts: (j.accounts || []).slice(0, 5000)}); store.set("yf.blocklistAt", Date.now()); }).catch(() => {});
}
// Is any of these addresses or handles ("https://server/@name", "@name@server", "name.bsky.social") on the block list?
function isBlocked(...xs){
  const b = store.get("yf.blocklist", {}), servers = [...BLOCK_SERVERS, ...(b.servers || [])], accounts = new Set(b.accounts || []);
  return xs.filter(Boolean).some(x => {
    x = String(x).toLowerCase();
    const acct = x.match(/@?([\w.-]+)@([\w-]+(?:\.[\w-]+)+)/), at = x.match(/^https?:\/\/([^/]+)\/@([\w.-]+)/);
    let host = ""; try{ host = /^https?:/.test(x) ? new URL(x).hostname : acct ? acct[2] : x; }catch{}
    if (acct && accounts.has(acct[1] + "@" + acct[2])) return true;
    if (at && accounts.has(at[2] + "@" + at[1])) return true;
    return !!host && servers.some(sv => host === sv || host.endsWith("." + sv));
  });
}
const isAdultSocial = ({labels, nsfw, text, ids = []}) => !!nsfw || (labels || []).some(l => ADULT_LABELS.has(String(l && l.val || l))) || adultText(text) || isBlocked(...ids);
const isSocialFeed = f => platformOf(f) === "Social" || /\/feeds\/videos\.xml\?videoChannelName=/.test(f.url || "");
async function searchSocial(q){
  // Mastodon accounts only when the search is for one ("@name@server"); its search still finds Lemmy communities and
  // PeerTube channels (1 Dec 2026)
  const mastoQ = /^@?[\w.-]+@[\w-]+(\.[\w-]+)+$/.test(q.trim());
  const out = [];
  const bsky = getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?limit=15&q=" + encodeURIComponent(q)).then(async j => {
    let actors = j.actors || [];
    // Leave out accounts with fewer than 10 posts: search only knows names, so ask for their post counts
    try{
      if (actors.length){
        const pj = await getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfiles?" + actors.map(a => "actors=" + encodeURIComponent(a.did)).join("&"), 8000);
        const posts = new Map((pj.profiles || []).map(x => [x.did, x.postsCount || 0]));
        if (posts.size) actors = actors.filter(a => (posts.get(a.did) || 0) >= 10);
      }
    }catch{}
    for (const a of actors){
      const r = {kind: "bluesky", title: a.displayName || a.handle, url: `https://bsky.app/profile/${a.did}/rss`,
        website: `https://bsky.app/profile/${a.handle}`, site: "@" + a.handle, desc: htmlToText(a.description || ""), icon: safeUrl(a.avatar || ""), person: true};
      const h = a.handle || "";
      if (/\.ap\.brid\.gy$/.test(h)) continue;                                                      // a fediverse account copied in: Mastodon search finds the original
      if (/\.web\.brid\.gy$/.test(h)){ out.push(directFor(r.title, h.replace(/\.web\.brid\.gy$/, ""))); continue; }   // a website copied in
      if (isAdultSocial({labels: a.labels, text: [r.title, r.desc, h].join(" "), ids: [h]})) continue;
      const bot = (a.labels || []).some(l => l.val === "bot") || MIRROR_NOTE.test(r.desc);
      if (bot && MIRROR_WHAT.test(r.desc + " " + r.title)){ out.push(directFor(r.title, "")); continue; }
      out.push(r);
    }
  });
  const masto = getJSON("https://mastodon.social/api/v2/search?type=accounts&limit=15&q=" + encodeURIComponent(q)).then(j => {
    for (const a of j.accounts || []){
      if (!a.url || /threads\.(net|com)/i.test(a.url) || (a.statuses_count || 0) < 10) continue;
      const r = {kind: "mastodon", title: a.display_name || a.username, url: a.url.replace(/\/$/, "") + ".rss",
        website: a.url, site: "@" + a.acct + (a.acct.includes("@") ? "" : "@mastodon.social"), desc: htmlToText(a.note || ""),
        followers: a.followers_count || 0, icon: safeUrl(a.avatar_static || a.avatar || ""), person: true};
      if (isAdultSocial({text: [r.title, r.desc, a.acct].join(" "), ids: [a.url, "@" + a.acct]})) continue;
      const x = sortSocial(r, {bot: !!a.bot, group: !!a.group, acct: a.acct || "", name: a.username || ""});
      if (x && x.kind === "mastodon" && !mastoQ) continue;
      out.push(x);
    }
  });
  const res = await Promise.allSettled([bsky, masto]);
  if (!out.length && res.every(r => r.status === "rejected")) throw new Error("unreachable");
  // Mirrors removed, and one result per address
  const seen = new Set();
  return out.filter(r => r && !seen.has(r.url) && seen.add(r.url));
}
// Social search turns up copies of things we can read directly. Sort each result:
//  · bridges (brid.gy) and feed-bot copies of a publisher → the publisher itself (our directory, else its website)
//  · Bluesky accounts bridged into the fediverse → the Bluesky account; fediverse accounts bridged into Bluesky → left to Mastodon search
//  · Flipboard (kept: its magazines are curated) → filed as articles
//  · Lemmy communities → their own feed (Conversations); PeerTube channels → their video feed (Videos); WordPress blogs → the blog's feed (Articles)
const MIRROR_NOTE = /\b(unofficial|automated|auto-?post(s|ed|ing)?|rss|bot|mirror)\b/i, MIRROR_WHAT = /\b(feed|headlines|articles|news|posts|links|stories)\b/i;
function directFor(name, domain){
  const sq = squash(name || ""), d = (domain || "").replace(/^www\./, "");
  const hit = DIRECTORY.find(([n, u]) => (sq && squash(n) === sq) || (d && siteOf(u).split("/")[0] === d));
  if (hit) return {kind: "web", title: hit[0], url: hit[1], site: siteOf(hit[1]) || "News topic", website: siteOf(hit[1]) ? "https://" + siteOf(hit[1]).split("/")[0] : undefined, desc: "Read straight from the publisher"};
  if (d && /\./.test(d)) return {kind: "web", title: name || d, url: "https://" + d + "/", site: d, website: "https://" + d + "/", desc: "The website itself, read directly"};
  return null;
}
function sortSocial(r, m){
  let host = ""; try{ host = new URL(r.website || r.url).hostname.replace(/^www\./, ""); }catch{}
  const user = (m.acct || "").split("@")[0], acctHost = (m.acct || "").split("@")[1] || host;
  // Bridges
  if (/(^|\.)web\.brid\.gy$/.test(acctHost) || /\.web\.brid\.gy$/.test(user)) return directFor(r.title, user.replace(/\.web\.brid\.gy$/, ""));
  if (/(^|\.)bsky\.brid\.gy$/.test(acctHost)) return {...r, kind: "bluesky", url: `https://bsky.app/profile/${user}/rss`, website: `https://bsky.app/profile/${user}`, site: "@" + user};
  if (/\.ap\.brid\.gy$/.test(user) || /(^|\.)ap\.brid\.gy$/.test(acctHost)) return null;
  // Flipboard: kept, filed as articles
  if (/flipboard\.(com|social)$/.test(acctHost)) return {...r, kind: "flipboard", person: false, site: "Flipboard · @" + m.acct};
  // Lemmy community
  const lc = (r.website || "").match(/^https?:\/\/([^/]+)\/c\/([\w.-]+)\/?$/);
  if (lc && m.group) return {...r, kind: "lemmy", url: `https://${lc[1]}/feeds/c/${lc[2]}.xml?sort=New`, site: `Lemmy · ${lc[2]}@${lc[1]}`, person: false};
  // PeerTube channel
  const pt = (r.website || "").match(/^https?:\/\/([^/]+)\/(?:video-channels|c)\/([\w.-]+)\/?$/);
  if (pt && /\b(mirror|re-?upload(s|ed)?|archive[sd]?)\b/i.test(r.desc + " " + r.title) && /youtube|yt\b/i.test(r.desc + " " + r.title)) return null;   // a copy of a YouTube channel
  if (pt && (m.group || /video-channels/.test(r.website))) return {...r, kind: "peertube", url: `https://${pt[1]}/feeds/videos.xml?videoChannelName=${pt[2]}`, site: `PeerTube · ${pt[2]}@${pt[1]}`, person: false};
  // WordPress blog on the fediverse
  if (/\/author\/[\w.-]+\/?$/.test(r.website || "") || (user && user === acctHost)) return {...directFor(r.title, acctHost), desc: r.desc || "The blog itself, read directly"};
  // A bot reposting a publisher's feed → the publisher
  if ((m.bot || MIRROR_NOTE.test(r.desc)) && MIRROR_WHAT.test(r.desc + " " + r.title)) return directFor(r.title, "") || null;
  return r;
}
const SEARCHERS = {web: searchWebAll, youtube: searchYouTubeAll, podcasts: searchPodcasts, news: searchNews, social: searchSocial};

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
// Website: private (paid) feeds. The app reads them straight from the phone; the website can't (the browser isn't
// allowed to read other sites' feeds), so the link would have to pass through our service. Ask first, per feed.
let webPrivAllow = "";   // the one private link the person just allowed on the website (not saved)
function privOffer(raw){
  setMsg("Private feeds work in the YourFeed app, where your link never leaves your device.", false);
  const box = $("#addFolder"); box.hidden = false; box.textContent = "";
  box.append(el("p", "hint", "To read it on this website instead, your private link has to pass through YourFeed's service each time it's checked. It's used only to fetch the feed: never stored, cached or logged, and never shared."));
  const go = el("button", "btn primary", "Allow and add"); go.type = "button";
  go.onclick = () => { webPrivAllow = raw; box.hidden = true; box.textContent = ""; $("#addForm").requestSubmit ? $("#addForm").requestSubmit() : $("#addBtn").click(); };
  box.append(go);
}
// A Google News topic whose feed is empty: follow a Google News search for its name instead, which the person can
// narrow ("Analogue" Pocket OR 3D) so it stays on the right subject
function gnEmptyOffer({name, url}){
  setMsg(`Google's feed for ${name ? "“" + name + "”" : "that topic"} is empty: it only fills the feeds of its news sections. You can follow a Google News search for it instead.`, true);
  const box = $("#addFolder"); box.hidden = false; box.textContent = "";
  box.append(el("span", "fb-lbl", "Search Google News for"));
  const q = el("input"); q.type = "text"; q.value = name ? `"${name}"` : ""; q.setAttribute("aria-label", "Search words"); q.maxLength = 200;
  const go = el("button", "btn primary", "Follow this search"); go.type = "button";
  const hint = el("p", "hint", `Add words to keep it on the right one, e.g. ${name ? "“" + name + "” " : ""}Pocket OR 3D. Quotes keep words together.`);
  go.onclick = async () => {
    const words = q.value.trim(); if (!words) return;
    let ed = "hl=en-GB&gl=GB&ceid=GB:en"; try{ const u = new URL(url); ed = `hl=${u.searchParams.get("hl") || "en-GB"}&gl=${u.searchParams.get("gl") || "GB"}&ceid=${u.searchParams.get("ceid") || "GB:en"}`; }catch{}
    go.disabled = true; setMsg("Looking for stories…");
    try{
      const {feed, count} = await addFeed(`https://news.google.com/rss/search?q=${encodeURIComponent(words)}&${ed}`, true);
      if (name){ feed.title = name; save(); renderFeedList(); renderList(); }
      $("#addInput").value = "";
      setMsg(count ? `Added ${feed.title} with ${storyCount(count)}.` : `Added ${feed.title}. No stories yet: try fewer words.`);
    }catch(e){ setMsg(String(e && e.message || "Couldn't add that").replace(/\.$/, "") + ".", true); go.disabled = false; }
  };
  box.append(q, go, hint);
}
renderFilterChips($("#searchFilters"), renderAllResults);

