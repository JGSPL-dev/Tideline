// Source health: what every source is doing, needs attention and quiet sources, and the shareable report.

// How often a source posts, from its recent dates (newest first): "usual" is the typical gap in days (the slower
// three-quarter mark, so bonus posts don't make a weekly show look daily), "longest" its longest recent break
function rhythm(dates){
  const gaps = dates.slice(0, 21).map((d, i, a) => i ? (a[i - 1] - d) / 86400000 : null).filter(g => g != null && g >= 0).sort((a, b) => a - b);
  if (!gaps.length) return {usual: 0, longest: 0};
  return {usual: gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.75))], longest: gaps[gaps.length - 1]};
}
function rhythmWords(d){
  if (d < 1.5) return "daily";
  if (d < 5) return `every ${Math.round(d)} days`;
  if (d < 10) return "weekly";
  if (d < 20) return "every two weeks";
  if (d < 45) return "monthly";
  return `every ${Math.round(d / 30)} months`;
}
// Sources that need a look: failing ones, and ones that have gone quiet
function attentionList(){
  const out = [];
  state.feeds.forEach(f => {
    if (f.dismissed) return;
    if (f.error){ if (isTroubled(f)) out.push({f, why: plainTrouble(f), act: "Check", bad: true}); return; }
    if (!f.lastFetched) return;
    const its = state.items.filter(i => i.feedId === f.id);
    if (!its.length){ out.push({f, why: "No stories found yet", act: "Check"}); return; }
    // A YouTube channel that loads fine just hasn't posted lately: that's working, not a problem
    if (ytChannelOf(f.url)) return;
    const dates = its.map(i => i.date || 0).filter(Boolean).sort((a, b) => b - a);
    const newest = dates[0] || 0;
    if (!newest) return;
    const {usual, longest} = rhythm(dates);
    // Judge "quiet" against the source's own rhythm: a weekly channel isn't quiet after 5 days.
    // Podcasts: bonus episodes make the middle gap look short, so go by the slower end of their rhythm, allow
    // for the season breaks they've taken before, and never call one quiet inside a month.
    const quietDays = f.audio ? Math.max(30, usual * 4, longest * 1.5) : Math.max(3, usual * 3);
    const days = Math.floor((Date.now() - newest) / 86400000);
    if (days > quietDays) out.push({f, why: `Nothing new for ${days} days` + (usual >= 0.5 ? ` (usually ${rhythmWords(usual)})` : ""), act: "Check"});
  });
  return out;
}
function checkNow(f){ refreshOne(f); }
const ATTN_ICONS = {
  check: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  remove: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  dismiss: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
// Needs attention: an expandable bar in Settings, under Source health
function renderAttention(){
  const box = $("#attnBox"); if (!box) return;
  const attn = attentionList().filter(a => !(redditGone() && isRedditFeed(a.f))); box.textContent = "";
  const rs = state.feeds.filter(isRedditFeed);
  if (redditGone() && rs.length){
    const r = el("div", "reddit-note");
    r.append(el("b", null, "Reddit no longer offers feeds"), el("p", "hint", `Reddit ended its feeds on 13 November 2026. Your ${rs.length} Reddit source${rs.length === 1 ? " can" : "s can"}'t be updated. Stories you saved stay in Saved.`));
    const row = el("div", "iorow");
    const rm = el("button", "btn", rs.length === 1 ? "Remove" : `Remove all ${rs.length}`); rm.type = "button";
    let armed = false;
    rm.onclick = () => { if (!armed){ armed = true; rm.textContent = "Tap again to remove"; return; }
      rs.forEach(removeFeed); setMsg(`Removed ${rs.length} Reddit source${rs.length === 1 ? "" : "s"}.`); renderAttention(); };
    row.append(rm); r.append(row); box.append(r); box.hidden = false;
  }
  if (!attn.length){ box.hidden = !box.childElementCount; return; }
  if (!attn.length){ box.hidden = true; return; }
  box.hidden = false;
  const sec = el("details", "attn"); sec.setAttribute("aria-label", "Sources that need attention");
  if (state.attnOpen) sec.open = true;
  sec.addEventListener("toggle", () => { state.attnOpen = sec.open; });
  const h = el("summary", "attn-h"); h.append(el("span", "hdot warn"), document.createTextNode(`${attn.length} source${attn.length === 1 ? " needs" : "s need"} attention`));
  sec.append(h);
  attn.forEach(({f, why}) => {
    const row = el("div", "attn-row");
    const who = el("button", "who"); who.type = "button"; who.setAttribute("aria-label", `Edit ${f.title}: ${why}`);
    who.append(el("b", null, f.title || redactUrl(f.url)), el("span", "why", why));
    who.onclick = () => { showTab("feeds"); openEdit(f.id); };
    const ib = (svg, label) => { const x = el("button", "ibtn"); x.type = "button"; x.innerHTML = svg; x.setAttribute("aria-label", `${label} ${f.title}`); x.title = label; return x; };
    const b = ib(ATTN_ICONS.check, "Check now"); b.disabled = !!f._checking; if (f._checking) b.classList.add("spin");
    b.onclick = () => checkNow(f);
    const rm = ib(ATTN_ICONS.remove, "Remove");
    let armed = false;
    rm.onclick = () => {
      if (!armed){ armed = true; rm.classList.add("danger"); rm.title = "Tap again to remove"; toast(`Tap the bin again to remove ${f.title}`); setTimeout(() => { armed = false; rm.classList.remove("danger"); rm.title = "Remove"; }, 4000); return; }
      removeFeed(f);
    };
    const dm = ib(ATTN_ICONS.dismiss, "Dismiss");
    dm.onclick = () => { f.dismissed = true; save(); renderFeedList(); renderStatus(); renderChips(); toast(`Hidden until ${f.title} works again`); };
    const btns = el("div", "attn-btns"); btns.append(b, rm, dm);
    row.append(who, btns); sec.append(row);
  });
  box.append(sec);
}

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
