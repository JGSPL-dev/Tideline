// The EDIT FEED screen: logo, name, folder, address, private, pause, a podcast's start point, health and remove.

// Open a source's edit form without popping up the keyboard: it opens when you tap a box
function openEdit(id){
  editingId = id; renderFeedList();
  const form = document.querySelector(".editform");
  if (!form && ogEditScreen()){ menuBack(); toast("CAN'T FIND THAT FEED"); return; }
  if (form){ form.tabIndex = -1; form.focus({preventScroll: true}); form.scrollIntoView({block: "start", behavior: "smooth"}); }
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
