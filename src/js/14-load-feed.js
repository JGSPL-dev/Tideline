// Loading one feed (loadOneFeed): straight from the publisher first, then the service; YouTube, Google News and Bing
// routes; each route's answer is recorded for the edit screen.

async function loadFeed(url, feed){
  if (ytChannelOf(url)) return loadYouTube(url, feed);
  if (!redditJsonUrl(url)) return loadOneFeed(url, feed);   // loadOneFeed stashes its own articles
  // In the app: one request, newest posts, straight from the phone. Only fall back if Reddit refuses.
  if (IS_APP){
    const v = redditVariants(url), direct = v ? v[1] : url;
    try{
      const r = await fetchWithTimeout(direct, 15000);
      if (!r.ok) throw new Error("Reddit answered with error " + r.status);
      const t = await readCapped(r);
      if (!looksLikeFeed(t)) throw new Error(notFeedReason(t));
      const p = parseFeed(t, feed);
      if (p.items.length){
        feed.routes = [{k: "phone", ok: true, n: p.items.length, newest: Math.max(0, ...p.items.map(i => i.date || 0))}];
        return {title: p.title, items: stashArticles(p.items), everyMin: p.everyMin || null, icon: p.icon, site: p.site};
      }
    }catch(e){ feed._phoneErr = String(e.message || "Failed").replace(/\.$/, ""); }
  }
  const variants = redditVariants(url) || [url];
  const logs = variants.map(() => ({}));
  const jsonLog = {};
  const tasks = [
    fetchViaRedditJson(url, feed).then(r => { const newest = Math.max(0, ...r.items.map(i => i.date || 0)); Object.assign(jsonLog, {ok: true, n: r.items.length, newest}); return r; },
      e => { Object.assign(jsonLog, {ok: false, err: String(e.message || "Failed").replace(/\.$/, "")}); throw e; }),
    ...variants.map((v, i) => loadOneFeed(v, feed, logs[i]))
  ];
  const done = new Array(tasks.length).fill(null), errs = [];
  tasks.forEach((t, i) => t.then(r => { done[i] = r; }, e => { errs.push(e); }));
  const anyStories = Promise.any(tasks.map(t => t.then(r => { if (!r.items.length) throw new Error("empty"); return r; }))).catch(() => null);
  if (await anyStories) await Promise.race([Promise.allSettled(tasks), new Promise(r => setTimeout(r, 4000))]);
  else await Promise.allSettled(tasks);
  // What each route said, best result across the Reddit variants
  const best = {};
  logs.forEach(l => (l.routes || []).forEach(r => {
    const b = best[r.k], score = x => x.ok ? 2 + (x.n || 0) : x.slow || x.skip ? 0 : 1;
    if (!b || score(r) > score(b)) best[r.k] = r;
  }));
  feed.routes = [...(feed._phoneErr ? [{k: "phone", ok: false, err: feed._phoneErr}] : []), {k: "reddit", ...(Object.keys(jsonLog).length ? jsonLog : {slow: true})}, ...Object.values(best)];
  delete feed._phoneErr;
  const ok = done.filter(Boolean);
  if (!ok.some(g => g.items.length)){
    if (ok.length) throw new Error("Every route answered with no stories");
    throw errs.find(e => e && !/empty|All promises/i.test(e.message)) || new Error("Couldn't reach that feed");
  }
  return {title: (ok.find(g => g.title) || {}).title || "", items: stashArticles(mergeItems(ok.map(g => g.items))), everyMin: Math.max(0, ...ok.map(g => g.everyMin || 0)) || null};
}
// Why a route's answer isn't a feed
function notFeedReason(t){
  if (BLOCKED_PAGE.test(t) || /Access denied/i.test(t)) return "Blocked by the site's bot protection";
  if (/<html|<!doctype html/i.test(t.slice(0, 2000))) return "Sent a web page, not a feed";
  return "Didn't send a feed";
}
const ROUTE_NAMES = {ytapi: "YourFeed service (shared copy)", ytfeed: "YouTube feed", ytplaylist: "YouTube uploads feed", ytpage: "YouTube channel page", phone: "Reddit RSS, from your phone", reddit: "Reddit, from this device", direct: IS_APP ? "Direct from your phone" : "Direct from this browser", service: "YourFeed service"};
async function loadOneFeed(url, feed, logOut){
  const bing = feed && isGN(url) ? bingFor(url, feed) : null;
  if (bing && gnCooling()){ const r = await loadOneFeedFrom(bing, feed, logOut); r.via = "bing"; return r; }
  try{
    const r = await loadOneFeedFrom(url, feed, logOut);
    if (bing && !r.unchanged && !r.items.length) throw new Error("The feed has no stories");
    return r;
  }catch(e){
    if (!bing || !(GN_REFUSED.test(e.message || "") || /no stories|busy/i.test(e.message || ""))) throw e;
    try{ const r = await loadOneFeedFrom(bing, feed, logOut); r.via = "bing"; return r; }catch{ throw e; }
  }
}
async function loadOneFeedFrom(url, feed, logOut){
  // Direct from the publisher, and the YourFeed service (in the app only if direct fails).
  // What each route said is kept on the feed (feed.routes) so the menu can show why a source isn't updating.
  const log = {};
  const take = (key, p) => p.then(t => {
    if (t === NOT_MODIFIED){ log[key] = {ok: true, n: 0, unchanged: true}; return {title: feed.title, items: [], everyMin: feed.everyMin || null, unchanged: true}; }
    const r = parseFeed(t, feed);
    log[key] = {ok: true, n: r.items.length, newest: Math.max(0, ...r.items.map(i => i.date || 0))};
    return r;
  }, e => {
    log[key] = e && e.message === "skip" ? {skip: true} : {ok: false, err: String(friendlyNetErr(e).message || "Failed").replace(/\.$/, "")};
    throw e;
  });
  const priv = isPrivateFeed(feed) || isPrivateUrl(url);
  if (priv && !IS_APP && !(feed && feed.webOk)){
    const r = [{k: "direct", ok: false, err: "Private feeds work in the YourFeed app"}]; if (logOut) logOut.routes = r; else feed.routes = r;
    const e = new Error("Private feeds work in the YourFeed app"); e.needsConsent = true; throw e;   // the add form offers to allow it
  }
  // Website, private feed the person allowed: the service is the only way (the browser can't read it directly)
  if (priv && !IS_APP){
    const res = await Promise.allSettled([take("service", privateViaService(url, 16000))]);
    const r = [{k: "service", ...(log.service || {slow: true})}]; if (logOut) logOut.routes = r; else feed.routes = r;
    if (res[0].status === "fulfilled") return res[0].value;
    throw res[0].reason;
  }
  const direct = take("direct", feedDirect(url, 12000, feed));
  const hasService = !!serviceBase() && !priv;
  const gate = () => IS_APP ? direct.then(r => { if (r.items.length || r.unchanged) throw new Error("skip"); }, () => {}) : Promise.resolve();
  const service = hasService ? take("service", gate().then(() => feedViaService(url, 14000))) : null;
  const routes = service ? [direct, service] : [direct];
  const keep = () => { const r = ["direct", ...(hasService ? ["service"] : [])].map(k => ({k, ...(log[k] || {slow: true})})); if (logOut) logOut.routes = r; else feed.routes = r; };
  const settled = await Promise.allSettled(routes);
  keep();
  const got = settled.filter(x => x.status === "fulfilled").map(x => x.value);
  if (!got.length){
    const errs = settled.map(x => x.reason).filter(e => e && e.message !== "skip");
    const real = errs.find(e => !/Blocked by the browser/.test(friendlyNetErr(e).message));
    if (!IS_APP && !hasService && !real) throw new Error("This feed can't be read in a browser without the YourFeed service");
    throw errs.find(e => !/Blocked by the browser/.test(e.message)) || errs[0] || new Error("Couldn't reach that feed");
  }
  if (!got.some(g => g.items.length)){
    if (got.some(g => g.unchanged)) return {title: feed.title, items: [], everyMin: feed.everyMin || null, unchanged: true};
    const e = new Error("The feed has no stories"); e.feedTitle = (got.find(g => g.title) || {}).title || ""; throw e;
  }
  const title = (got.find(g => g.title) || got[0]).title;
  const everyMin = Math.max(0, ...got.map(g => g.everyMin || 0)) || null;
  const icon = (got.find(g => g.icon) || {}).icon || "", site = (got.find(g => g.site) || {}).site || "";
  return {title, items: stashArticles(mergeItems(got.map(g => g.items))), everyMin, icon, site};
}
