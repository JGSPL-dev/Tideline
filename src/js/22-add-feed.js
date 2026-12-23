// Adding a feed (addFeed): tidying names, private-feed consent on the website, empty Google topics, sharing a pasted
// site's domain with the community list.

function cleanTitle(t, url){
  t = (t || "").replace(/\s+/g, " ").trim();
  const nq = newsQuery(url);
  // A feed from our list: the name we know it by (Google News is just the route for sites without a feed)
  const dirName = (DIRECTORY.find(([, u]) => u === url) || [])[0];
  if (dirName) return dirName;
  if (nq && nq.site){
    const known = NO_FEED.find(([, s]) => s === nq.site) || DIRECTORY.find(([, u]) => u.includes(nq.site));
    return known ? known[0] : nq.site.replace(/^www\./, "").split("/")[0];
  }
  if (nq && nq.q && (/google news/i.test(t) || !t)) return "g/" + nq.q;
  // Google News topic / publication feeds: "Analogue - Latest - Google News" → "Analogue"
  if (nq && /google news$/i.test(t)){ const c = t.replace(/\s*[-–|]\s*(?:(?:latest|top stories|headlines|news)\s*[-–|]\s*)?google news$/i, "").trim(); if (c) return c; }
  const sub = (url || "").match(/reddit\.com\/r\/(\w+)/i);
  if (sub && (/submissions|^r\/|^\w+$/i.test(t) || !t)) return "r/" + ((t.match(/:\s*(\w+)\s*$/) || [])[1] || sub[1]);
  if (/bsky\.app\/profile\//.test(url || "")){
    const m = t.match(/^@?\S+\s+-\s+(.+)$/);
    const name = (m ? m[1] : t.replace(/^@/, "").replace(/\.bsky\.social$/, "")).trim();
    return /^bs\//.test(name) ? name : "bs/" + name;
  }
  return /youtube\.com|reddit\.com|news\.google\.com/.test(url || "") ? t : tidySiteName(t);
}
// Website feeds often carry filler around the name: "IGN All", "Latest updates - X", "X | RSS Feed", "Home | X", "X: Latest News"
const FILLER = "(?:all(?: (?:posts|articles|news|content|stories|the latest))?|latest(?: (?:news|articles|posts|stories|updates|headlines|content|from))?|recent (?:posts|articles|news)|rss(?: feed)?|atom(?: feed)?|news ?feed|feed|home(?: ?page)?|homepage|front page|articles|posts|blog posts|top stories|headlines|updates|everything)";
function tidySiteName(t){
  const orig = t = (t || "").trim();
  for (let n = 0; n < 4; n++){
    const before = t;
    t = t.replace(new RegExp("\\s*(?:[-–—|:»·]\\s*)?" + FILLER + "\\s*$", "i"), "").trim();
    t = t.replace(new RegExp("^" + FILLER + "\\s*(?:[-–—|:»·]|from|on)\\s*", "i"), "").trim();
    t = t.replace(/\s*[-–—|:»·]\s*$/, "").replace(/^\s*[-–—|:»·]\s*/, "").trim();
    if (t === before) break;
  }
  return t.length >= 2 ? t : orig;
}
async function addFeed(raw, direct, kind){
  const feed = {id: uid(), url: "", title: "", color: nextColor()};
  if (kind === "bluesky" || kind === "mastodon" || kind === "lemmy") feed.kind = "social";
  if (kind === "peertube") feed.kind = "video";
  if (kind === "flipboard") feed.kind = "web";
  // A private link pasted without https:// is still a private link (and used as it is, with https://)
  const rawT = String(raw).trim(), privUrl = isPrivateUrl(rawT) ? rawT : !/^[a-z]+:/i.test(rawT) && isPrivateUrl("https://" + rawT) ? "https://" + rawT : "";
  if (privUrl) feed.private = true;
  // Website: allowed through our service (privOffer)
  // (it covers whatever the pasted link turns out to be: a link without https://, or one that leads to a private feed)
  if (!IS_APP && webPrivAllow && webPrivAllow === String(raw).trim()) feed.webOk = true;
  let p;
  if (direct){
    // From search: the feed address is already known, so load it straight away.
    // Only if that fails, look for the feed again from the site's home page.
    if (state.feeds.some(f => f.url === raw)) throw new Error("You already follow that feed");
    // The address goes on the feed first: a "#only=/path/" filter on a sitemap is read from it while parsing
    try{ feed.url = raw; p = await loadFeed(raw, feed); }
    catch(e){
      let res; try{ res = await resolveInput(new URL(raw).origin); }catch{ throw e; }
      feed.url = res.url;
      p = res.text ? parseFeed(res.text, feed) : await loadFeed(res.url, feed);
    }
  } else if (feed.private){
    // A private feed link is used exactly as pasted, straight from the phone (website: through our service, allowed): no lookups anywhere else
    feed.url = privUrl || rawT;
    p = await loadFeed(feed.url, feed);
  } else {
    const res = await resolveInput(raw);
    feed.url = res.url;
    try{ p = res.text ? parseFeed(res.text, feed) : await loadFeed(res.url, feed); }
    catch(e){
      if (/news\.google\.com\/rss\/topics\//.test(feed.url) && /no stories/i.test(e.message || "")){ const g = new Error("Google's feed for this topic is empty"); g.gnEmpty = {name: cleanTitle(e.feedTitle || "", feed.url) || "", url: feed.url}; throw g; }
      throw e;
    }
  }
  if (state.feeds.some(f => f.url === feed.url)) throw new Error("You already follow that feed");
  if (isPrivateUrl(feed.url)) feed.private = true; else delete feed.webOk;
  if (isSocialFeed(feed) && isBlocked(feed.url)) throw new Error("YourFeed doesn't show adult content");
  // Google keeps feeds for its news sections, but the feed of a "thing" topic (a company, a person: Analogue the
  // games company) is often empty even though its web page has stories. Offer a search for its name instead.
  if (/news\.google\.com\/rss\/topics\//.test(feed.url) && !p.items.length){
    const e = new Error("Google's feed for this topic is empty"); e.gnEmpty = {name: cleanTitle(p.title, feed.url) || "", url: feed.url}; throw e;
  }
  feed.title = cleanTitle(p.title, feed.url) || new URL(feed.url).hostname.replace(/^www\./, "");
  feed.lastFetched = Date.now(); feed.everyMin = p.everyMin || null; feed.audio = isPodcastFeed(p.items);
  if (p.icon && !/redditstatic\.com/.test(p.icon)) feed.icon = p.icon; if (p.site) feed.site = p.site;
  if (!feed.icon) setTimeout(() => fetchSourceIcon(feed), 500);
  // Sorted into a category straight away; "Change" lets people move it
  const cat = categorise(feed, p.items); feed.autoCat = true;
  if (cat) feed.folder = makeFolder(cat);
  state.feeds.push(feed);
  state.items = mergeHistory(state.items, p.items).map(i => i.feedId === feed.id ? {...i, seen: Math.min(i.seen || 0, state.baseline)} : i);
  save(); renderFeedList(); renderChips(); renderStatus(); renderList();
  showFolderNote(feed);
  if (!direct) shareSite(feed, raw);
  return {feed, count: state.items.filter(i => i.feedId === feed.id).length};
}
// Community list: when a pasted website works, tell our service its address only (e.g. bbcgoodfood.com), nothing else.
// Never private feeds, social accounts, YouTube, Reddit, podcasts or Google News; off with Settings → Sources → Help improve search
function siteDomain(u){ try{ return new URL(/^https?:/i.test(u) ? u : "https://" + u).hostname.toLowerCase().replace(/^(www|feeds?|rss)\./, ""); }catch{ return ""; } }
function shareSite(feed, raw){
  const pref = store.get("yf.shareSites", null);    // null: not asked yet
  if (pref === false || !serviceBase() || isPrivateFeed(feed) || isPrivateUrl(String(raw)) || platformOf(feed) !== "Websites" || /news\.google\.com/.test(feed.url)) return;
  const d = siteDomain(feed.site || raw) || siteDomain(feed.url);
  if (!d || DIRECTORY.some(([, u]) => siteOf(u).split("/")[0].replace(/^(www|feeds?|rss)\./, "") === d)) return;   // already in our list
  if (pref === true) return sendSite(d);
  // First time: ask, under the "Added to" note, and remember the answer (Settings → Sources changes it)
  const box = $("#addFolder"); if (!box) return;
  box.hidden = false;
  const row = el("div", "fnote share-ask");
  row.append(el("span", null, `Share ${d} so other YourFeed users can find it? Only the address is sent.`));
  const yes = el("button", "linkbtn", "Share"), no = el("button", "linkbtn", "No thanks"); yes.type = no.type = "button";
  const done = (on, text) => { store.set("yf.shareSites", on); $("#shareSites").checked = on; row.replaceWith(el("div", "fnote", text)); };
  yes.onclick = () => { done(true, "Thanks. Change this any time in Settings → Sources."); sendSite(d); };
  no.onclick = () => done(false, "Not shared. Change this any time in Settings → Sources.");
  row.append(yes, no); box.append(row);
}
function sendSite(d){ postService("/community/add", {domain: d}).catch(() => {}); }
// The approved community list, refreshed at most once a day and searched on the phone like our own list
function loadCommunity(){
  if (!serviceBase() || Date.now() - store.get("yf.communityAt", 0) < 86400000) return;
  viaService("/community/list", {}, 15000).then(t => { const j = JSON.parse(t); if (Array.isArray(j.sites)){ store.set("yf.community", j.sites.slice(0, 5000)); store.set("yf.communityAt", Date.now()); } }).catch(() => {});
}
const storyCount = n => `${n} stor${n === 1 ? "y" : "ies"}`;
// Is this something to add directly, rather than words to search for?
const isAddress = t => /^https?:\/\//i.test(t) || /^@[\w.-]{2,}$/.test(t) || /^UC[\w-]{22}$/.test(t) || /^r\/\w+$/i.test(t) ||
  (!/\s/.test(t) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t));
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
