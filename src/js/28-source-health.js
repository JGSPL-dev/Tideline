/* ---------- source report: what every source is doing, to read or share ---------- */
function sourceState(f){
  const its = state.items.filter(i => i.feedId === f.id);
  const newest = Math.max(0, ...its.map(i => i.date || 0));
  let status = "ok";
  if (f.error) status = isTroubled(f) ? "failing" : "retrying";
  else if (!f.lastFetched) status = "not checked";
  else if (!its.length) status = "empty";
  else if (attentionList().some(a => a.f === f)) status = "quiet";
  return {f, its: its.length, newest, status};
}
const ORDER = ["failing", "retrying", "empty", "quiet", "not checked", "ok"];
// Group similar errors ("…error 404", "…error 429") so the causes stand out
const errorKind = e => String(e || "Unknown").replace(/\.$/, "").replace(/(https?:\/\/)\S+/g, "$1…");
function buildReport(){
  const rows = state.feeds.map(sourceState);
  const failing = rows.filter(r => r.status === "failing" || r.status === "retrying");
  const causes = {};
  failing.forEach(r => { const k = errorKind(r.f.error); (causes[k] = causes[k] || []).push(r); });
  const byPlatform = {};
  rows.forEach(r => { const p = platformOf(r.f); const b = byPlatform[p] = byPlatform[p] || {all: 0, bad: 0}; b.all++; if (r.status === "failing") b.bad++; });
  const routeLine = f => (f.routes || []).map(r => `${ROUTE_NAMES[r.k] || r.k}: ${r.ok ? (r.unchanged ? "no change" : `ok ${r.n}`) : r.skip ? "not needed" : r.slow ? "no answer" : r.err}`).join("; ");
  const lines = [
    `YourFeed source report · ${new Date().toLocaleString("en-GB")}`,
    ...(ytCooling() ? [`YouTube: paused until ${hhmm(ytUntil("yf.ytCoolUntil"))} after refusals`] : ytFeedsDown() ? ["YouTube: its feeds are down, using backup routes"] : []),
    ...(gnCooling() ? [`Google News: paused until ${hhmm(store.get("yf.gnCoolUntil", 0))}: it was refusing this connection`] : []),
    `Build: ${IS_APP ? "Android app " + (APP_BUILD.startsWith("__") ? "dev" : APP_BUILD) : "website"} · service: ${serviceBase() ? "on" : "off"}`,
    `Sources: ${rows.length} · working ${rows.filter(r => r.status === "ok").length} · failing ${failing.length} · retrying ${rows.filter(r => r.status === "retrying").length} · quiet/empty ${rows.filter(r => r.status === "quiet" || r.status === "empty").length} · not checked ${rows.filter(r => r.status === "not checked").length}`,
    "", "By platform: " + Object.entries(byPlatform).map(([p, b]) => `${p} ${b.all - b.bad}/${b.all} ok`).join(" · "),
    "", "Failing, by cause:",
    ...Object.entries(causes).sort((a, b) => b[1].length - a[1].length).map(([k, rs]) => `  ${rs.length} × ${k}: ${rs.map(r => r.f.title).join(", ")}`),
    "", "Every source:",
    ...rows.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || byName(a.f, b.f))
      .map(r => `- ${r.f.title} [${platformOf(r.f)}] ${r.status.toUpperCase()}${r.f.error ? ": " + r.f.error : ""}\n    ${r.its} stories${r.newest ? ", newest " + ago(r.newest) : ""}${r.f.lastFetched ? ", checked " + ago(r.f.lastFetched) : ""}${r.f.fails ? `, ${r.f.fails} failed checks in a row` : ""}\n    ${isPrivateFeed(r.f) ? redactUrl(r.f.url) + " (private, access code hidden)" : r.f.url}${routeLine(r.f) ? "\n    routes: " + routeLine(r.f) : ""}`)
  ];
  // The app's own recent problems (crashes, restarts, errors), newest first, with private links blanked:
  // what's needed to work out a crash report (28 Nov 2026)
  const errs = store.get("yf.errlog", []).slice(-12).reverse();
  if (errs.length) lines.push("", "Recent app problems:", ...errs.map(e => `  ${new Date(e.t).toLocaleString("en-GB")} · ${String(e.m).replace(/https?:\/\/[^\s"')]+/g, u => redactUrl(u))}`));
  return {rows, failing, causes, byPlatform, text: lines.join("\n")};
}
function openReport(focusId){
  const R = buildReport(), body = $("#rpBody"); body.textContent = "";
  $("#reportPage").classList.add("og-rp");
  return ogReport(R, focusId);
}
// Source health (Off-grid): not working first, each with CHECK NOW and EDIT; one share button
function shareReportText(R){
  const S = IS_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  return (async () => {
    try{
      if (S && S.share){ await S.share({title: "YourFeed source report", text: R.text, dialogTitle: "Share the report"}); return; }
      if (navigator.share){ await navigator.share({title: "YourFeed source report", text: R.text}); return; }
    }catch(e){ if (/cancel|abort/i.test(String(e && (e.message || e.name)))) return; }
    try{ await navigator.clipboard.writeText(R.text); toast("REPORT COPIED"); }catch{ toast("COULDN'T SHARE THE REPORT"); }
  })();
}
function ogReport(R, focusId){
  const body = $("#rpBody");
  const ok = R.rows.filter(r => (r.status === "ok" || r.status === "retrying") && !isRedditFeed(r.f)).length, bad = R.rows.filter(r => r.status === "failing" || isRedditFeed(r.f)).length;
  const back = el("button", "oge-back", "BACK"); back.type = "button"; back.onclick = () => $("#reportPage").close();
  body.append(back, el("h2", "ogr-title", "Source health"), el("p", "ogr-sum", `${ok} WORKING · ${bad} NOT`));
  const acts = el("div", "og-acts ogr-acts");
  const sh = el("button", "og-b", "SHARE REPORT"); sh.type = "button"; sh.onclick = () => shareReportText(R);
  acts.append(sh);
  if (R.failing.length){
    const all = el("button", "og-b", "CHECK ALL NOT WORKING"); all.type = "button";
    all.onclick = async () => { all.disabled = true; all.textContent = "CHECKING…"; await pool(R.failing.map(r => r.f), 3, f => refreshOne(f)); openReport(); };
    acts.append(all);
  }
  body.append(acts);
  const order = {failing: 0, retrying: 1, "not checked": 2, ok: 3};
  const list = el("ul", "ogr-list");
  const rank = r => isRedditFeed(r.f) ? 0 : (order[r.status] ?? 3);
  [...R.rows].sort((a, b) => rank(a) - rank(b)).forEach(r => {
    const li = el("li", "ogr-row" + (r.status === "failing" ? " bad" : "")); li.id = "rp-" + r.f.id;
    const top = el("div", "ogr-top");
    const logo = ogLogo(r.f, "square"); logo.tabIndex = -1; logo.onclick = null; logo.removeAttribute("aria-label"); logo.setAttribute("aria-hidden", "true");
    const txt = el("div", "ogr-txt");
    txt.append(el("span", "ogr-name", r.f.title || redactUrl(r.f.url)));
    const why = isRedditFeed(r.f) ? "Reddit no longer offers feeds" : r.status === "failing" ? plainTrouble(r.f) : r.status === "retrying" ? "Missed a check, trying again" : r.status === "not checked" ? "Not checked yet" : `${r.its} stories${r.f.lastFetched ? " · checked " + ago(r.f.lastFetched) : ""}`;
    txt.append(el("span", "ogr-why", why));
    top.append(logo, txt); li.append(top);
    if (isRedditFeed(r.f)){ li.classList.add("bad"); const b = el("div", "og-acts"); const rm = el("button", "og-rm", "REMOVE"); rm.type = "button"; rm.onclick = () => { removeFeed(r.f); openReport(); }; b.append(rm); li.append(b); }
    else if (r.status !== "ok"){
      const b = el("div", "og-acts");
      const chk = el("button", "og-b", "CHECK NOW"); chk.type = "button";
      chk.onclick = async () => { chk.disabled = true; chk.textContent = "CHECKING…"; await refreshOne(r.f); openReport(r.f.id); };
      const ed = el("button", "og-b", "EDIT"); ed.type = "button";
      ed.onclick = () => { $("#reportPage").close(); openMenu("edit"); openEdit(r.f.id); };
      b.append(chk, ed); li.append(b);
    }
    list.append(li);
  });
  body.append(list);
  if (!$("#reportPage").open) $("#reportPage").show();
  if (focusId){ const n = document.getElementById("rp-" + focusId); if (n) setTimeout(() => n.scrollIntoView({block: "start"}), 60); }
  else back.focus({preventScroll: true});
}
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

