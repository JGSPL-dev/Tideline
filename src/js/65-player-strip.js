// The player strip at the bottom and the full episode page.

// What a podcast slab's big button says
function ogPodWord(id){
  const st = podStatus(id);
  return pod.item && pod.item.id === id && !pod.audio.paused ? "PAUSE" : pod.item && pod.item.id === id ? "PLAY" : st.played ? "PLAY AGAIN" : st.pos ? "CONTINUE" : "LISTEN";
}
// Off-grid download button (cards and the episode page)
function ogDlBtn(it){
  const b = el("button", "og-b og-dl"); b.type = "button"; b.dataset.dlFor = it.id;
  let t = 0;
  b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    if (dl.busy[it.id] != null) return;
    if (isDownloaded(it.id)){
      if (!b.dataset.arm){ b.dataset.arm = "1"; paintDl(b, it.id); clearTimeout(t); t = setTimeout(() => { delete b.dataset.arm; paintDl(b, it.id); }, 3000); return; }
      clearTimeout(t); delete b.dataset.arm; deleteDownload(it.id); return;
    }
    downloadEpisode(it);
  };
  paintDl(b, it.id); return b;
}
// Player strip (Off-grid): black, along the bottom of the main area, while an episode is loaded
// CLOSE only hides the bar: the episode carries on, and the side bar's play button (and the phone's own media
// controls) still play and pause it. The bar comes back with the next episode, or by holding the play button.
function hideStrip(){
  pod.stripHidden = true;
  const s = $("#ogStrip"); if (s) s.remove();
  document.body.classList.remove("has-mini");
  toast(pod.audio.paused ? "PLAYER HIDDEN · HOLD ▶ TO BRING IT BACK" : "PLAYER HIDDEN · STILL PLAYING");
}
function ogStrip(){
  let s = $("#ogStrip");
  if (!pod.item || pod.stripHidden){ if (s) s.remove(); return; }
  if (!s){
    s = el("div", "og-strip"); s.id = "ogStrip"; s.setAttribute("role", "region"); s.setAttribute("aria-label", "Episode player");
    const r1 = el("button", "ogs-info"); r1.type = "button"; r1.onclick = () => { if (pod.item) ogEpisode(pod.item); };
    r1.append(el("span", "ogs-what"), el("span", "ogs-time"));
    const seek = el("input", "ogs-seek"); seek.type = "range"; seek.min = 0; seek.max = 1000; seek.step = 1; seek.value = 0; seek.setAttribute("aria-label", "Position in episode");
    seek.oninput = () => { const d = pod.audio.duration; if (pod.item && d) pod.audio.currentTime = seek.value / 1000 * d; };
    const r3 = el("div", "ogs-btns");
    const b = (cls, label, fn, aria) => { const x = el("button", "ogs-b " + cls, label); x.type = "button"; if (aria) x.setAttribute("aria-label", aria); x.onclick = fn; return x; };
    r3.append(
      b("back", "−" + BACK_S, () => skip(-BACK_S), `Back ${BACK_S} seconds`),
      b("play", "PLAY", () => { if (!pod.item) return; if (pod.failed){ pod.retries = 0; pod.failed = false; recoverPod("retry"); syncPod(); return; } pod.audio.paused ? pod.audio.play().catch(() => {}) : pod.audio.pause(); }),
      b("fwd", "+" + FWD_S, () => skip(FWD_S), `Forward ${FWD_S} seconds`),
      b("speed", "1X", cycleSpeed, "Playback speed"),
      b("web", "WEBSITE", () => { if (pod.item && pod.item.link) openOutside(pod.item.link); }),
      b("close", "CLOSE", hideStrip, "Hide the player. The episode keeps playing; the play button on the side bar still plays and pauses it"));
    s.append(r1, seek, r3);
    document.body.append(s);
  }
  ogSyncPod();
}
const ogSpeed = v => String(v).replace(/^0\./, ".") + "X";
const ogClock = t => fmtTime(t).replace(/^0(\d:)/, "$1");
function ogSyncPod(){
  const a = pod.audio, cur = pod.item, playing = !!cur && !a.paused, d = a.duration, t = a.currentTime || 0;
  const s = $("#ogStrip");
  if (s && cur){
    const f = feedById(cur.feedId) || {};
    s.classList.toggle("failed", !!pod.failed);
    s.querySelector(".ogs-what").textContent = pod.failed ? "CAN'T PLAY THIS" : `${(f.title || cur.feedTitle || "").toUpperCase()} / ${(cur.title || "").toUpperCase()}`;
    s.querySelector(".ogs-time").textContent = pod.failed ? "" : d && isFinite(d) ? `${ogClock(t)} / ${ogClock(d)}` : a.readyState ? ogClock(t) : "LOADING";
    const seek = s.querySelector(".ogs-seek");
    if (document.activeElement !== seek){ seek.value = d ? Math.round(t / d * 1000) : 0; }
    seek.style.setProperty("--p", (d ? t / d * 100 : 0) + "%");
    seek.setAttribute("aria-valuetext", d ? `${fmtTime(t)} of ${fmtTime(d)}` : "Loading");
    const pb = s.querySelector(".ogs-b.play"); pb.textContent = pod.failed ? "TRY AGAIN" : playing ? "PAUSE" : "PLAY";
    s.querySelector(".ogs-b.speed").textContent = ogSpeed(pod.speed);
    s.querySelector(".ogs-b.web").hidden = !(pod.failed && cur.link);
    ["back", "fwd", "speed"].forEach(k => s.querySelector(".ogs-b." + k).hidden = !!pod.failed);
  }
  // Slab buttons and the episode page follow along
  document.querySelectorAll("[data-og-pod]").forEach(b => {
    b.textContent = ogPodWord(b.dataset.ogPod);
  });
  const ep = document.querySelector(".og-epi");
  if (ep){
    const mine = cur && ep.dataset.id === cur.id, dd = mine ? d : (pod.dur[ep.dataset.id] || 0), tt = mine ? t : (pod.pos[ep.dataset.id] || 0);
    ep.querySelector(".oge-main").textContent = mine && playing ? "PAUSE" : "PLAY";
    ep.querySelector(".oge-speed").textContent = ogSpeed(pod.speed);
    const sc = ep.querySelector(".oge-scrub");
    if (document.activeElement !== sc){ sc.value = dd ? Math.round(tt / dd * 1000) : 0; }
    sc.style.setProperty("--p", (dd ? tt / dd * 100 : 0) + "%");
    sc.setAttribute("aria-valuetext", dd ? `${fmtTime(tt)} of ${fmtTime(dd)}` : "Not started");
    ep.querySelector(".oge-t1").textContent = ogClock(tt);
    ep.querySelector(".oge-t2").textContent = dd ? "−" + ogClock(Math.max(0, dd - tt)) : "";
  }
}
// Episode page (Off-grid): opened from the strip, a long press on the rail's Play, or an episode's title
function ogEpisode(it){
  const page = $("#articlePage"), body = $("#artBody"), f = feedById(it.feedId) || {};
  page.classList.remove("og-rd");
  page.classList.add("is-pod", "og-ep");
  body.textContent = "";
  const ep = el("div", "og-epi"); ep.dataset.id = it.id;
  const back = el("button", "oge-back", "BACK"); back.type = "button"; back.onclick = () => page.close();
  const art = el("div", "oge-art");
  const pic = it.image || f.icon;
  if (pic){ const im = el("img"); im.alt = ""; im.referrerPolicy = "no-referrer"; im.src = hiRes(pic); im.onerror = () => { im.remove(); art.append(srcIcon(f, 194)); }; art.append(im); }
  else art.append(srcIcon(f, 194));
  const pub = el("button", "oge-pub", f.title || it.feedTitle || ""); pub.type = "button";
  pub.onclick = () => { page.close(); if (f.id) selectFeed("feed:" + f.id); };
  const len = itemDur(it);
  const when = it.date ? new Date(it.date).toLocaleDateString("en-GB", {weekday: "short", day: "numeric", month: "short", year: "numeric"}).replace(/,/g, "") : "";
  const lenTxt = len ? (len >= 3600 ? `${Math.floor(len / 3600)} H ${Math.round(len % 3600 / 60)} MIN` : `${Math.max(1, Math.round(len / 60))} MIN`) : "";
  const meta = el("div", "oge-meta", [when.toUpperCase(), lenTxt].filter(Boolean).join(" · "));
  // Scrubber
  const sw = el("div", "oge-scrubw");
  const sc = el("input", "oge-scrub"); sc.type = "range"; sc.min = 0; sc.max = 1000; sc.step = 1; sc.setAttribute("aria-label", "Position in episode");
  sc.oninput = () => {
    if (pod.item && pod.item.id === it.id && pod.audio.duration) pod.audio.currentTime = sc.value / 1000 * pod.audio.duration;
    else if (pod.dur[it.id]){ pod.pos[it.id] = Math.floor(sc.value / 1000 * pod.dur[it.id]); store.set("tl.podPos", pod.pos); ogSyncPod(); }
  };
  const times = el("div", "oge-times"); times.append(el("span", "oge-t1"), el("span", "oge-t2"));
  sw.append(sc, times);
  // Transport
  const tr = el("div", "oge-tr");
  const mine = () => pod.item && pod.item.id === it.id;
  const tb = (cls, label, fn, aria) => { const b = el("button", cls, label); b.type = "button"; if (aria) b.setAttribute("aria-label", aria); b.onclick = fn; return b; };
  tr.append(
    tb("oge-sq", "−" + BACK_S, () => { if (mine()) skip(-BACK_S); }, `Back ${BACK_S} seconds`),
    tb("oge-main", "PLAY", () => playEpisode(it)),
    tb("oge-sq", "+" + FWD_S, () => { if (mine()) skip(FWD_S); }, `Forward ${FWD_S} seconds`),
    tb("oge-speed", "1X", cycleSpeed, "Playback speed"));
  // Actions
  const acts = el("div", "og-acts oge-acts");
  const on = isSaved(it.id);
  const sv = el("button", "og-b" + (on ? " on" : ""), on ? "SAVED" : "SAVE"); sv.type = "button";
  sv.onclick = () => { toggleSave(it, null); const n = isSaved(it.id); sv.textContent = n ? "SAVED" : "SAVE"; sv.classList.toggle("on", n); };
  const sh = el("button", "og-b", "SHARE"); sh.type = "button"; sh.onclick = () => sharePost(it);
  acts.append(sv, sh);
  if (CAN_DOWNLOAD) acts.append(ogDlBtn(it));
  // WEBSITE: the episode's own page, or the show's site when the feed gives episodes no page of their own
  const web = [it.link && it.link !== it.audioUrl ? it.link : "", f.site || ""].find(u => /^https?:\/\//i.test(u) && !(isPrivateFeed(f) && isPrivateUrl(u)));
  if (web){ const w = el("button", "og-b", "WEBSITE"); w.type = "button"; w.onclick = () => openOutside(web); acts.append(w); }
  ep.append(back, art, pub, el("h1", "oge-title", it.title || ""), meta, sw, tr, acts);
  if (watch.link && it.audioUrl){ ep.append(ogWatchBtn(it)); checkWatch(); }
  // Episode notes: paragraphs, line breaks, lists and links only
  const notes = (it.summary || "").trim();
  if (notes || it.full){
    const n = el("section", "oge-notes"); n.append(el("h2", null, "EPISODE NOTES"));
    const body2 = el("div", "oge-ntext"); notes.split(/\n{2,}/).forEach(p => body2.append(el("p", null, p))); n.append(body2);
    ep.append(n);
    if (it.full) artDB.get(it.id).then(saved => { if (saved && saved.html && body2.isConnected) body2.replaceChildren(...cleanNotes(saved.html, saved.base || it.link).childNodes); }).catch(() => {});
  }
  body.append(ep);
  if (!page.open) page.showModal();
  ogSyncPod();
  body.scrollTop = 0;
  back.focus({preventScroll: true});
}
function cleanNotes(html, base){
  const w = articleFragment(html, base), keep = new Set(["P", "BR", "UL", "OL", "LI", "A", "DIV"]);
  [...w.querySelectorAll("*")].reverse().forEach(n => {
    if (["IMG", "FIGURE", "PICTURE", "VIDEO", "AUDIO", "IFRAME", "SVG", "TABLE", "STYLE", "SCRIPT"].includes(n.tagName)){ n.remove(); return; }
    if (!keep.has(n.tagName)) n.replaceWith(...n.childNodes);
    else [...n.attributes].forEach(a => { if (!(n.tagName === "A" && ["href", "target", "rel"].includes(a.name))) n.removeAttribute(a.name); });
  });
  return w;
}
