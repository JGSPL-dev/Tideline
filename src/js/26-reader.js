/* ---------- reading a story in YourFeed ---------- */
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

