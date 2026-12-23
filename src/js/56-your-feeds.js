// The list of your feeds in the menu: rows, folders, removing.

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
