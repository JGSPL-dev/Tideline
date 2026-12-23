// Settings: the service address, downloads, podcast settings, the search list check, FAQs, what we support, community
// list approvals.

// What YourFeed can follow, and what it can't (with the short reason). Shown once to new users, and in Settings → FAQs
const SUPPORT_YES = [
  ["Websites, blogs and newsletters", "Anything with a public feed."],
  ["YouTube channels", "Search by name or paste a link."],
  ["Communities", "Lemmy communities and forums with feeds."],
  ["Podcasts", "Any public show, plus paid ones from Patreon, Supercast or Substack."],
  ["News topics", "Any subject or site, via Google News."],
  ["Bluesky and Mastodon", "Public accounts."]
];
const SUPPORT_NO = [
  ["X, Meta and TikTok", "Block outside apps or have no feeds."],
  ["Reddit", "Stopped offering feeds on 13 November 2026."],
  ["Exclusive and paid-for content", "Locked to the content provider."]
];
function supportInfo(){
  const wrap = el("div", "support");
  const list = (title, rows, cls) => {
    const sec = el("div", "support-sec " + cls); sec.append(el("h4", null, title));
    const ul = el("ul");
    rows.forEach(([name, why]) => { const li = el("li"); li.append(el("b", null, name), el("span", null, why)); ul.append(li); });
    sec.append(ul); return sec;
  };
  wrap.append(list("You can follow", SUPPORT_YES, "yes"), list("Not supported, and why", SUPPORT_NO, "no"));
  return wrap;
}
const FAQS = [
  ["Why can't YouTube play in the background?", "YouTube's rules don't allow it in other apps. Podcasts play in the background as normal."],
  ["Where's my data kept?", "On this device only. There's no account. Use Settings → Sources → Export to move your list to another device."],
  ["Is my paid podcast link safe?", "Yes. Private links are read straight from your phone and never sent to us, or included in reports, shares or exports unless you choose."],
  ["How are sources put into categories?", "Automatically, from the source's name and recent posts. Change it any time by editing the source."],
  ["A source stopped updating. What now?", "Most problems fix themselves. If one keeps failing, it shows under Settings → Sources → Source health with a plain reason."]
];
function renderFaqs(){
  const body = $("#faqBody"); if (!body || body.childElementCount) return;
  body.append(supportInfo());
  const qs = el("div", "faq-list"); qs.append(el("h4", "set-sub", "Questions"));
  FAQS.forEach(([q, a]) => { const d = el("details", "faq"); d.append(el("summary", null, q), el("p", null, a)); qs.append(d); });
  body.append(qs);
}
function initDownloads(){
  if (!CAN_DOWNLOAD) return;
  $("#dlSettings").hidden = false; $("#dlWifi").checked = state.dlWifi; $("#dlAutoDelete").checked = state.dlAutoDelete; renderDlSummary();
  $("#dlWifi").addEventListener("change", e => { state.dlWifi = e.target.checked; store.set("yf.dlWifi", state.dlWifi); });
  $("#dlAutoDelete").addEventListener("change", e => { state.dlAutoDelete = e.target.checked; store.set("yf.dlAutoDelete", state.dlAutoDelete); });
  let armed = false;
  $("#dlClear").onclick = async () => {
    if (!armed){ armed = true; $("#dlClear").textContent = "Tap again to delete all"; setTimeout(() => { armed = false; $("#dlClear").textContent = "Delete all downloads"; }, 4000); return; }
    for (const id of Object.keys(dl.list)) await deleteDownload(id, true);
    armed = false; $("#dlClear").textContent = "Delete all downloads"; toast("All downloads deleted");
  };
}
$("#podQueue").addEventListener("change", e => { state.podQueue = e.target.checked; store.set("yf.podQueue", state.podQueue); });
$("#keepBrowser").addEventListener("change", e => {
  state.keepInBrowser = e.target.checked; store.set("tl.keepbrowser", state.keepInBrowser);
  const h = $("#keepBrowserHint");
  if (state.keepInBrowser && !browserPackage()) h.textContent = "Saved, but this device or browser doesn't support it. It works in Chrome, Edge, Samsung Internet, Firefox and Opera on Android.";
  else h.textContent = "Stops apps like YouTube opening when you tap a story. Works on Android phones.";
});
function saveService(v){
  v = (v || "").trim().replace(/\/+$/, "");
  state.service = v && v !== SERVICE_DEFAULT ? v : "";
  store.set("yf.service", state.service);
}
$("#proxyInput").addEventListener("change", e => { saveService(e.target.value); $("#proxyMsg").textContent = "Saved."; });
$("#proxyTest").onclick = async () => {
  saveService($("#proxyInput").value);
  const m = $("#proxyMsg"); m.className = "msg";
  if (!serviceBase()){ m.textContent = "Add the service address first (it starts with https://)."; return; }
  m.textContent = "Testing…";
  try{
    const t = await feedViaService("https://feeds.bbci.co.uk/news/rss.xml", 14000);
    if (!looksLikeFeed(t)) throw new Error("It answered, but not with a feed. Check the address");
    m.textContent = "Working. Refreshing your feeds…";
    state.feeds.forEach(f => { if (f.error) f.lastFetched = 0; });
    await refreshAll(); m.textContent = "Working.";
  }catch(e){ m.className = "msg err"; m.textContent = (e.name === "AbortError" ? "No answer. Check the address" : e.message.replace(/\.$/, "")) + "."; }
};
// Try each service once from this device and show what works
$("#connCheck").onclick = async () => {
  const ul = $("#connResults"); ul.hidden = false; ul.textContent = "";
  const feed = "https://feeds.bbci.co.uk/news/rss.xml";
  const checks = [
    ["Direct from this device", () => fetchWithTimeout(feed, 8000).then(r => readCapped(r)).then(t => { if (!looksLikeFeed(t)) throw 0; })],
    ["YourFeed service", () => serviceBase() ? feedViaService(feed).then(t => { if (!looksLikeFeed(t)) throw 0; }) : Promise.reject(new Error("not set up"))],
    ["Apple podcasts", () => fetchWithTimeout("https://itunes.apple.com/search?media=podcast&limit=1&term=news", 9000).then(r => r.json())],
    ["Bluesky", () => fetchWithTimeout("https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?limit=1&q=news", 9000).then(r => r.json())],
    ["Mastodon", () => fetchWithTimeout("https://mastodon.social/api/v2/search?type=accounts&limit=1&q=news", 9000).then(r => r.json())]
  ];
  await Promise.all(checks.map(async ([name, run]) => {
    const li = el("li", "check-row"); const mark = el("span", "mark", "…"); const nm = el("span", null, name); const t = el("span", "ms", "");
    li.append(mark, nm, t); ul.append(li);
    const t0 = performance.now();
    try{ await run(); mark.textContent = "✓"; li.classList.add("ok"); t.textContent = Math.round(performance.now() - t0) + " ms"; }
    catch(e){ mark.textContent = "✕"; li.classList.add("bad"); t.textContent = e && e.message === "not set up" ? "not set up" : "blocked"; }
  }));
};
// Podcast controls: skip lengths and the speed each new episode starts at
function renderAudioPrefs(){
  const box = $("#audioPrefs"); if (!box) return; box.textContent = "";
  const row = (label, opts, cur, set) => {
    const r = el("div", "set-row"); r.append(el("span", null, label));
    const g = el("div", "seg"); g.setAttribute("role", "group"); g.setAttribute("aria-label", label);
    opts.forEach(([v, t]) => { const b = el("button", null, t); b.type = "button"; b.setAttribute("aria-pressed", String(v === cur)); b.onclick = () => { set(v); renderAudioPrefs(); const s2 = $("#ogStrip"); if (s2){ s2.remove(); ogStrip(); } }; g.append(b); });
    r.append(g); box.append(r);
  };
  row("Skip back", [[10, "10 s"], [15, "15 s"], [30, "30 s"]], BACK_S, v => { BACK_S = v; store.set("yf.skipBack", v); });
  row("Skip forward", [[10, "10 s"], [15, "15 s"], [30, "30 s"]], FWD_S, v => { FWD_S = v; store.set("yf.skipFwd", v); });
  row("Starting speed", [[0, "Last used"], [1, "1×"], [1.25, "1.25×"], [1.5, "1.5×"], [2, "2×"]], store.get("yf.startSpeed", 0), v => store.set("yf.startSpeed", v));
}
renderAudioPrefs();
document.querySelectorAll(".setfold .sf-chev").forEach(c => c.innerHTML = ICON_CHEV);
$("#shareSites").checked = store.get("yf.shareSites", null) === true;
$("#shareSites").onchange = e => store.set("yf.shareSites", e.target.checked);
setTimeout(loadCommunity, 4000);
setTimeout(loadBlockList, 5000);
renderFaqs();
// One settings folder open at a time: opening one folds the rest
document.querySelectorAll(".setfold").forEach(d => d.addEventListener("toggle", () => {
  if (!d.open) return;
  document.querySelectorAll(".setfold[open]").forEach(o => { if (o !== d) o.open = false; });
  setTimeout(() => { $("#panelSettings").scrollTop = 0; }, 0);
}));
// Check search list: load every DIRECTORY feed once from this device, report what fails, is empty, or only works via the site's home page
let dirReport = "";
$("#dirCheck").onclick = async () => {
  const btn = $("#dirCheck"), msg = $("#dirCheckMsg"), out = $("#dirCheckOut"), share = $("#dirCheckShare");
  btn.disabled = true; share.hidden = true; out.hidden = true; out.textContent = "";
  const list = DIRECTORY.map(([name, url]) => ({name, url}));
  let done = 0;
  const test = async e => {
    const t0 = Date.now();
    try{
      const p = parseFeed(await fetchFeedText(e.url, 15000), {id: "chk"});
      const n = (p.items || []).length, newest = Math.max(0, ...(p.items || []).map(i => i.date || 0));
      e.status = !n ? "empty" : newest && Date.now() - newest > 30 * 86400000 ? "stale" : "ok";
      e.info = n + " stories" + (newest ? ", newest " + ago(newest) : "");
    }catch(err){
      e.status = "fail"; e.info = (err && err.message || String(err)).slice(0, 120);
      // Would adding it still work, by finding the feed on the site?
      if (!/news\.google\.com/.test(e.url)){ try{ const r = await resolveInput(new URL(e.url).origin); if (r && r.url){ e.status = "moved"; e.info += " → found " + r.url; } }catch{} }
    }
    e.ms = Date.now() - t0; done++;
    msg.textContent = `Checked ${done} of ${list.length}…`;
  };
  // Google News one at a time, 2.5 s apart (it limits bursts); once it refuses twice in a row (or is already
  // pausing us) the rest aren't asked for and are listed as not checked rather than failing. Everything else
  // four at a time.
  const gn = list.filter(e => isGN(e.url)), rest = list.filter(e => !isGN(e.url));
  await Promise.all([pool(rest, 4, test), (async () => {
    let refusals = 0;
    for (const e of gn){
      if (refusals >= 2 || gnCooling()){ e.status = "skipped"; e.info = "not checked: Google News is limiting this phone, run the check again later"; done++; continue; }
      await test(e);
      refusals = e.status === "fail" && GN_REFUSED.test(e.info) ? refusals + 1 : 0;
      await new Promise(r => setTimeout(r, 2500));
    }
    if (refusals >= 2) for (let k = 0; k < 3; k++) gnRefused();   // three refusals in a row: also pause the feeds' own Google News checks
  })()]);
  const by = k => list.filter(e => e.status === k);
  const head = `YourFeed search list check · ${new Date().toLocaleString()} · ${IS_APP ? "app" : "website"}\n${by("ok").length} working · ${by("fail").length} failing · ${by("moved").length} feed moved · ${by("empty").length} empty · ${by("stale").length} nothing in 30 days${by("skipped").length ? ` · ${by("skipped").length} not checked` : ""}`;
  const skipped = by("skipped").length;
  const lines = (skipped ? [`[not checked] ${skipped} Google News entries: Google News started refusing this phone partway through, so the rest weren't asked for. Run the check again in an hour.`] : []).concat(["fail", "moved", "empty", "stale"].flatMap(k => by(k).map(e => `[${k}] ${e.name} — ${e.info} — ${e.url}`)));
  dirReport = head + "\n\n" + (lines.join("\n") || "Everything works.");
  msg.textContent = head.split("\n")[1];
  lines.slice(0, 200).forEach(l => out.append(el("li", null, l)));
  out.hidden = !lines.length; share.hidden = false; btn.disabled = false; btn.textContent = "Run again";
};
// Find news sitemaps: for every site we read through Google News, look for the site's own news sitemap
// Owner: approve or turn away websites waiting for the community list
$("#adminKey").value = store.get("yf.adminKey", "");
async function adminLoad(){
  const key = $("#adminKey").value.trim(), msg = $("#adminMsg"), out = $("#adminOut");
  if (!key){ msg.textContent = "Enter the owner key."; msg.className = "msg err"; return; }
  store.set("yf.adminKey", key);
  msg.className = "msg"; msg.textContent = "Loading…";
  try{
    const j = await postService("/community/admin", {action: "pending"}, {auth: key});
    out.textContent = ""; out.hidden = !j.pending.length;
    msg.textContent = `${j.pending.length} waiting · ${j.listed} listed · ${j.denied} turned away`;
    j.pending.forEach(({domain, people, at}) => {
      const li = el("li");
      li.append(el("b", null, domain), el("span", "hint", ` ${people} people · ${at ? ago(at) : ""} `));
      const act = (label, action) => { const b = el("button", "btn", label); b.type = "button";
        b.onclick = async () => { b.disabled = true;
          try{ await postService("/community/admin", {action, domain}, {auth: key}); li.replaceWith(el("li", "hint", `${domain}: ${action === "approve" ? "approved" : "turned away"}`)); }
          catch(e){ b.disabled = false; toast(e.message); } };
        return b; };
      const row = el("div", "iorow"); row.append(act("Approve", "approve"), act("Turn away", "deny")); li.append(row); out.append(li);
    });
  }catch(e){ msg.className = "msg err"; msg.textContent = e.message; }
}
$("#adminLoad").onclick = adminLoad;
$("#smCheck").onclick = async () => {
  const btn = $("#smCheck"), msg = $("#dirCheckMsg"), out = $("#dirCheckOut"), share = $("#dirCheckShare");
  if (!IS_APP){ msg.textContent = "This check needs the app: it reads each site directly."; return; }
  btn.disabled = true; share.hidden = true; out.hidden = true; out.textContent = "";
  const list = DIRECTORY.map(([name, url]) => ({name, url, nq: newsQuery(url)})).filter(e => e.nq && e.nq.site);
  const bySite = new Map(); list.forEach(e => { const d = e.nq.site.split("/")[0]; if (!bySite.has(d)) bySite.set(d, []); bySite.get(d).push(e); });
  let done = 0; const lines = [];
  await pool([...bySite.entries()], 4, async ([domain, es]) => {
    let sm = null;
    try{ sm = await findNewsSitemap("https://" + (domain.startsWith("www.") ? domain : "www." + domain)) || await findNewsSitemap("https://" + domain); }catch{}
    for (const e of es){
      const path = e.nq.site.slice(domain.length);
      if (!sm){ lines.push(`[none] ${e.name} — ${e.nq.site}`); continue; }
      const url = sm.url + (path && path !== "/" ? "#only=" + encodeURIComponent(path.endsWith("/") ? path : path + "/") : "");
      try{
        const p = parseFeed(sm.text, {id: "chk", url});
        const pics = p.items.filter(i => i.image).length, newest = Math.max(0, ...p.items.map(i => i.date || 0));
        lines.push(`[${p.items.length ? "sitemap" : "sitemap-empty"}] ${e.name} — ${p.items.length} articles, ${pics} with pictures${newest ? ", newest " + ago(newest) : ""} — ${url}`);
      }catch(err){ lines.push(`[sitemap-bad] ${e.name} — ${err.message} — ${url}`); }
    }
    done++; msg.textContent = `Checked ${done} of ${bySite.size} sites…`;
  });
  lines.sort();
  const found = lines.filter(l => l.startsWith("[sitemap]")).length;
  dirReport = `YourFeed news sitemap check · ${new Date().toLocaleString()}\n${found} of ${list.length} Google-routed sources have a usable news sitemap\n\n` + lines.join("\n");
  msg.textContent = `${found} of ${list.length} have a usable news sitemap`;
  lines.slice(0, 300).forEach(l => out.append(el("li", null, l)));
  out.hidden = false; share.hidden = false; btn.disabled = false;
};
$("#dirCheckShare").onclick = async () => {
  const S = IS_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  try{
    if (S && S.share){ await S.share({title: "YourFeed search list check", text: dirReport, dialogTitle: "Share the results"}); return; }
    if (navigator.share){ await navigator.share({title: "YourFeed search list check", text: dirReport}); return; }
  }catch(e){ if (/cancel|abort/i.test(String(e && (e.message || e.name)))) return; }
  try{ await navigator.clipboard.writeText(dirReport); toast("Results copied"); }catch{ toast("Couldn't share the results"); }
};
$("#reportBtn").onclick = () => { closeMenu(); openReport(); };
$("#rpBack").onclick = () => $("#reportPage").close();
