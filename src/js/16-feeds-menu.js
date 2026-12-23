/* ---------- feeds dialog ---------- */
const dlg = $("#dlg");
let editingId = null;
const ICON_EDIT = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
const ICON_BIN = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>';
const ICON_CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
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
function feedSub(f){
  const sub = el("span", "sub");
  if (isPrivateFeed(f)) sub.append(lockEl(), document.createTextNode(" "));
  if (isPrivateFeed(f) && !IS_APP && !f.webOk){ sub.append(el("span", "url", "Private: updates in the YourFeed app")); return sub; }
  if (isRedditFeed(f)){ sub.append(el("span", "er", "Reddit no longer offers feeds")); return sub; }
  if (f.paused){ sub.append(el("span", null, "Paused · not being checked")); return sub; }
  if (isTroubled(f)){ sub.append(el("span", "er", "NOT WORKING · TAP EDIT FOR WHY")); return sub; }
  const bits = [state.organise === "type" ? folderOf(f) : platformOf(f)];
  if (f.lastFetched) bits.push("checked " + ago(f.lastFetched));
  sub.append(el("span", "url", bits.join(" · ")));
  return sub;
}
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
function renderFeedList(){
  syncPrivateRow();
  const box = $("#flist"); box.textContent = "";
  if (!state.feeds.length){
    box.append(el("p", "hint", "No feeds yet. Search or paste a link above."));
    // Once only: what you can and can't follow. After that it lives in Settings → FAQs
    if (!store.get("yf.supportSeen", false)){
      const sb = el("section", "support-box"); sb.setAttribute("aria-label", "What you can follow");
      sb.append(supportInfo());
      const row = el("div", "support-foot");
      row.append(el("span", "hint", "Find this again in Settings → FAQs."));
      const ok = el("button", "btn primary", "Got it"); ok.type = "button";
      ok.onclick = () => { store.set("yf.supportSeen", true); sb.remove(); };
      row.append(ok); sb.append(row); box.append(sb);
    }
    return;
  }
  if (!store.get("yf.supportSeen", false)) store.set("yf.supportSeen", true);
  const pickRow = (src, dotColor, name, sub) => {
    const pick = el("button", "pick"); pick.type = "button";
    pick.setAttribute("aria-current", String(view.source === src));
    let d;
    if (src.startsWith("feed:")) d = iconFor(feedById(src.slice(5)), 20);
    else { d = el("span", "dot"); d.style.background = dotColor || "transparent"; if (!dotColor) d.classList.add("all-dot"); }
    const info = el("span", "info");
    info.append(el("span", "nm", name));
    if (sub) info.append(sub);
    pick.append(d, info);
    if (src.startsWith("feed:") && newToday(src.slice(5))){ const nd = el("span", "newdot"); nd.title = "New today"; nd.setAttribute("aria-label", "New posts today"); pick.append(nd); }
    pick.onclick = () => { selectFeed(src); closeMenu(); };
    return pick;
  };
  renderAttention();
  // Organise by
  const org = el("div", "org-row"); const ol = el("span", "fb-lbl", "Organise by"); ol.id = "org-lbl"; org.append(ol);
  const seg = el("div", "seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-labelledby", "org-lbl");
  [["category", "Category"], ["type", "Type"]].forEach(([v, t]) => {
    const b = el("button", null, t); b.type = "button"; b.id = "org-" + v; b.setAttribute("aria-pressed", String(state.organise === v));
    b.onclick = () => { state.organise = v; store.set("tl.organise", v); renderFeedList(); $("#org-" + v).focus(); };
    seg.append(b);
  });
  org.append(seg); box.append(org);
  // Groups, channels A–Z inside each
  const mode = state.organise;
  groupList().forEach(([name, feeds], gi) => {
    const key = (mode === "type" ? "type:" : "cat:") + name;
    // The group holding the feed being edited is always drawn open (else EDIT FEED came up empty when its
    // category was folded in the list)
    const open = !state.collapsed.has(key) || (editingId != null && feeds.some(f => f.id === editingId));
    const sec = el("section", "group"); sec.setAttribute("aria-label", name);
    const h = el("button", "ghead"); h.type = "button"; h.id = "gh-" + gi; h.setAttribute("aria-expanded", String(open));
    h.innerHTML = ICON_CHEV;
    const meta = el("span", "gmeta");
    if (feeds.some(isTroubled)) meta.append(el("span", "hdot warn"));
    meta.append(document.createTextNode(String(feeds.length)));
    if (feeds.some(f => newToday(f.id))){ const nd = el("span", "newdot"); nd.setAttribute("aria-label", "New posts today"); meta.append(nd); }
    h.append(el("span", "gname", name), meta);
    h.onclick = () => { state.collapsed[open ? "add" : "delete"](key); store.set("tl.collapsed", [...state.collapsed]); renderFeedList(); $("#gh-" + gi).focus(); };
    sec.append(h);
    if (open){
      const ul = el("ul", "flist");
      if (!feeds.length){
        const e = el("li", "gempty"); e.append(el("span", null, "Empty. Edit a source to move it here."));
        const rm = el("button", "btn", "Remove folder"); rm.type = "button";
        rm.onclick = () => { state.folders = state.folders.filter(x => x !== name); saveFolders(); checkView(); renderFeedList(); renderChips(); };
        e.append(rm); ul.append(e);
      }
      feeds.forEach(f => ul.append(feedRow(f, pickRow)));
      sec.append(ul);
    }
    box.append(sec);
  });
  if (mode === "category") box.append(newFolderControl(name => { renderFeedList(); }));
}
// "+ New folder" button that turns into a name box
function newFolderControl(onMade, label = "+ New folder"){
  const wrap = el("div");
  const b = el("button", "newfolder", label); b.type = "button";
  b.onclick = () => {
    const form = el("form", "addrow"); form.autocomplete = "off";
    const inp = el("input"); inp.type = "text"; inp.placeholder = "Folder name, e.g. Football"; inp.setAttribute("aria-label", "New folder name"); inp.maxLength = 40;
    const ok = el("button", "btn primary", "Add"); ok.type = "submit";
    form.append(inp, ok);
    form.onsubmit = e => {
      e.preventDefault();
      const name = makeFolder(inp.value);
      if (name) onMade(name);
    };
    wrap.replaceChildren(form); inp.focus();
  };
  wrap.append(b);
  return wrap;
}
function makeFolder(raw){
  const name = (raw || "").trim().replace(/\s+/g, " ");
  if (!name) return null;
  if (name.toLowerCase() === UNSORTED.toLowerCase()) return UNSORTED;
  const have = state.folders.find(x => x.toLowerCase() === name.toLowerCase());
  if (have) return have;
  state.folders.push(name); saveFolders();
  return name;
}
function setFolder(f, name){
  f.folder = name && name !== UNSORTED ? name : ""; f.folderSet = true;
  save(); renderChips(); renderList();
}
// Open a source's edit form without popping up the keyboard: it opens when you tap a box
function openEdit(id){
  editingId = id; renderFeedList();
  const form = document.querySelector(".editform");
  if (!form && ogEditScreen()){ menuBack(); toast("CAN'T FIND THAT FEED"); return; }
  if (form){ form.tabIndex = -1; form.focus({preventScroll: true}); form.scrollIntoView({block: "start", behavior: "smooth"}); }
}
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
