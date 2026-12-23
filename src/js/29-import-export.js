/* ---------- import / export (OPML) ---------- */
// Find a channel from its name: likely @handles first (checked against the channel's real name), then search
const loose = t => (t || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const looser = t => loose(t).replace(/(official|channel|tv|hq|youtube|yt)$/g, "").replace(/^the/, "");
async function ytIdForName(name){
  const base = name.replace(/[’']/g, "").replace(/&/g, "and");
  const words = base.toLowerCase().match(/[a-z0-9]+/g) || [];
  const handles = [...new Set([words.join(""), words.filter(w => w !== "the").join(""), words.join("_"), words.join("-"), words.join(".")])].filter(h => h.length >= 3);
  const same = t => t && (loose(t) === loose(name) || looser(t) === looser(name));
  for (const h of handles.slice(0, 1)){
    try{
      const ch = await findChannel("https://www.youtube.com/@" + h);
      if (ch && ch.id){
        let title = ch.title;
        if (!title){ try{ title = (await loadFeed("https://www.youtube.com/feeds/videos.xml?channel_id=" + ch.id, {id: "probe"})).title; }catch{} }
        if (same(title)) return ch.id;
      }
    }catch{}
  }
  try{
    const res = await searchYouTube(name);
    const hit = res.find(r => r.id && loose(r.title) === loose(name)) || res.find(r => r.id && looser(r.title) === looser(name));
    return hit ? hit.id : null;
  }catch{ return null; }
}
const xmlEsc = t => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function exportOpml(withPrivate){
  const line = f => `      <outline type="rss" text="${xmlEsc(f.title)}" title="${xmlEsc(f.title)}" xmlUrl="${xmlEsc(f.url)}"/>`;
  const groups = {};
  state.feeds.filter(f => withPrivate || !isPrivateFeed(f)).forEach(f => { const g = folderOf(f); (groups[g] = groups[g] || []).push(f); });
  const body = Object.keys(groups).sort((a, b) => a === UNSORTED ? 1 : b === UNSORTED ? -1 : a.localeCompare(b)).map(g => {
    const rows = groups[g].sort(byName).map(line);
    if (g === UNSORTED) return rows.map(r => r.slice(2)).join("\n");
    return `    <outline text="${xmlEsc(g)}" title="${xmlEsc(g)}">\n${rows.join("\n")}\n    </outline>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>YourFeed sources</title>\n    <dateCreated>${new Date().toUTCString()}</dateCreated>\n  </head>\n  <body>\n${body}\n  </body>\n</opml>\n`;
}
// In the app, "save" puts the file in the phone's Download folder (Android 11+ allows this without asking);
// if that isn't possible, or share is asked for, the share sheet opens instead
async function deliverFile(name, text, mime, title = "Save or send your sources", {save = false} = {}){
  const FS = IS_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  const S = IS_APP && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
  if (FS && save){
    const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
    const file = name.replace(/(\.\w+)$/, `-${stamp}$1`);
    try{
      await FS.writeFile({path: "Download/" + file, data: text, directory: "EXTERNAL_STORAGE", encoding: "utf8", recursive: true});
      return "downloads:" + file;
    }catch(e){ console.warn("Couldn't save to Download", e); if (!S) throw e; }
  }
  if (FS && S){
    const w = await FS.writeFile({path: name, data: text, directory: "CACHE", encoding: "utf8"});
    await S.share({title: name, files: [w.uri], dialogTitle: title});
    return "shared";
  }
  const url = URL.createObjectURL(new Blob([text], {type: mime}));
  const a = el("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "downloaded";
}
function parseSourcesFile(text){
  const out = [];
  if (/<opml[\s>]/i.test(text)){
    const d = new DOMParser().parseFromString(text, "text/xml");
    d.querySelectorAll("outline[xmlUrl], outline[xmlurl]").forEach(o => {
      const url = o.getAttribute("xmlUrl") || o.getAttribute("xmlurl");
      const parent = o.parentElement && o.parentElement.tagName.toLowerCase() === "outline" && !o.parentElement.getAttribute("xmlUrl") ? o.parentElement : null;
      out.push({url, title: o.getAttribute("title") || o.getAttribute("text") || "", folder: parent ? (parent.getAttribute("title") || parent.getAttribute("text") || "") : ""});
    });
  } else if (/^\s*Channel Id\s*,/i.test(text)){
    // Google Takeout: YouTube → subscriptions.csv (Channel Id, Channel Url, Channel Title)
    text.split(/\r?\n/).slice(1).forEach(l => {
      const m = l.match(/^\s*(UC[\w-]{22})\s*,[^,]*,(.*)$/);
      if (m) out.push({url: "https://www.youtube.com/feeds/videos.xml?channel_id=" + m[1], title: m[2].replace(/^"|"$/g, "").replace(/""/g, '"').trim(), folder: ""});
    });
  } else {
    // A plain list: one address, @handle or "youtube: Channel name" per line; "[Folder]" starts a folder
    let folder = "";
    text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#")).forEach(l => {
      const f = l.match(/^\[(.{1,40})\]$/);
      if (f){ folder = f[1].trim(); return; }
      const yt = l.match(/^(?:youtube|yt)\s*:\s*(.+)$/i);
      if (yt) out.push({ytName: yt[1].trim(), title: yt[1].trim(), folder});
      else out.push({url: l, title: "", folder, raw: true});
    });
  }
  return out;
}
async function importSources(text){
  const m = $("#ioMsg"); m.className = "msg";
  const list = parseSourcesFile(text);
  if (!list.length){ m.className = "msg err"; m.textContent = "No sources found in that file."; return; }
  let added = 0, have = 0, bad = 0;
  m.textContent = `Adding ${list.length} sources…`;
  const missing = [];
  // Look up YouTube channels by name, a few at a time
  const yt = list.filter(x => x.ytName);
  let looked = 0;
  if (yt.length){
    m.textContent = `Finding YouTube channels… 0 of ${yt.length}`;
    await pool(yt, 1, async x => { x.id = await ytIdForName(x.ytName).catch(() => null); looked++; m.textContent = `Finding YouTube channels… ${looked} of ${yt.length}`; });
  }
  for (const s of list){
    let url = safeUrl(s.url) || "";
    if (s.ytName){
      const id = s.id;
      if (!id){ missing.push(s.ytName); continue; }
      url = "https://www.youtube.com/feeds/videos.xml?channel_id=" + id;
    }
    if (s.raw){ try{ url = (await resolveInput(s.url)).url; }catch{ bad++; continue; } }
    if (!/^https?:\/\//.test(url)){ bad++; continue; }
    if (state.feeds.some(f => f.url === url)){ have++; continue; }
    const folder = s.folder ? makeFolder(s.folder) : "";
    state.feeds.push({id: uid(), url, title: s.title || new URL(url).hostname.replace(/^www\./, ""), color: nextColor(), folder: folder && folder !== UNSORTED ? folder : "", lastFetched: 0});
    added++;
    if (s.raw) m.textContent = `Adding sources… ${added} added`;
  }
  save(); renderFeedList(); renderChips(); renderStatus();
  m.textContent = [`Added ${added} source${added === 1 ? "" : "s"}.`, have ? `${have} you already follow.` : "", bad ? `${bad} couldn't be read.` : "",
    missing.length ? `${missing.length} channel${missing.length === 1 ? "" : "s"} couldn't be matched exactly: tap one to search for it.` : ""].filter(Boolean).join(" ") + (added ? " Loading their stories…" : "");
  const box = $("#ioMissing"); box.textContent = ""; box.hidden = !missing.length;
  missing.forEach(name => {
    const b = el("button", "chip", name); b.type = "button";
    b.onclick = () => { b.remove(); if (!box.children.length) box.hidden = true; showTab("feeds"); $("#addInput").value = name; search.filter = "videos"; renderFilterChips($("#searchFilters"), renderAllResults); startSearch(name); };
    box.append(b);
  });
  if (added){ await refreshAll(); m.textContent = m.textContent.replace(" Loading their stories…", " Done."); }
}
function syncPrivateRow(){ const r = $("#exportPrivateRow"); if (r) r.hidden = !state.feeds.some(isPrivateFeed); }
$("#exportBtn").onclick = async () => {
  const m = $("#ioMsg"); m.className = "msg";
  if (!state.feeds.length){ m.textContent = "You don't follow any sources yet."; return; }
  const priv = state.feeds.filter(isPrivateFeed).length, withPrivate = priv && $("#exportPrivate").checked;
  const n = state.feeds.length - (priv && !withPrivate ? priv : 0);
  try{
    const text = exportOpml(withPrivate);
    const how = await deliverFile("yourfeed-sources.opml", text, "text/x-opml", undefined, {save: true});
    m.textContent = (how.startsWith("downloads:") ? `${n} sources saved to Downloads as ${how.slice(10)}.`
      : how === "shared" ? `${n} sources ready to save or send.` : `${n} sources saved to your downloads.`) +
      (priv ? (withPrivate ? ` Includes ${priv} private feed${priv === 1 ? "" : "s"} with your access code: keep this file to yourself.` : ` ${priv} private feed${priv === 1 ? " was" : "s were"} left out.`) : "");
    if (how.startsWith("downloads:")){
      m.append(document.createTextNode(" On the website or another phone: Settings → Sources → Import sources, and pick that file. "));
      const sh = el("button", "linkbtn", "Share it instead"); sh.type = "button";
      sh.onclick = () => deliverFile("yourfeed-sources.opml", text, "text/x-opml").catch(() => {});
      m.append(sh);
    }
  }
  catch(e){ if (!/cancel/i.test(String(e && e.message))){ m.className = "msg err"; m.textContent = "Couldn't export: " + (e && e.message || "unknown error"); } }
};
$("#importBtn").onclick = () => $("#importFile").click();
$("#importFile").addEventListener("change", async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  if (!f) return;
  if (f.size > 2 * 1024 * 1024){ $("#ioMsg").textContent = "That file is too big for a sources list."; return; }
  importSources(await f.text());
});

