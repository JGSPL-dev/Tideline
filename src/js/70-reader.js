// Reading a story inside YourFeed (reached from Trending): fetching the article, cleaning it with our own allowlist
// (basicSanitize), the reader page.

const artDB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    try{ const r = indexedDB.open("tickrss", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("articles");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }catch(e){ rej(e); }
  }));
  const run = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction("articles", mode), st = t.objectStore("articles"); const req = fn(st);
    t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); }); };
  return {
    put: rows => run("readwrite", st => { rows.forEach(r => st.put(r.value, r.key)); }).catch(() => {}),
    get: key => run("readonly", st => st.get(key)).catch(() => null),
    keepOnly: keys => run("readwrite", st => { const q = st.getAllKeys(); q.onsuccess = () => q.result.forEach(k => { if (!keys.has(k)) st.delete(k); }); }).catch(() => {})
  };
})();
// Move full articles out of the story list into the article store, and mark the stories
function stashArticles(items){
  const rows = [];
  const out = items.map(i => {
    if (!i._full) return i;
    rows.push({key: i.id, value: {html: i._full, base: i.link}});
    const {_full, ...rest} = i;
    return {...rest, full: true};
  });
  if (rows.length) artDB.put(rows);
  return out;
}
function renderPaneEmpty(){
  const p = el("div", "og-paneempty"); p.append(el("h2", null, "Pick something")); $("#pane").replaceChildren(p);
}
function renderBody(it, body){
  body.textContent = "";
  body.scrollTop = 0;
  if (it.videoId){
    const box = el("div", "video");
    const f = el("iframe");
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0&playsinline=1&autoplay=1&enablejsapi=1`;
    f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.title = it.title;
    watchVideo(f);
    box.append(f); body.append(box);
    const r = el("div", "reader");
    r.append(el("h1", null, it.title));
    const desc = (it.summary || "").trim();
    if (desc) r.append(el("p", null, desc + (desc.length >= 320 ? "…" : "")));
    const o = el("p", "orig"); const a = el("a", null, "Watch on YouTube"); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer"; o.append(a);
    r.append(o); body.append(r);
    return;
  }
  const mode = READER_ENABLED ? (state.modes[it.id] || "reader") : "live";
  if (mode === "live"){
    const note = el("div", "livenote", "Some sites refuse to load inside other apps. If this stays blank, ");
    const a = el("a", null, "open it on the website"); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer";
    note.append(a, document.createTextNode(", or tick “Always open stories on the website” for this feed under Feeds → Edit."));
    body.append(note);
    const f = el("iframe", "live");
    f.src = it.link; f.title = it.title; f.referrerPolicy = "strict-origin-when-cross-origin";
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms");
    body.append(f);
    return;
  }
  loadReader(it, body);
}
const blocked = msg => Object.assign(new Error(msg || "This site has extra security that stops Reader from loading it"), {blocked: true});
const isBlockStatus = e => e && (e.blocked || /error (401|402|403|429|451|503)\b/.test(e.message || ""));
// Reader view is off (READER_ENABLED): no outside reader services are used.
async function getArticle(){ throw new Error("The reader is off"); }
// Remove leftovers that aren't the article: menus, share bars, comments, "related" blocks.
const JUNK_HEAD = /^\s*(\d+\s+)?(comments?|responses?|replies|discussion|join the conversation|leave a (reply|comment)|related( stories| articles| content| reading| topics)?|more (from|on|stories|like this|to explore)|read more|read next|you (may|might) (also )?like|recommended|top stories|most (read|popular|viewed)|trending|latest (news|stories)|sign up|newsletter|subscribe|share this|follow us|about the author|tags?|topics?)\b/i;
const JUNK_TEXT = /^(share|tweet|email|copy link|print|advertisement|skip to (main )?content|sign in|log in|subscribe|menu|close|search)$/i;
function cleanArticle(root){
  const total = root.textContent.length || 1;
  [...root.querySelectorAll("h1,h2,h3,h4")].forEach(h => {
    if (!root.contains(h) || !JUNK_HEAD.test(h.textContent)) return;
    let n = h;
    while (n.parentNode && n.parentNode !== root) n = n.parentNode;
    if (!n.parentNode) return;
    const before = root.textContent.indexOf(h.textContent.trim());
    if (before > total * 0.4){ while (n.nextSibling) n.nextSibling.remove(); n.remove(); }   // late in the page: cut everything from here on
    else { const nx = h.nextElementSibling; if (nx && /^(UL|OL|DIV|NAV)$/.test(nx.tagName) && nx.textContent.length < 600) nx.remove(); h.remove(); }
  });
  const linkRatio = e => { const t = e.textContent.replace(/\s+/g, " ").trim().length || 1; let l = 0; e.querySelectorAll("a").forEach(a => l += a.textContent.replace(/\s+/g, " ").trim().length); return l / t; };
  root.querySelectorAll("ul,ol").forEach(list => {
    const items = list.querySelectorAll("li"); if (!items.length) return;
    const avg = list.textContent.trim().length / items.length;
    if (linkRatio(list) > 0.7 && avg < 60) list.remove();
  });
  root.querySelectorAll("p,div").forEach(p => {
    const t = p.textContent.replace(/\s+/g, " ").trim();
    if (p.querySelector("img,figure,picture")) return;
    if (!t || JUNK_TEXT.test(t) || (t.length < 80 && linkRatio(p) > 0.8)) p.remove();
  });
  root.querySelectorAll("img").forEach(i => {
    const hint = ((i.getAttribute("alt") || "") + " " + (i.getAttribute("src") || "")).toLowerCase();
    if (/logo|avatar|icon|sprite|badge|pixel|tracking|gravatar|emoji/.test(hint)) i.remove();
  });
}
// Article cleaner: keeps only an allowlist of safe article tags and attributes (no scripts, styles, forms or frames)
function basicSanitize(html){
  const OK = new Set(["P","H1","H2","H3","H4","H5","H6","UL","OL","LI","A","IMG","FIGURE","FIGCAPTION","BLOCKQUOTE","EM","STRONG","B","I","U","CODE","PRE","BR","HR","TABLE","THEAD","TBODY","TR","TD","TH","SPAN","DIV","SECTION","ARTICLE","PICTURE","SUP","SUB","SMALL"]);
  const DROP = new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","FORM","INPUT","BUTTON","SVG","MATH","NOSCRIPT","TEMPLATE","LINK","META","BASE","SELECT","TEXTAREA","VIDEO","AUDIO","SOURCE"]);
  const d = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  const walk = node => {
    [...node.children].forEach(c => {
      if (DROP.has(c.tagName)) { c.remove(); return; }
      walk(c);
      if (!OK.has(c.tagName)) { c.replaceWith(...c.childNodes); return; }
      [...c.attributes].forEach(a => {
        const keep = (c.tagName === "A" && a.name === "href") || (c.tagName === "IMG" && (a.name === "src" || a.name === "alt"));
        if (!keep || ((a.name === "href" || a.name === "src") && !/^https?:/i.test(a.value))) c.removeAttribute(a.name);
      });
    });
  };
  walk(d.body);
  const frag = document.createDocumentFragment();
  [...d.body.childNodes].forEach(n => frag.append(document.importNode(n, true)));
  return frag;
}
async function loadReader(it, body){
  const r = el("div", "reader");
  const kick = el("div", "kicker");
  const f = feedById(it.feedId);
  kick.append(el("span", null, (f && f.title) || ""));
  if (it.date) kick.append(el("span", null, "· " + new Date(it.date).toLocaleString(undefined, {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"})));
  r.append(kick, el("h1", null, it.title));
  const slot = el("div");
  slot.innerHTML = '<div class="skel"><i></i><i></i><i style="width:92%"></i><i></i><i style="width:70%"></i><i></i><i style="width:85%"></i></div>';
  r.append(slot); body.append(r);
  try{
    let art = readerCache.get(it.id);
    if (!art){
      if (!it.link) throw new Error("This story has no link");
            try{ art = await getArticle(it.link); }
      catch(agg){
        const errs = agg.errors || [];
        if (errs.length && errs.every(isBlockStatus) || errs.some(x => x && x.blocked)) throw blocked();
        const e = errs.find(x => /readable|reader tool/.test(x.message)); throw e || new Error("The page couldn't be fetched");
      }
      readerCache.set(it.id, art);
    }
    if (!slot.isConnected) return;
    const words = (art.textContent || "").trim().split(/\s+/).length;
    const extra = [art.byline, Math.max(1, Math.round(words / 230)) + " min read"].filter(Boolean).join(" · ");
    kick.append(el("span", null, "· " + extra));
    const holder = el("div");
    holder.append(basicSanitize(art.content));   // our own allowlist cleaner (no outside library)
    cleanArticle(holder);
    holder.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    holder.querySelectorAll("img").forEach(i => { i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.removeAttribute("height"); i.onerror = () => i.remove(); });
    // drop a leading duplicate headline
    const h = holder.querySelector("h1, h2");
    if (h && h.textContent.trim() === it.title.trim()) h.remove();
    slot.replaceChildren(holder);
    const o = el("p", "orig"); const a = el("a", null, "Read the original on " + new URL(it.link).hostname.replace(/^www\./, "")); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer"; o.append(a);
    r.append(o);
  }catch(err){
    if (!slot.isConnected) return;
    const box = el("div", "fail");
    if (it.summary) { const p = el("p", null, it.summary); p.style.cssText = "margin:0 0 10px;font:17px/1.55 var(--read);color:var(--ink)"; box.append(p); }
    const fd = feedById(it.feedId);
    if (err.blocked && fd){
      fd.direct = true; save(); renderFeedList();
      box.append(el("div", null, "This site has extra security that stops Reader from loading it. From now on, stories from " + (fd.title || "this feed") + " will open straight on the website. You can change this under Feeds → Edit."));
    } else {
      box.append(el("div", null, "Reader view couldn't load this page. " + err.message.replace(/\.$/, "") + "."));
    }
    const row = el("div", "row");
    const live = el("button", "btn", "Try Live view"); live.type = "button";
    live.onclick = () => { state.modes[it.id] = "live"; const seg = body.parentElement.querySelector(".seg"); if (seg) seg.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === 1))); renderBody(it, body); };
    const open = el("a", "btn primary"); open.href = it.link; open.target = "_blank"; open.rel = "noopener noreferrer"; open.innerHTML = ICON_EXT; open.append(document.createTextNode(" Open on site"));
    row.append(live, open); box.append(row);
    slot.replaceChildren(box);
  }
}

function articleFragment(html, base){
  // Make image and link addresses absolute, bring in lazy-loaded images, then keep only safe article markup
  const d = new DOMParser().parseFromString(`<!doctype html><html><head><base href="${(base || "").replace(/"/g, "")}"></head><body>${html}</body></html>`, "text/html");
  d.querySelectorAll("img").forEach(i => {
    const lazy = i.getAttribute("data-src") || i.getAttribute("data-lazy-src") || i.getAttribute("data-original");
    if (lazy) i.setAttribute("src", lazy);
    if (i.getAttribute("src")) i.setAttribute("src", i.src);
    if ((+i.getAttribute("width") || 99) < 4) i.remove();                 // tracking pixels
  });
  d.querySelectorAll("a[href]").forEach(a => a.setAttribute("href", a.href));
  const frag = basicSanitize(d.body.innerHTML);
  const wrap = el("div"); wrap.append(frag);
  wrap.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
  wrap.querySelectorAll("img").forEach(i => { i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.decoding = "async"; i.onerror = () => i.remove(); });
  return wrap;
}
async function openArticle(it){
  if (it.audioUrl && !it.videoId) return openPlayer(it);
  $("#articlePage").classList.remove("is-pod", "og-ep"); $("#artOpen").style.display = "";
  $("#articlePage").classList.add("og-rd");
  const page = $("#articlePage"), body = $("#artBody");
  const f = feedById(it.feedId) || {};
  const src = el("div", "meta"); const dot = iconFor(feedById(it.feedId) || f, 16);
  src.append(dot, el("span", "src", f.title || "")); $("#artSrc").replaceChildren(src);
  const open = $("#artOpen"); open.hidden = !it.link; if (it.link) open.href = it.link;
  body.textContent = "";
  const r = el("article", "reader");
  const kick = el("div", "kicker");
  kick.append(el("span", null, f.title || ""));
  if (it.date) kick.append(el("span", null, "· " + new Date(it.date).toLocaleString(undefined, {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})));
  {
    // Off-grid reader: BACK and OPEN WEBSITE on a black bar, then the story on Paper
    const top = el("div", "ogr-bar");
    const bk = el("button", "oge-back", "BACK"); bk.type = "button"; bk.onclick = () => page.close();
    top.append(bk);
    if (it.link){ const ow = el("button", "og-b ogr-open", "OPEN WEBSITE"); ow.type = "button"; ow.onclick = () => openOutside(it.link); top.append(ow); }
    body.append(top);
    kick.textContent = "";
    kick.append(el("span", null, (f.title || it.feedTitle || "")), el("span", null, ogAgo(it.date || it.seen)));
  }
  r.append(kick, el("h1", null, it.title));
  if (it.audioUrl) r.append(podControls(it, false));
  body.append(r);
  if (!page.open) page.showModal();
  syncPod();
  body.scrollTop = 0;
  const saved = it.full ? await artDB.get(it.id) : null;
  if (saved && saved.html){
    const content = articleFragment(saved.html, saved.base || it.link);
    const words = content.textContent.trim().split(/\s+/).length;
    if (!it.audioUrl) kick.append(el("span", null, "· " + Math.max(1, Math.round(words / 230)) + " min read"));
    const firstImgEl = content.querySelector("img");
    if (it.image && !it.audioUrl && (!firstImgEl || content.firstElementChild !== firstImgEl.closest("p,figure,div") && content.firstElementChild !== firstImgEl)){
      const hero = el("img", "art-hero"); hero.alt = ""; hero.referrerPolicy = "no-referrer"; hero.src = hiRes(it.image); hero.onerror = () => hero.remove();
      r.insertBefore(hero, r.querySelector("h1").nextSibling);
    }
    r.append(content);
  } else if (it.summary){
    r.append(el("p", null, it.summary));
  }
  if (it.link){
    const o = el("p", "orig"); const a = el("a", null, "Read on " + new URL(it.link).hostname.replace(/^www\./, "")); a.href = it.link; a.target = "_blank"; a.rel = "noopener noreferrer"; o.append(a); r.append(o);
  }
}
// Episodes open as a full-screen player: artwork, title, controls, then Save / Share / Download / Website, then the notes
function openPlayer(it){
  return ogEpisode(it);
}
$("#artBack").onclick = () => $("#articlePage").close();
$("#articlePage").addEventListener("close", () => { $("#artBody").textContent = ""; });   // the episode keeps playing in the mini player
