// A trending topic's page: videos, news, conversation, and live posts from Mastodon and Bluesky on request.

// The topic page, as sketched: keyword bar; video picks that expand and play in place; then two columns,
// news on the left (opens in the reader, so the video keeps playing) and conversation on the right
function topicPage(tp){
  const page = el("section", "tpage"); page.setAttribute("aria-label", "Trending: " + state.topic.label);
  const bar = el("div", "tp-bar");
  const words = el("div", "tp-words");
  words.append(el("span", "tp-kicker", "Trending in your feeds"), el("h2", null, state.topic.label));
  if (tp && tp.related.length) words.append(el("span", "tp-rel", "Also: " + tp.related.join(" · ")));
  const x = el("button", "tp-close"); x.type = "button"; x.setAttribute("aria-label", "Close topic");
  x.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  x.onclick = closeTopic;
  bar.append(words, x); page.append(bar);
  if (!tp){ page.append(el("p", "tp-note", "This has gone quiet in your feeds.")); return page; }
  const dup = dupeIds(state.items.filter(i => tp.ids.has(i.id)), "topic:" + tp.key);
  const its = state.items.filter(i => tp.ids.has(i.id) && !dup.has(i.id)).sort((a, b) => (b.date || 0) - (a.date || 0));
  const first = its.reduce((a, b) => (a && (a.date || 0) <= (b.date || 0)) ? a : b, null), ff = first && feedById(first.feedId);
  page.append(el("p", "tp-stats", `${its.length} ${its.length === 1 ? "story" : "stories"} from ${tp.pubs.size} sources · first ${first ? ago(first.date || first.seen) : ""}${ff ? " in " + ff.title : ""} · latest ${ago(tp.newest)}${trendWhy(tp)}`));
  // Videos: pick one and it plays here, staying at the top while you read
  const vids = its.filter(i => typeOf(i) === "videos").slice(0, 18);
  const vsec = el("div", "tp-video");
  const player = el("div", "tp-player"); player.hidden = true;
  const opts = el("div", "tp-opts");
  vids.forEach(it => {
    const b = el("button", "tp-opt"); b.type = "button"; b.setAttribute("aria-label", "Play " + it.title);
    const pic = it.image || (it.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(it.videoId)}/mqdefault.jpg` : "");
    if (pic){ const im = el("img"); im.alt = ""; im.loading = "lazy"; im.referrerPolicy = "no-referrer"; im.src = pic; im.onerror = () => im.remove(); b.append(im); }
    b.append(el("span", "tp-optt", it.title));
    b.onclick = () => {
      state.read.add(it.id); save();
      if (!it.videoId){ openArticle(it); return; }
      opts.querySelectorAll(".tp-opt").forEach(o => o.classList.toggle("on", o === b));
      if (pod.item && !pod.audio.paused) pod.audio.pause();
      const f = el("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.videoId)}?rel=0&playsinline=1&autoplay=1&enablejsapi=1`;
      f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
      f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin"; f.title = it.title;
      try{ if (window.YFNative && window.YFNative.setRotateFull) window.YFNative.setRotateFull(!isShortItem(it)); }catch{}
      player.classList.toggle("tall", isShortItem(it));
      watchVideo(f);
      const cap = el("div", "tp-cap"); const f2 = feedById(it.feedId);
      cap.append(el("b", null, it.title), el("span", null, (f2 ? f2.title + " · " : "") + ago(it.date || it.seen)));
      const shut = el("button", "tp-stop", "Close video"); shut.type = "button";
      shut.onclick = () => { player.replaceChildren(); player.hidden = true; opts.querySelectorAll(".tp-opt").forEach(o => o.classList.remove("on"));
        // New stories arrived while the video played: show them now
        if (state.listStale){ state.listStale = false; renderList(); } };
      cap.append(shut);
      player.replaceChildren(f, cap); player.hidden = false;
    };
    opts.append(b);
  });
  vsec.append(el("h3", "tp-h", vids.length ? `Videos (${vids.length})` : "Videos"));
  if (vids.length){
    vsec.append(player, opts); if (vids.length > 3) opts.classList.add("two");
    // Say plainly that the row goes on, and how far
    const shown = vids.length > 3 ? 4 : 2;
    if (vids.length > shown){
      const more = el("button", "tp-more tp-swipe", `Swipe for ${vids.length - shown} more →`); more.type = "button";
      more.onclick = () => opts.scrollBy({left: opts.clientWidth * 0.9, behavior: "smooth"});
      vsec.append(more);
      opts.addEventListener("scroll", () => { const end = opts.scrollLeft + opts.clientWidth >= opts.scrollWidth - 8; more.textContent = end ? "That's all" : `Swipe for more →`; vsec.classList.toggle("at-end", end); }, {passive: true});
    }
  }
  else vsec.append(el("p", "tp-none", "No videos on this from your channels yet."));
  page.append(vsec);
  // Two columns: news, and conversation
  const row = (it, cls) => {
    const b = el("button", "tp-item " + cls); b.type = "button";
    const f = feedById(it.feedId) || {};
    const m = el("span", "tp-meta"); m.append(iconFor(f, 14), el("span", null, (f.title || "") + " · " + ago(it.date || it.seen)));
    const text = it.title || (it.summary || "").slice(0, 140);
    b.append(m, el("span", "tp-t", text));
    if (it.audioUrl) b.append(el("span", "tp-flag", "LISTEN"));
    if (state.read.has(it.id)) b.classList.add("read");
    b.onclick = () => { state.read.add(it.id); b.classList.add("read"); save(); openArticle(it); };
    return b;
  };
  const cols = el("div", "tp-cols");
  const news = its.filter(i => ["articles", "topics", "audio"].includes(typeOf(i)));
  const talk = its.filter(i => typeOf(i) === "conversations");
  // Each box shows five stories; the rest scroll inside the box, with a bar under it that says so (tap it to move on)
  const moreBar = (box, n, what) => {
    const b = el("button", "tp-more tp-down", `${n} more ${what} in this box ↓`); b.type = "button";
    b.onclick = () => box.scrollBy({top: box.clientHeight * 0.85, behavior: "smooth"});
    box.addEventListener("scroll", () => { const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 6; b.textContent = end ? "That's all" : `More ${what} below ↓`; box.classList.toggle("at-end", end); }, {passive: true});
    return b;
  };
  const scroller = (list, cls) => {
    const box = el("div", "tp-scroll"); box.tabIndex = 0; box.setAttribute("role", "region");
    list.slice(0, 60).forEach(i => box.append(row(i, cls)));
    if (list.length > 5){
      box.classList.add("capped");
      box.setAttribute("aria-label", `${list.length} stories, scroll for more`);
      requestAnimationFrame(() => { const r = box.children[5]; if (r) box.style.maxHeight = (r.offsetTop - box.firstChild.offsetTop) + "px"; });
    }
    return box;
  };
  const left = el("div", "tp-col"); left.append(el("h3", "tp-h", `News (${news.length})`));
  if (news.length){ const sc = scroller(news, "news"); left.append(sc); if (news.length > 5) left.append(moreBar(sc, Math.min(60, news.length) - 5, "stories")); }
  else left.append(el("p", "tp-none", "No articles yet."));
  const right = el("div", "tp-col");
  const talkH = el("h3", "tp-h", `Conversation (${talk.length})`); right.append(talkH);
  if (talk.length){ const sc = scroller(talk, "talk"); right.append(sc); if (talk.length > 5) right.append(moreBar(sc, Math.min(60, talk.length) - 5, "posts")); }
  // What people are saying right now on Mastodon and Bluesky about this topic, without following anything
  // Folded until asked for: nothing is sent to Mastodon or Bluesky unless "View live conversation" is tapped
  const live = el("div", "tp-live"); right.append(live);
  const lbtn = el("button", "tp-livebtn"); lbtn.type = "button"; lbtn.setAttribute("aria-expanded", "false");
  const lbody = el("div", "tp-livebody"); lbody.hidden = true;
  let loaded = false;
  const lword = open => { lbtn.replaceChildren(el("span", null, open ? "Hide live conversation" : "View live conversation"), el("span", null, open ? "↑" : "↓")); };
  lword(false);
  lbtn.onclick = () => {
    const open = lbody.hidden; lbody.hidden = !open; lbtn.setAttribute("aria-expanded", String(open)); lword(open);
    if (open && !loaded){ loaded = true; liveTalk(state.topic, lbody, talkH, talk.length, moreBar); }
  };
  live.append(lbtn, el("p", "tp-livehint", "Public posts from the last week on Mastodon and Bluesky. Opening this asks them about “" + state.topic.label + "”."), lbody);
  // Follow the hashtag: Mastodon has a public feed for every tag
  const tag = state.topic.label.replace(/[^\p{L}\p{N}]+/gu, "");
  if (tag.length >= 3){
    const url = `https://mastodon.social/tags/${encodeURIComponent(tag)}.rss`;
    const have = state.feeds.some(f => f.url === url);
    const fb = el("button", "btn tp-follow", have ? `Following #${tag}` : `Follow #${tag} on Mastodon`); fb.type = "button"; fb.disabled = have;
    fb.onclick = async () => { fb.disabled = true; fb.textContent = "Adding…";
      try{ await addFeed(url, true, "mastodon"); fb.textContent = `Following #${tag}`; toast(`Following #${tag} on Mastodon`); }
      catch(e){ fb.disabled = false; fb.textContent = `Follow #${tag} on Mastodon`; toast(e.message); } };
    right.append(fb);
  }
  cols.append(left, right); page.append(cols);
  // Keep following it after it stops trending
  const q = state.topic.label, url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-GB&gl=GB&ceid=GB:en`;
  const have = state.feeds.some(f => f.url === url);
  const fol = el("button", "btn" + (have ? "" : " primary"), have ? "Following this topic" : "Follow this topic"); fol.type = "button"; fol.disabled = have;
  fol.onclick = async () => { fol.disabled = true; fol.textContent = "Adding…";
    try{ await addFeed(url, true, "news"); fol.textContent = "Following this topic"; fol.classList.remove("primary"); toast(`Following “${q}” as a news topic`); }
    catch(e){ fol.disabled = false; fol.textContent = "Follow this topic"; toast(e.message); } };
  const foot = el("div", "tp-foot"); foot.append(fol, el("span", "hint", "Adds it as a News topic, so you keep getting stories about it.")); page.append(foot);
  return page;
}
// Live conversation for a trending topic: public posts from Mastodon (the topic as a hashtag) and Bluesky (a
// search), newest first, in the app's language only. Asked straight from the device (the service's /json is the
// fallback); nothing is followed or saved. Each topic is fetched for itself, so switching topics switches the posts.
const liveCache = new Map();   // topic key → {at, posts}
const APP_LANG = "en";
// Posts are often labelled English when they aren't, so the words decide: no other scripts, and at least a
// quarter of the real words (links, #tags and @names left out) must be everyday English ones
const POST_EN = new Set(("the a an of to in and for on is are was were be been being with at by from as after how why what who whom which when where new over into out up down about it its it's this that these those has have had having will would should could can can't cannot won't don't doesn't didn't isn't aren't wasn't not no yes more most less just only also very really so too but or if then than because while though still even ever never always all any some every each much many few other another same such own here there now today tonight tomorrow yesterday week year time day night " +
  "i me my mine you your yours he him his she her hers we us our they them their what's that's there's here's i'm you're we're they're i've you've we've i'll you'll we'll i'd let's " +
  "get got getting go going gone went come came coming make made making take took see saw seen look looking know knew think thought say said tell told want wanted need like love hate play played playing buy bought watch watched read try tried use used give gave find found keep kept start started finally " +
  "good great best better bad worse worst big small little old young first last next long short high low right wrong real true fake sure free full whole " +
  "one two three four five lot bit thing things stuff people guy guys someone something anything nothing everything way thanks thank please hey oh lol lmao yeah ok okay well actually probably maybe pretty kind sort").split(" "));
function postIsEnglish(text){
  const t = String(text || "").replace(/https?:\/\/\S+/g, " ").replace(/[#@][\p{L}\p{N}_.@-]+/gu, " ");
  if (/[\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0900-\u0dff\u0e00-\u0e7f\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t)) return false;
  const words = t.toLowerCase().match(/[\p{L}']+/gu) || [];
  if (words.length < 3) return false;
  const en = words.filter(w => POST_EN.has(w) || EN_WORDS.has(w.replace(/'s$/, ""))).length, other = words.filter(w => OTHER_WORDS.has(w)).length;
  return en >= 2 && en / words.length >= 0.2 && en > other;
}
// Links shown as their site name, so a post reads as words
const tidyPost = t => String(t || "").replace(/https?:\/\/(?:www\.)?([^\/\s]+)\S*/g, "($1)").replace(/\s+/g, " ").trim();
function liveText(html){ const d = document.createElement("div"); d.innerHTML = String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<\/p>/gi, " "); return (d.textContent || "").replace(/\s+/g, " ").trim(); }
async function fetchLive(tp){
  const hit = liveCache.get(tp.key); if (hit && Date.now() - hit.at < 5 * 60000) return hit.posts;
  const tag = tp.label.replace(/[^\p{L}\p{N}]+/gu, "");
  const asks = [];
  if (tag.length >= 3) asks.push(getJSON(`https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40`).then(list => (Array.isArray(list) ? list : []).filter(p => (p.language || "").slice(0, 2) === APP_LANG && !p.sensitive && !p.spoiler_text &&
    !isAdultSocial({text: [p.content, p.account && p.account.display_name, p.account && p.account.note].join(" ").replace(/<[^>]+>/g, " "), ids: [p.account && p.account.url, p.account && "@" + p.account.acct]})).map(p => ({
    id: "m:" + p.id, who: (p.account && (p.account.display_name.replace(/:[\w+-]+:/g, "").trim() || p.account.username || p.account.acct) || "").slice(0, 40), handle: "@" + (p.account && p.account.acct || ""), where: "Mastodon",
    at: Date.parse(p.created_at) || 0, text: liveText(p.content), url: p.url || p.uri }))).catch(() => []));
  // Bluesky's public.api host refuses searches without an account (403 since late 2026); api.bsky.app answers
  asks.push(getJSON(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent('"' + tp.label + '"')}&lang=${APP_LANG}&sort=latest&limit=40`).then(j => ((j && j.posts) || []).filter(p => { const l = p.record && p.record.langs; return (!l || !l.length || l.some(x => String(x).slice(0, 2) === APP_LANG)) &&
    !isAdultSocial({labels: [...(p.labels || []), ...((p.author && p.author.labels) || [])], text: [p.record && p.record.text, p.author && p.author.displayName, p.author && p.author.handle].join(" "), ids: [p.author && p.author.handle]}); }).map(p => ({
    id: "b:" + p.uri, who: (p.author && (p.author.displayName || p.author.handle) || "").slice(0, 40), handle: "@" + (p.author && p.author.handle || ""), where: "Bluesky",
    at: Date.parse(p.record && p.record.createdAt || p.indexedAt) || 0, text: String(p.record && p.record.text || "").replace(/\s+/g, " ").trim(),
    url: p.author && p.uri ? `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split("/").pop()}` : "" }))).catch(() => []));
  // "Live" means the last week: a quiet hashtag's newest posts can be months old
  const weekAgo = Date.now() - 7 * 86400000;
  const all = (await Promise.all(asks)).flat().filter(p => p.text && p.url && /^https:/.test(p.url) && p.at >= weekAgo && postIsEnglish(p.text));
  // Must actually mention the topic, and no near-copies
  const words = tp.label.toLowerCase().split(/\s+/), seen = new Set();
  const posts = all.filter(p => { const t = p.text.toLowerCase(), k = t.slice(0, 80); if (seen.has(k)) return false; seen.add(k); return words.every(w => t.includes(w)) || t.includes("#" + tag.toLowerCase()); })
    .sort((a, b) => b.at - a.at).slice(0, 40);
  liveCache.set(tp.key, {at: Date.now(), posts});
  return posts;
}
async function liveTalk(topic, box, head, followed, moreBar){
  const key = topic.key;
  box.append(el("p", "tp-none", "Looking on Mastodon and Bluesky…"));
  let posts = [];
  try{ posts = await fetchLive(topic); }catch{}
  if (!state.topic || state.topic.key !== key || !box.isConnected) return;   // moved on to another topic
  box.textContent = "";
  head.textContent = `Conversation (${followed + posts.length})`;
  if (!posts.length){ box.append(el("p", "tp-none", "No public posts about it in the last week.")); return; }
  box.append(el("h4", "tp-sub", `Live on Mastodon and Bluesky (${posts.length})`));
  const list = el("div", "tp-scroll"); list.tabIndex = 0; list.setAttribute("role", "region"); list.setAttribute("aria-label", "Public posts about " + topic.label);
  posts.forEach(p => {
    const a = el("a", "tp-item talk live"); a.href = p.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    const m = el("span", "tp-meta"); m.append(el("span", "tp-net", p.where), el("span", null, `${p.who} · ${ago(p.at)}`));
    const tx = tidyPost(p.text);
    a.append(m, el("span", "tp-t tp-post", tx.length > 280 ? tx.slice(0, 277) + "…" : tx));
    list.append(a);
  });
  box.append(list);
  if (posts.length > 5){
    list.classList.add("capped");
    requestAnimationFrame(() => { const r = list.children[5]; if (r) list.style.maxHeight = (r.offsetTop - list.firstChild.offsetTop) + "px"; });
    box.append(moreBar(list, posts.length - 5, "posts"));
  }
}
