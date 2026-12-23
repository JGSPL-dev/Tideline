/* ---------- source icons (instead of coloured dots) ----------
   The feed's own artwork or logo, a YouTube channel's or Bluesky account's picture, a subreddit's icon, or
   the website's favicon, all loaded straight from the publisher. Falls back to the coloured dot. */
function iconCandidates(f){
  if (f.logoMode === "letters") return [];
  if (f.logo) return [f.logo];
  if (f.hiIcon && isOwnAddress(f.hiIcon)){ delete f.hiIcon; delete f.hiIconAt; }   // picked up our own logo (see findSiteIcon)
  const out = [];
  const nq = newsQuery(f.url);
  // Websites: always the site's own tab icon (favicon) first; a feed's logo is often a wide banner
  if (platformOf(f) === "Websites" && !f.audio && !(isPrivateFeed(f) && !f.icon)){
    let base = "";
    try{ base = new URL(nq && nq.site ? "https://" + nq.site.split("/")[0] : (f.site || f.url)).origin; }catch{}
    if (f.hiIcon) out.push(f.hiIcon);
    if (base) out.push(base + "/apple-touch-icon.png", base + "/favicon.ico");
    // A publisher followed through Google News: its feed's own picture is Google News's logo, never use it
    if (f.icon && !f.iconFailed && !nq) out.push(f.icon);
    return out;
  }
  if (f.icon && !f.iconFailed) out.push(f.icon);
  if (nq && !nq.site) return out;                               // Google News topics: keep the dot (no calls to Google)
  if (isPrivateFeed(f) && !f.icon) return out;                  // nothing extra for private feeds
  if (!ytChannelOf(f.url) && !redditJsonUrl(f.url) && !/bsky\.app/.test(f.url)){
    let base = "";
    try{ base = new URL(nq && nq.site ? "https://" + nq.site.split("/")[0] : (f.site || f.url)).origin; }catch{}
    if (base) out.push(base + "/favicon.ico");
  }
  return out;
}
function srcIcon(f, size = 16){
  // Fallback: the source's first letter on its colour, the same size as a picture
  const d = el("span", "sicon letter"); d.style.width = d.style.height = size + "px"; d.style.fontSize = Math.round(size * 0.62) + "px";
  d.style.background = (f && f.color) || "var(--muted)";
  d.textContent = ((f && f.title || "?").replace(/^(r|bs|g)\//, "").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();
  d.setAttribute("aria-hidden", "true");
  if (!f) return d;
  const tries = iconCandidates(f);
  if (!tries.length) return d;
  const wrap = el("span", "sicon"); wrap.style.width = wrap.style.height = size + "px";
  const img = el("img"); img.alt = ""; img.loading = "lazy"; img.decoding = "async"; img.referrerPolicy = "no-referrer";
  let n = 0;
  img.onerror = () => { n++; if (n < tries.length) img.src = tries[n]; else wrap.replaceWith(d); };
  img.onload = () => { if (img.naturalWidth && img.naturalWidth < 8) img.onerror(); };
  img.src = tries[0]; wrap.append(img);
  return wrap;
}
// One-off lookups for pictures feeds don't carry (kept for 30 days)
async function fetchSourceIcon(f){
  if (isPrivateFeed(f)) return;
  f.iconAt = Date.now();
  try{
    const yt = ytChannelOf(f.url);
    if (yt && serviceBase()){
      const j = JSON.parse(await viaService("/youtube/channel", {url: "https://www.youtube.com/channel/" + yt}, 10000));
      if (j.avatar) f.icon = j.avatar;
    } else if (redditJsonUrl(f.url)){
      const sub = (f.url.match(/\/r\/(\w+)/) || [])[1];
      if (sub){ const j = await getJSON(`https://www.reddit.com/r/${sub}/about.json`, 8000); const d = j && j.data || {};
        const ic = (d.community_icon || d.icon_img || "").replace(/&amp;/g, "&").split("?")[0]; if (ic) f.icon = ic; }
    } else if (/bsky\.app\/profile\//.test(f.url)){
      const actor = (f.url.match(/profile\/([^/]+)/) || [])[1];
      if (actor){ const j = await getJSON("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=" + encodeURIComponent(actor), 8000); if (j && j.avatar) f.icon = j.avatar; }
    }
  }catch{}
  if (f.icon){ save(); refreshIcons(f.id); }
}
// Swap in a newly found icon wherever that source is shown
function refreshIcons(id){
  const f = feedById(id); if (!f) return;
  document.querySelectorAll(`[data-icon-for="${CSS.escape(id)}"]`).forEach(n => { const i = srcIcon(f, +n.dataset.size || 16); i.dataset.iconFor = id; i.dataset.size = n.dataset.size || 16; n.replaceWith(i); });
}
const iconFor = (f, size) => { const i = srcIcon(f, size); if (f){ i.dataset.iconFor = f.id; i.dataset.size = size; } return i; };
// Small padlock for private feeds
function lockEl(){
  const s = el("span", "lock"); s.title = "Private feed: only fetched from this device, its link is never shared";
  s.setAttribute("aria-label", "Private feed");
  s.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  return s;
}
function removeFeed(f){
  state.feeds = state.feeds.filter(x => x.id !== f.id);
  state.items = state.items.filter(i => i.feedId !== f.id);
  checkView(); saveView();
  if (state.activeId && !itemById(state.activeId)) closeViewer();
  save(); renderFeedList(); renderChips(); renderStatus(); renderList();
  setMsg(`Removed ${f.title || "feed"}.`);
}
function feedRow(f, pickRow){
  const li = el("li");
  if (f.id === editingId){ li.className = "editing"; li.append(editForm(f)); return li; }
  const acts = el("div", "acts");
  const ed = el("button", "btn icon"); ed.type = "button"; ed.innerHTML = ICON_EDIT;
  ed.setAttribute("aria-label", "Edit " + (f.title || "feed")); ed.title = "Edit";
  ed.onclick = () => openEdit(f.id);
  const rm = el("button", "btn icon"); rm.type = "button"; rm.innerHTML = ICON_BIN;
  rm.setAttribute("aria-label", "Remove " + (f.title || "feed")); rm.title = "Remove";
  let armed = false, timer;
  const disarm = () => { armed = false; rm.classList.remove("armed", "danger"); if (isRedditFeed(f)){ rm.classList.add("danger"); rm.textContent = "Remove"; } else rm.innerHTML = ICON_BIN; rm.setAttribute("aria-label", "Remove " + (f.title || "feed")); };
  rm.onclick = () => {
    if (!armed){
      armed = true; rm.classList.add("armed", "danger"); rm.textContent = "Remove";
      rm.setAttribute("aria-label", "Tap again to remove " + (f.title || "feed"));
      timer = setTimeout(disarm, 3000); return;
    }
    clearTimeout(timer);
    removeFeed(f);
  };
  if (isRedditFeed(f)){ rm.classList.add("danger"); rm.textContent = "Remove"; }
  ed.textContent = "EDIT"; ed.className = "og-edit";
  acts.append(ed); if (isRedditFeed(f)) acts.append(rm);
  li.append(pickRow("feed:" + f.id, f.color, f.title || "Untitled feed", feedSub(f)), acts);
  return li;
}
function folderField(cur){
  const fF = el("label", "field"); fF.append(el("span", "lbl", "Folder"));
  const sel = el("select", "fb-select"); sel.id = "ef-folder";
  // Our fixed list, then the person's own folders, then Uncategorised and New folder
  const fixed = INTERESTS.map(([n]) => n);
  const own = state.folders.filter(n => !fixed.includes(n)).sort((a, b) => a.localeCompare(b, undefined, {sensitivity: "base"}));
  const opt = n => { const o = el("option", null, n); o.value = n; o.selected = n === cur; return o; };
  const g1 = el("optgroup"); g1.label = "Categories"; fixed.forEach(n => g1.append(opt(n))); sel.append(g1);
  if (own.length){ const g2 = el("optgroup"); g2.label = "Your folders"; own.forEach(n => g2.append(opt(n))); sel.append(g2); }
  sel.append(opt(UNSORTED));
  const o = el("option", null, "+ New folder…"); o.value = "\u0000new"; sel.append(o);
  const nf = el("input"); nf.type = "text"; nf.placeholder = "New folder name"; nf.hidden = true; nf.setAttribute("aria-label", "New folder name"); nf.maxLength = 40;
  sel.onchange = () => { nf.hidden = sel.value !== "\u0000new"; if (!nf.hidden) nf.focus(); };
  fF.append(sel, nf);
  return {node: fF, value: () => sel.value === "\u0000new" ? (makeFolder(nf.value) || cur) : sel.value};
}
// The Off-grid EDIT FEED screen (from a feed's EDIT): one feed, drawn like the FEEDS panel, CANCEL / SAVE footer
const ogEditScreen = () => dlg.open && dlg.dataset.mode === "edit";
const startPoint = f => !f ? 0 : typeof f.startAt === "number" ? f.startAt : sourceType(f) === "Audio" ? store.get("yf.startAtOld", 0) : 0;
const START_POINTS = [[0, "Start"], [30, "0:30"], [60, "1:00"], [90, "1:30"], [120, "2:00"], [180, "3:00"]];
function editForm(f){
  const form = el("form", "editform"); form.autocomplete = "off";
  const nameF = el("label", "field"); nameF.append(el("span", "lbl", "Name"));
  const name = el("input"); name.id = "ef-name"; name.type = "text"; name.value = f.title || ""; name.placeholder = "Feed name";
  nameF.append(name);
  const folder = folderField(folderOf(f));
  const urlF = el("label", "field"); urlF.append(el("span", "lbl", "Feed address"));
  const url = el("input"); url.id = "ef-url"; url.type = "text"; url.inputMode = "url"; url.value = f.url;
  const every = everyMin(f);
  urlF.append(url, el("span", "hint", `${platformOf(f)} · checked every ${every >= 60 ? (every % 60 ? (every / 60).toFixed(1) : every / 60) + " h" : every + " min"}${f.everyMin ? " (set by the feed)" : ""}${f.lastFetched ? " · last " + ago(f.lastFetched) : ""}. Changing the link reloads this feed's stories.`));
  if (isTroubled(f)) urlF.append(el("span", "er", plainTrouble(f)));
  const diag = el("div", "field ef-health"); diag.append(el("span", "lbl", "Health"));
  const its = state.items.filter(i => i.feedId === f.id);
  const newest = Math.max(0, ...its.map(i => i.date || 0));
  diag.append(el("span", "hint", its.length ? `${its.length} stories saved · newest ${newest ? ago(newest) : "has no date"}` : "No stories saved yet"));
  const chk = el("button", "btn", f._checking ? "Checking…" : "Check now"); chk.type = "button"; chk.disabled = !!f._checking;
  chk.onclick = async () => { chk.disabled = true; chk.textContent = "Checking…"; await refreshOne(f); const b = document.querySelector(".editform .diag-check"); if (b) b.focus(); };
  chk.classList.add("diag-check");
  const det = el("button", "btn", "Details"); det.type = "button"; det.onclick = () => { closeMenu(); openReport(f.id); };
  const cr = el("div", "iorow"); cr.append(chk, det); diag.append(cr);
  const colF = el("div", "field ef-colour"); colF.append(el("span", "lbl", "Colour"));
  const sw = el("div", "swatches"); sw.setAttribute("role", "radiogroup"); sw.setAttribute("aria-label", "Colour");
  let color = f.color;
  COLORS.forEach(c => {
    const b = el("button", "sw"); b.type = "button"; b.style.background = c;
    b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(c === color)); b.setAttribute("aria-label", "Colour " + c);
    b.onclick = () => { color = c; sw.querySelectorAll(".sw").forEach(x => x.setAttribute("aria-checked", String(x === b))); };
    sw.append(b);
  });
  colF.append(sw);
  const msg = el("p", "msg");
  const row = el("div", "row ef-foot");
  const saveB = el("button", "btn primary ef-save", "Save"); saveB.type = "submit";
  const cancel = el("button", "btn ef-cancel", "Cancel"); cancel.type = "button";
  cancel.onclick = () => { editingId = null; if (ogEditScreen()) menuBack(); else renderFeedList(); };
  row.append(saveB, cancel);
  const privF = el("label", "check ef-private"); const privC = el("input"); privC.type = "checkbox"; privC.checked = isPrivateFeed(f);
  const autoPriv = isPrivateUrl(f.url); privC.disabled = autoPriv;
  const privT = el("span"); privT.append(el("b", null, "Private feed"), el("br"), el("span", "hint", autoPriv
    ? "This link has a personal key in it, so it's always private: only this device fetches it, and it's left out of reports, sharing and exports."
    : "For paid or members-only feeds with a personal link. Only this device fetches it, and it's left out of reports, sharing and exports."));
  privF.append(privC, privT);
  // Website only: a private feed can be read through our service if the person allows it
  let webC = null, webF = null;
  if (!IS_APP){
    webF = el("label", "check ef-private"); webC = el("input"); webC.type = "checkbox"; webC.checked = !!f.webOk;
    const webT = el("span"); webT.append(el("b", null, "Read on this website"), el("br"), el("span", "hint", "Private feeds work in the YourFeed app. To read this one here, its link passes through YourFeed's service each time it's checked: used only to fetch the feed, never stored, cached or logged."));
    webF.append(webC, webT);
    const showWeb = () => { webF.hidden = !(privC.checked || autoPriv); }; privC.addEventListener("change", showWeb); showWeb();
  }
  form.append(nameF, folder.node, urlF, privF, ...(webF ? [webF] : []), diag, colF, msg, row);
  {
    // LOGO row (applies at once) and PAUSE
    const lg = el("div", "og-logorow");
    const tile = () => { const t = ogLogo(f, "square"); t.tabIndex = -1; t.onclick = null; t.setAttribute("aria-hidden", "true"); return t; };
    let cur = tile();
    const ch = el("button", "og-b", "CHANGE"); ch.type = "button";
    const opts = el("div", "og-logoopts"); opts.hidden = true;
    const setLogo = (patch, word) => { Object.assign(f, patch); save(); const n = tile(); cur.replaceWith(n); cur = n; opts.hidden = true; renderList(); toast(word); };
    const file = el("input"); file.type = "file"; file.accept = "image/png,image/jpeg,image/webp"; file.hidden = true;
    file.onchange = async () => {
      const fl = file.files && file.files[0]; file.value = "";
      if (!fl) return;
      if (!/^image\/(png|jpeg|webp)$/.test(fl.type) || fl.size > 5e6){ toast("CAN'T USE THAT PICTURE"); return; }
      try{ setLogo({logo: await squareLogo(fl), logoMode: ""}, "LOGO CHANGED"); }catch{ toast("CAN'T USE THAT PICTURE"); }
    };
    const o = (label, fn) => { const b = el("button", "og-b", label); b.type = "button"; b.onclick = fn; opts.append(b); };
    o("CHOOSE A PICTURE", () => file.click());
    o("PASTE AN IMAGE LINK", () => {
      const w = el("div", "og-logolink");
      const inp = el("input"); inp.type = "url"; inp.placeholder = "https://…"; inp.setAttribute("aria-label", "Image link");
      const go = el("button", "og-b", "USE"); go.type = "button";
      go.onclick = async () => {
        const u = inp.value.trim(); if (!/^https:\/\//i.test(u)){ toast("CAN'T USE THAT PICTURE"); return; }
        go.disabled = true;
        try{ const r = await fetch(u, {credentials: "omit", referrerPolicy: "no-referrer"}); const b = await r.blob(); if (!r.ok || !/^image\/(png|jpeg|webp)$/.test(b.type) || b.size > 5e6) throw 0; setLogo({logo: await squareLogo(b), logoMode: ""}, "LOGO CHANGED"); w.remove(); }
        catch{ toast("CAN'T USE THAT PICTURE"); go.disabled = false; }
      };
      w.append(inp, go); opts.after(w); inp.focus();
    });
    o("USE THE SITE'S OWN", () => setLogo({logo: "", logoMode: ""}, "USING THE SITE'S OWN"));
    o("USE LETTERS", () => setLogo({logo: "", logoMode: "letters"}, "USING LETTERS"));
    ch.onclick = () => { opts.hidden = !opts.hidden; };
    lg.append(el("span", "lbl", "Logo"), cur, ch, file);
    const pz = el("label", "check ef-pause"); const pc = el("input"); pc.type = "checkbox"; pc.checked = !!f.paused;
    pc.onchange = () => { f.paused = pc.checked; save(); toast(pc.checked ? "PAUSED" : "UNPAUSED"); };
    pz.append(pc, el("span", null, ""));
    pz.lastChild.append(el("b", null, "Pause"), el("br"), el("span", "hint", "A paused source keeps its stories and isn't checked."));
    form.prepend(lg, opts);
    privF.after(pz);
    // Podcasts: where new episodes of this show start (skips its intro or opening adverts); applies at once
    if (sourceType(f) === "Audio"){
      const sa = el("div", "field ef-startat"); sa.append(el("span", "lbl", "Start new episodes at"));
      const chips = el("div", "ogf-chips"); chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "Start new episodes at");
      START_POINTS.forEach(([v, t]) => {
        const b = el("button", "ogf-chip", t); b.type = "button"; b.setAttribute("aria-pressed", String(startPoint(f) === v));
        b.onclick = () => { f.startAt = v; save(); chips.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); toast(v ? "NEW EPISODES START AT " + t : "NEW EPISODES START AT THE BEGINNING"); };
        chips.append(b);
      });
      sa.append(chips, el("span", "hint", "Skips this show's intro or opening adverts. Episodes you've started carry on where you left off; never more than a third into a short episode."));
      pz.after(sa);
    }
    const rmw = el("div", "og-rmrow");
    const rmb = el("button", "og-rm", "REMOVE"); rmb.type = "button";
    rmb.onclick = () => {
      rmw.textContent = "";
      const q = el("span", "og-rmq", "REMOVE AND ITS STORIES?");
      const yes = el("button", "og-rm", "YES"); yes.type = "button"; yes.onclick = () => { const back = ogEditScreen(); editingId = null; removeFeed(f); toast("REMOVED"); if (back) menuBack(); };
      const no = el("button", "og-b", "NO"); no.type = "button"; no.onclick = () => { rmw.replaceChildren(rmb); rmb.focus(); };
      rmw.append(q, yes, no); no.focus();
    };
    rmw.append(rmb); form.append(rmw);
  }
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const newUrl = url.value.trim();
    if (!newUrl){ msg.textContent = "Add a link for this feed."; msg.className = "msg err"; return; }
    saveB.disabled = true;
    try{
      if (newUrl !== f.url){
        msg.className = "msg"; msg.textContent = "Checking the new link…";
        const res = await resolveInput(newUrl);
        if (state.feeds.some(x => x !== f && x.url === res.url)) throw new Error("You already follow that feed");
        const p = res.text ? parseFeed(res.text, f) : await loadFeed(res.url, f);
        f.url = res.url; f.error = null;
        state.items = mergeHistory(state.items.filter(i => i.feedId !== f.id), p.items);
        if (!name.value.trim()) name.value = p.title || "";
      }
      f.title = name.value.trim() || f.title || new URL(f.url).hostname.replace(/^www\./, "");
      f.color = color;
      if (!isPrivateUrl(f.url)){ if (privC.checked) f.private = true; else delete f.private; }
      if (webC){ const was = !!f.webOk; if (webC.checked && isPrivateFeed(f)) f.webOk = true; else delete f.webOk; if (!was && f.webOk) f.error = null; }
      const fv = folder.value(); f.folder = fv && fv !== UNSORTED ? (makeFolder(fv) || "") : ""; f.folderSet = true;
      editingId = null;
      save(); renderFeedList(); renderChips(); renderStatus(); renderList();
      if (viewerEl && state.activeId){ const it = itemById(state.activeId); if (it) viewerEl.querySelector(".vbar .meta")?.replaceWith(metaRow(it)); }
      setMsg(`Saved ${f.title}.`);
      if (ogEditScreen()){ menuBack(); toast("SAVED"); }
    }catch(err){
      msg.className = "msg err"; msg.textContent = err.message.replace(/\.$/, "") + ".";
      saveB.disabled = false;
    }
  });
  return form;
}
// After adding a source: say where it went, with a Change button (no question to answer)
function showFolderNote(feed){
  const box = $("#addFolder"); box.hidden = false; box.textContent = "";
  const row = el("div", "fnote");
  row.append(el("span", null, feed.folder ? `Added to ${feed.folder}` : "Added to Uncategorised"));
  const ch = el("button", "linkbtn", feed.folder ? "Change" : "Choose a folder"); ch.type = "button";
  ch.onclick = () => showFolderPrompt(feed);
  // Added the wrong thing: take it straight off again (1 Dec 2026)
  const rm = el("button", "linkbtn fnote-rm", "Remove"); rm.type = "button";
  rm.onclick = () => { const f = feedById(feed.id); if (f) removeFeed(f); box.hidden = true; toast("REMOVED"); if (search.q) renderTopResults(); };
  row.append(ch, rm); box.append(row);
}
// Picking a folder by hand
function showFolderPrompt(feed){
  const box = $("#addFolder"); box.hidden = false; box.textContent = "";
  box.append(el("span", "fb-lbl", `Put ${feed.title} in`));
  const chips = el("div", "fb-chips");
  const done = name => { setFolder(feed, makeFolder(name) || name); box.hidden = true; renderFeedList(); setMsg(`${feed.title} is in ${name}.`); };
  const guess = null;
  if (guess){ const g = el("button", "btn primary", `Put in ${guess}`); g.type = "button"; g.onclick = () => done(guess); chips.append(g); }
  [...new Set([...state.folders, ...INTERESTS.map(([n]) => n)])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity: "base"})).filter(n => n !== feed.folder).forEach(n => {
    const b = el("button", "chip", n); b.type = "button"; b.onclick = () => done(n); chips.append(b);
  });
  const skip = el("button", "chip", feed.folder ? "Uncategorised" : "Leave uncategorised"); skip.type = "button"; skip.onclick = () => { if (feed.folder) setFolder(feed, ""); else feed.folderSet = true; box.hidden = true; renderFeedList(); };
  chips.append(skip);
  box.append(chips, newFolderControl(done));
}
function setMsg(t, err){ const m = $("#addMsg"); m.textContent = t; m.classList.toggle("err", !!err); }
function showTab(which){
  const feeds = which !== "settings";
  store.set("yf.menuTab", feeds ? "feeds" : "settings"); ogSetPage(null);
  $("#panelFeeds").hidden = !feeds; $("#panelSettings").hidden = feeds;
  [["#tab-feeds", feeds], ["#tab-settings", !feeds]].forEach(([id, on]) => { $(id).setAttribute("aria-selected", String(on)); $(id).setAttribute("aria-pressed", String(on)); });
  if (feeds){ renderFeedList(); }
  else { renderDesign(); $("#keepBrowser").checked = state.keepInBrowser; $("#videoInApp").checked = state.videoInApp; $("#hideShorts").checked = state.hideShorts; $("#showTrending").checked = store.get("yf.trending", true); $("#podQueue").checked = state.podQueue; $("#proxyInput").value = state.service || SERVICE_DEFAULT; }
}
const MENU_TITLES = {add: "Add a feed", edit: "Edit feed", settings: "Settings"};
function openMenu(tab){
  // Three screens: add a feed, edit feeds (from the FEEDS panel), settings (the gear)
  const mode = tab === "settings" ? "settings" : tab === "edit" ? "edit" : "add";
  dlg.dataset.mode = mode; $("#ogMenuTitle").textContent = MENU_TITLES[mode];
  dlg.setAttribute("aria-label", MENU_TITLES[mode]);
  $("#ogMenuBack").textContent = mode === "settings" ? "Back to the feed" : "Back to feeds";
  setMsg(""); showTab(mode === "settings" ? "settings" : "feeds");
  // Start clean: no leftover search, no source open for editing
  if ($("#addInput").value || search.q){ $("#addInput").value = ""; $("#addBtn").textContent = "Add"; search.q = ""; search.seq++; renderTopResults(); }
  if (editingId){ editingId = null; renderFeedList(); }
  dlg.classList.remove("closing");
  closeOgFilter(); if (!dlg.open) dlg.show();
  // Don't open the keyboard by itself: focus the menu, not the search box
  if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)){ document.activeElement.blur(); dlg.tabIndex = -1; dlg.focus({preventScroll: true}); }
  $("#manage").setAttribute("aria-expanded", String(mode === "settings"));
}
// Add and edit screens come from the FEEDS panel, so going back returns there
function menuBack(){ const toPanel = dlg.dataset.mode !== "settings"; closeMenu(); if (toPanel) openOgFilter(); }
function closeMenu(){
  if (!dlg.open || dlg.classList.contains("closing")) return;
  const done = () => { if (!dlg.classList.contains("closing")) return; dlg.classList.remove("closing"); dlg.close(); };
  if (matchMedia("(prefers-reduced-motion:reduce)").matches){ dlg.close(); return; }
  dlg.classList.add("closing"); setTimeout(done, 180);
}
const menuShowing = () => dlg.open && !dlg.classList.contains("closing");
dlg.addEventListener("close", () => {
  $("#manage").setAttribute("aria-expanded", "false");
  // The "Added to X · Change" note is for the moment you add something: gone once the menu closes
  const fn = $("#addFolder"); fn.hidden = true; fn.textContent = "";
});
dlg.addEventListener("cancel", e => { e.preventDefault(); closeMenu(); });
$("#manage").onclick = () => { if (menuShowing() && dlg.dataset.mode === "settings") closeMenu(); else openMenu("settings"); };
$("#ogMenuBack").onclick = menuBack;
$("#ogSetBack").onclick = () => ogSetPage(null);
// Off-grid settings: six rows, each opens as a page inside the panel
function ogSetPage(d){
  const ps = $("#panelSettings");
  document.querySelectorAll(".setfold").forEach(x => { if (x !== d) x.open = false; });
  ps.classList.toggle("og-sub", !!d);
  if (d){ d.open = true; ps.scrollTop = 0; dlg.querySelector(".dlg").scrollTop = 0; $("#ogSetBack").focus({preventScroll: true}); }
}
document.querySelectorAll(".setfold > summary").forEach(sm => sm.addEventListener("click", e => {
  e.preventDefault(); const d = sm.parentElement; ogSetPage(d.open ? null : d);
}));
$("#dlgClose").onclick = closeMenu;
$("#tab-feeds").onclick = () => showTab("feeds");
$("#tab-settings").onclick = () => showTab("settings");
dlg.addEventListener("click", e => { if (e.target === dlg) closeMenu(); });
// When a box is tapped, keep it in view above the keyboard
dlg.addEventListener("focusin", e => {
  if (!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || /checkbox|radio/.test(e.target.type)) return;
  const t = e.target, form = t.closest(".editform");
  const fit = () => {
    if (document.activeElement !== t) return;
    // Editing a source: line the keyboard up just above "Health", so all three boxes stay in view
    const health = form && form.querySelector(".ef-health");
    if (health){
      const vh = window.visualViewport ? window.visualViewport.height : innerHeight;
      let sc = form.parentElement; while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      const d = health.getBoundingClientRect().top - (vh - 8);
      const formTop = form.getBoundingClientRect().top;
      // never push the top of the form off the screen
      const move = Math.min(d, formTop - 8);
      if (sc && sc !== document.body) sc.scrollBy({top: move, behavior: "smooth"}); else window.scrollBy({top: move, behavior: "smooth"});
      return;
    }
    t.scrollIntoView({block: "center", behavior: "smooth"});
  };
  setTimeout(fit, 350);
  // the keyboard may still be opening: fit again once the screen has resized
  if (window.visualViewport) window.visualViewport.addEventListener("resize", () => setTimeout(fit, 60), {once: true});
});
$("#showTrending").addEventListener("change", e => { store.set("yf.trending", e.target.checked); renderList(); });
$("#hideShorts").addEventListener("change", e => { state.hideShorts = e.target.checked; store.set("yf.hideShorts", state.hideShorts); state.shown = PAGE; renderChips(); renderList(); });
$("#videoInApp").addEventListener("change", e => { state.videoInApp = e.target.checked; store.set("yf.videoInApp", state.videoInApp); });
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
// Add a feed from an address, @handle, channel ID or r/subreddit. Returns the new feed.
// Tidy names feeds give themselves: "newest submissions : gunners" → "r/gunners", "@x.bsky.social - Name" → "bs/Name"
// A Google News feed's search words, and the site it's limited to (site:apnews.com), if any
function newsQuery(url){
  try{ const u = new URL(url); if (!/news\.google\.com$/.test(u.hostname)) return null;
    const q = (u.searchParams.get("q") || "").replace(/\s*when:\w+/g, "").trim();
    const site = (q.match(/^site:(\S+)$/) || [])[1] || "";
    return {q, site};
  }catch{ return null; }
}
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

