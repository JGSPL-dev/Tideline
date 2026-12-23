/* ---------- trending: subjects several of your sources are talking about ---------- */
// Worked out on the phone from the headlines already here (nothing is sent anywhere). Names and subjects are the
// capitalised words and pairs in headlines ("Rachel Reeves", "Premier League", "NHS"); one counts as trending when
// different publishers mention it in the last two days. Related subjects that keep turning up in the same stories
// ("Rachel Reeves" + "Budget") become one topic.
const TREND_HOURS = 48;
const TREND_PART_SKIP = new Set(("monday tuesday wednesday thursday friday saturday sunday january february march april may june july august " +
  "september october november december league cup city united town club fc day night week weekend show live news game games world " +
  "final finals series season awards party house street road park festival").split(" "));
const TREND_STOP = new Set((
  "the a an of to in and for on is are was were with at by from as after how why what who whom when where which while new over into out up down about it its it's this that these those be been being has have had will would can could should may might must says said say tells told not no yes more most than his her their our your my we you they he she i me him them us after before just only also all any some every each other another first last next best top big little old young good great bad worst latest live watch video videos photos photo pictures gallery listen podcast episode ep part series season review reviews preview analysis opinion comment column explainer interview exclusive breaking update updates news report reports today tonight yesterday tomorrow week weekend month year years day days time times now here there home way back still even again ever never always plus vs v via full official new one two three four five six seven eight nine ten million billion per cent percent monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec morning evening night afternoon man woman men women people boy girl family uk us mr mrs ms dr sir lord lady st how-to guide tips things ways reasons why don't can't won't isn't i'm you're we're they're get gets got make makes made take takes took give gives gave go goes going come comes see sees know want look looks find finds call calls set sets win wins won lose loses lost beat beats hit hits back backs face faces join joins leave leaves sign signs open opens close closes help helps show shows reveal reveals reveals claim claims warn warns urge urges deal deals plan plans move moves bid bids ban bans row rows boost boosts cut cuts hike hikes rise rises fall falls star stars fans fan club clubs team teams game games match matches player players coach boss league cup final finals goal goals score scores result results line-up lineup transfer transfers rumours rumour latest story stories world global national local city country state government police court health school"
).split(" "));
// Shopping words that headlines capitalise but that are never the subject
["massive", "huge", "epic", "insane", "biggest", "dont", "cant", "wont", "its", "heres", "whats", "thats", "everything", "official", "exclusive", "breaking", "update", "latest", "review", "guide", "explained", "watch", "live", "off", "sale", "sales", "deal", "deals", "save", "saving", "savings", "price", "prices", "discount", "discounts", "offer", "offers", "cheap", "cheapest", "bargain", "bargains", "now", "free"].forEach(w => TREND_STOP.add(w));
const trendNorm = w => w.toLowerCase().replace(/[’']s$/, "").replace(/[’'.]/g, "");
function trendTokens(it){
  let t = String(it.title || "");
  if (isGNItem(it) && !isGNSiteFeed(feedById(it.feedId))) t = t.replace(/\s+[-–—|]\s+[^-–—|]{2,60}$/, "");   // " - Publisher" on Google News topics (site feeds lose it when read)
  t = t.replace(/^(watch|live|listen|video|breaking|exclusive|podcast|opinion|analysis|review)\s*[:|–-]\s*/i, "");
  // Punctuation between words ends a name: "Friday Night Football: Arsenal top" has no "Football Arsenal".
  // The "&&" marker stays in the word list (never a word itself) so side-by-side pairs can't cross it.
  t = t.replace(/\s*[:;,|!?–—(){}\[\]"“”]+\s*|\s+-\s+/g, " && ");
  return t.split(/[^\p{L}\p{N}’'.&-]+/u).map(w => w.replace(/^[-.’']+|[-.’']+$/g, "")).filter(Boolean);
}
const isCap = w => /^\p{Lu}/u.test(w);
// Common first names: never a trend on their own ("Scott" could be anyone); they only count as part of a full name
const FIRST_NAMES = new Set("aaron adam adrian aidan alan albert alex alexander alfie alfred ali alice alison amanda amber amelia amy andrea andrew andy angela ann anna anne annie anthony archie arthur ashley barbara barry ben benjamin beth billy bob bobby brad brandon brian bruce callum calvin cameron carl carlos caroline carol catherine charles charlie charlotte chloe chris christian christine christopher claire colin connor craig dan daniel danny dave david dean debbie declan dennis derek diana diane dominic donald donna doug douglas dylan ed eddie edward eleanor elizabeth ella ellie emily emma eric erin ethan eva evan evie frank fred freddie freya gary gavin george georgia gordon grace graham greg harry harvey hannah heather helen henry holly ian isaac isabella isla jack jackie jacob jake james jamie jane janet jason jay jean jeff jennifer jenny jeremy jess jessica jim jimmy jo joan joe joel john johnny jon jonathan jordan joseph josh joshua julia julie justin karen kate katherine katie keith kelly ken kevin kim kieran kyle laura lauren lee leo leon lewis liam lily linda lisa logan louis louise lucas lucy luke maria mark martin mary matt matthew max megan mel michael michelle mike mohammed molly nathan neil nicholas nick nicola noah oliver olivia oscar owen pat patrick paul peter phil philip rachel rebecca richard rob robert robbie ron rose ross ruby ryan sam samuel sandra sarah scott sean sebastian simon sophie stephen steve steven stuart sue susan theo thomas tim timothy toby tom tommy tony tyler victoria will william zoe".split(" "));
// A tag as a trend key, written the way headline words are ("Rachel Reeves" → "rachel reeves")
const tagKey = g => String(g).split(/[^\p{L}\p{N}’'.&-]+/u).map(w => trendNorm(w.replace(/^[-.’']+|[-.’']+$/g, ""))).filter(Boolean).join(" ");
const isAcronym = w => /^\p{Lu}[\p{Lu}\d&.]{1,5}$/u.test(w) && /\p{Lu}.*\p{Lu}/u.test(w);
// Which source a story counts for: one publisher for all of a site's section feeds; each channel or account on its own
function trendPub(f){
  if (!f) return "";
  if (/news\.google\.com/.test(f.url) && newsQuery(f.url) && !newsQuery(f.url).site) return "gnt:" + f.id;
  if (/youtube\.com|reddit\.com|bsky|mastodon|\/@|lemmy|peertube/i.test(f.url) || f.kind === "social" || f.audio) return "f:" + f.id;
  try{ return "s:" + siteOf(f.url).split("/")[0]; }catch{ return "f:" + f.id; }
}
function trendTopics(){
  const now = Date.now(), cut = now - TREND_HOURS * 3600000;
  const m = trendTopics.memo;
  if (m && m.items === state.items && m.n === state.items.length && now - m.at < 10 * 60000) return m.topics;
  // The last 48 h is what's being talked about now; the five days before are each subject's usual level, so
  // names that are in the news every day ("Premier League", "Trump") only trend when they're mentioned more
  // than usual (the spike), and new names jump straight up. Stories are kept 7 days, so this works from day one.
  const DAY = 86400000, baseFrom = now - 7 * DAY;
  const items = state.items.filter(i => (i.date || i.seen || 0) >= baseFrom && i.title);
  const isOld = it => (it.date || it.seen || 0) < cut;
  // Words seen capitalised in the middle of an ordinary headline are names; title-case headlines and
  // first words only count when the same word is a name elsewhere (so "Perfect Roast Potatoes" adds nothing)
  const proper = new Set();
  const toks = new Map(), tcase = new Set();
  items.forEach(it => {
    const w = trendTokens(it); toks.set(it.id, w);
    const long = w.filter(x => x.length > 3);
    const titleCase = long.length >= 3 && long.filter(isCap).length / long.length > 0.7;
    if (titleCase) tcase.add(it.id);
    if (!titleCase) w.forEach((x, i) => { if (i > 0 && isCap(x) && !TREND_STOP.has(trendNorm(x))) proper.add(trendNorm(x)); });
    // A capital inside the word marks a name wherever it stands, even first or in title case ("Yooka-Laylee",
    // "McLaren", "PlayStation": 26 Nov 2026, "Yooka-Laylee" always led its headlines so never counted)
    w.forEach(x => { if (/^\p{Lu}\p{Ll}*[-’']?\p{Ll}*\p{Lu}\p{Ll}/u.test(x) && !TREND_STOP.has(trendNorm(x))) proper.add(trendNorm(x)); });
  });
  const terms = new Map();   // key → {key, shows: Map(display → n), ids: Set, pubs: Set, newest}
  const note = (key, display, it, pub) => {
    let t = terms.get(key);
    if (!t){ t = {key, shows: new Map(), ids: new Set(), pubs: new Set(), base: new Set(), newest: 0, recent: 0}; terms.set(key, t); }
    // Older stories only count toward the usual level: publishers per day
    if (isOld(it)){ t.base.add(Math.floor((it.date || it.seen || 0) / DAY) + "|" + pub); return t; }
    t.shows.set(display, (t.shows.get(display) || 0) + 1);
    if (!t.ids.has(it.id)){ t.ids.add(it.id); if ((it.date || 0) > now - 12 * 3600000) t.recent++; }
    t.pubs.add(pub); t.newest = Math.max(t.newest, it.date || it.seen || 0);
    return t;
  };
  items.forEach(it => {
    const f = feedById(it.feedId), pub = trendPub(f); if (!pub) return;
    const own = trendNorm(String(f && f.title || ""));
    const w = toks.get(it.id);
    const word = x => { const k = trendNorm(x); return k.length < 2 || /^\d+$/.test(k) || TREND_STOP.has(k) || EN_WORDS.has(k) ? null : k; };
    const ok = w.map(x => {
      const k = word(x); if (!k) return null;
      if (isAcronym(x)) return k;
      if (!isCap(x) || k.length < 3) return null;
      return proper.has(k) ? k : null;
    });
    // Pairs: two capitalised words side by side make a name even when one is an everyday word on its own
    // ("Black Friday", "Premier League", "Storm Claudia"). Not two everyday words ("Best Deals"), and in
    // title-case headlines only when both are names seen elsewhere (or a first name + a name): capitals there prove
    // nothing ("Man Utd Draw Against Sporting", "Alisson Assists Isak For Liverpool's…", 26 Nov 2026).
    const capw = w.map(x => { const k = trendNorm(x); return isCap(x) && k.length >= 3 && !EN_WORDS.has(k) && !/^\d+$/.test(k) ? k : null; });
    // Title-case headlines count too ("Best Black Friday Deals"), but a pair only trends if it is also written
    // capitalised inside an ordinary sentence-case headline somewhere (so "Best Deals" never does)
    const pairAt = i => capw[i] && capw[i + 1] && !(TREND_STOP.has(capw[i]) && TREND_STOP.has(capw[i + 1]));
    const seen = new Set();
    w.forEach((x, i) => {
      const k = ok[i];
      if (k && !own.includes(k) && !seen.has(k)){ seen.add(k); note(k, x.replace(/[’']s$/, ""), it, pub); }
      if (pairAt(i)){ const kk = capw[i] + " " + capw[i + 1]; if (!own.includes(kk) && !seen.has(kk)){ seen.add(kk); note(kk, x + " " + w[i + 1].replace(/[’']s$/, ""), it, pub); if (!tcase.has(it.id) || (ok[i] && ok[i + 1]) || (FIRST_NAMES.has(capw[i]) && ok[i + 1])) terms.get(kk).named = true; } }
    });
    // The publisher's own tags are names it chose itself: they count like headline names, and mark a headline
    // name as confirmed ("Rachel Reeves" tagged by the Guardian and found in a BBC headline)
    (it.tags || []).forEach(g => {
      const k = tagKey(g); if (!k || own.includes(k) || seen.has(k)) return;
      seen.add(k); const t = note(k, g, it, pub); t.tagged = true; t.named = true;
    });
  });
  // Trending: mentioned by 3+ different publishers (2 for someone following only a few)
  const pubCount = new Set(state.feeds.map(trendPub)).size;
  const need = pubCount < 15 ? 2 : 3;
  // Usual level: publishers per day over the days before the last 48 h that we have stories for (up to 5)
  const oldest = items.reduce((m, i) => Math.min(m, i.date || i.seen || now), now);
  const cover = Math.max(0, Math.min(5, Math.floor((cut - oldest) / DAY)));
  let list = [...terms.values()].filter(t => t.pubs.size >= need && (t.key.includes(" ") ? t.named : !TREND_PART_SKIP.has(t.key)));
  list.forEach(t => {
    t.usual = cover ? t.base.size / cover : 0;
    t.spike = (t.pubs.size / 2 + 0.5) / (t.usual + 0.5);
  });
  // With two or more days to compare against, something mentioned about as much as usual isn't trending
  if (cover >= 2) list = list.filter(t => t.spike >= 1.3);
  list.forEach(t => {
    t.score = (t.pubs.size * 3 + t.ids.size + t.recent + (t.tagged ? 2 : 0)) * Math.min(4, Math.max(0.5, t.spike));
    t.label = [...t.shows].sort((a, b) => b[1] - a[1])[0][0];
  });
  // A name's pair is the label over its single words when it covers most of their stories ("Rachel Reeves", not
  // "Reeves"); the single word still joins the topic, bringing stories that only say "Reeves"
  const pairs = list.filter(t => t.key.includes(" "));
  // People: a single word needs to be a surname that belongs to one person. A common first name on its own is
  // dropped; a surname used by several different people in the headlines ("Ridley Scott", "Lee Scott") is too
  // ambiguous; a surname that mostly comes with one first name is labelled with the full name ("Reeves" → Rachel Reeves)
  const mentions = t => t.ids.size + t.base.size;
  list = list.filter(t => {
    if (t.key.includes(" ")) return true;
    if (FIRST_NAMES.has(t.key)) return false;
    // Different first names in front of it make a surname ambiguous ("Kamala Harris" / "Calvin Harris"); only a real
    // first name (or a name in its own right) can become the label: "Assists Isak" isn't Isak's full name (26 Nov 2026)
    const first = p => p.key.split(" ")[0];
    const full = [...terms.values()].filter(p => p.named && p.key.split(" ").length === 2 && p.key.endsWith(" " + t.key) && mentions(p) && !TREND_STOP.has(first(p)) && !EN_WORDS.has(first(p)));
    if (!full.length) return true;
    const total = full.reduce((n, p) => n + mentions(p), 0), top = full.sort((a, b) => mentions(b) - mentions(a))[0];
    if (full.length > 1 && mentions(top) < total * 0.7) return false;
    if (!pairs.includes(top) && top.shows.size && (FIRST_NAMES.has(first(top)) || proper.has(first(top)))){ t.label = [...top.shows].sort((a, b) => b[1] - a[1])[0][0]; t.fullName = top.key; }
    return true;
  });
  list.forEach(t => {
    if (t.key.includes(" ")) return;
    // …except everyday parts of a name: "Friday" in "Black Friday" or "League" in "Premier League" would pull in
    // every Friday-night football story
    if (TREND_PART_SKIP.has(t.key)) return;
    // A person's surname belongs to the full name ("Reeves" → Rachel Reeves). Anything else only if most of its
    // own stories are about the pair ("Claudia" → Storm Claudia, but not "London" → MCM London: that test was
    // the wrong way round and pulled every London headline into "MCM London", 25 Nov 2026)
    const p = pairs.find(p => {
      const w = p.key.split(" "); if (!w.includes(t.key)) return false;
      if (FIRST_NAMES.has(w[0]) && w[w.length - 1] === t.key) return true;
      return [...t.ids].filter(id => p.ids.has(id)).length >= t.ids.size * 0.6;
    });
    if (p){ t.inside = p; t.score = Math.min(t.score, p.score - 0.01); }
  });
  list.sort((a, b) => b.score - a.score);
  // Subjects that keep appearing in the same stories become one topic
  const topics = [];
  list.forEach(t => {
    const home = topics.find(tp => [...t.ids].filter(id => tp.ids.has(id)).length >= t.ids.size * 0.5);
    if (home){ home.terms.push(t); t.ids.forEach(id => home.ids.add(id)); t.pubs.forEach(p => home.pubs.add(p)); home.newest = Math.max(home.newest, t.newest); }
    else if (topics.length < 12) topics.push({key: t.key, label: t.label, terms: [t], ids: new Set(t.ids), pubs: new Set(t.pubs), newest: t.newest, score: t.score, spike: t.spike, usual: t.usual, cover});
  });
  // A topic is named after the subject that appears in most of its stories, not just the highest-scoring one
  // ("Yooka-Laylee" over "Impossible Lair"); ties keep the score order. The chosen one leads (its phrase picks
  // the topic page's stories below).
  topics.forEach(tp => {
    const cand = tp.terms.filter(t => !t.inside);
    const inTopic = t => [...t.ids].filter(id => tp.ids.has(id)).length;
    const best = cand.reduce((b, t) => (inTopic(t) > inTopic(b) ? t : b), cand[0] || tp.terms[0]);
    if (best !== tp.terms[0]){ tp.terms = [best, ...tp.terms.filter(t => t !== best)]; tp.key = best.key; tp.label = best.label; }
  });
  // "Also:" leaves out pieces of the same name ("Race Blue" from "Wave Race Blue Storm"): a related subject that
  // shares a word with the topic or with one already listed
  topics.forEach(tp => {
    const used = new Set(tp.label.toLowerCase().split(/\s+/)); tp.related = [];
    tp.terms.slice(1).filter(t => !t.inside).forEach(t => {
      const ws = t.label.toLowerCase().split(/\s+/);
      if (tp.related.length >= 3 || ws.some(w => used.has(w))) return;
      ws.forEach(w => used.add(w)); tp.related.push(t.label);
    });
  });
  // What belongs to a topic: every story of the last week whose headline names it ("Black Friday", or for a
  // person "Rachel Reeves" or just "Reeves"), so it agrees with FIND WORDS. Related subjects that were merged in
  // are shown as "Also: …" but don't bring their own stories (that's how unrelated football videos got in).
  const weekCut = now - 7 * 86400000;
  const recentAll = state.items.filter(i => (i.date || i.seen || 0) >= weekCut && i.title);
  topics.forEach(tp => {
    // A name's last word counts on its own ("Reeves" for "Rachel Reeves"); its first word never does
    // ("Black" would bring in Sunderland's "Black Cats")
    // Only for people: "Race" alone isn't Wave Race and "London" alone isn't MCM London (25 Nov 2026)
    const main = tp.terms[0], mw = main.key.split(" "), last = mw[mw.length - 1];
    const person = mw.length === 2 && FIRST_NAMES.has(mw[0]);
    const phrases = [main.key, ...(person ? tp.terms.filter(t => t.inside === main && t.key === last).map(t => t.key) : [])];
    const esc = x => x.split(" ").map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]+");
    const re = new RegExp("(^|[^\\p{L}\\p{N}])(" + phrases.map(esc).join("|") + ")(?=$|[^\\p{L}\\p{N}])", "iu");
    const ids = new Set(), pubs = new Set(); let newest = 0;
    recentAll.forEach(it => {
      const t = trendTokens(it).map(trendNorm).join(" ");
      if (!re.test(t) && !(it.tags || []).some(g => tagKey(g) === main.key)) return;
      ids.add(it.id); pubs.add(trendPub(feedById(it.feedId))); newest = Math.max(newest, it.date || it.seen || 0);
    });
    if (ids.size){ tp.ids = ids; tp.pubs = pubs; tp.newest = newest; }
  });
  trendTopics.memo = {items: state.items, n: state.items.length, at: now, topics};
  return topics;
}
// Why it's trending, for the stats line: new this week, or how far above its usual level
function trendWhy(tp){
  if (!tp || !tp.cover || tp.cover < 2 || !tp.spike) return "";
  if (tp.usual < 0.2) return " · new this week";
  return tp.spike >= 1.5 ? ` · ${tp.spike >= 10 ? Math.round(tp.spike) : tp.spike.toFixed(1).replace(/\.0$/, "")}× its usual` : " · above its usual";
}
// The topic being looked at (not kept between visits: trends move on)
state.topic = null;
function openTopic(tp){
  state.topic = {key: tp.key, label: tp.label};
  view.type = "all"; view.source = "all"; view.saved = false; saveView(); state.shown = PAGE;
  renderChips(); renderStatus(); renderList(); renderFilterBar(); scrollFeedTop();
}
function closeTopic(){ state.topic = null; state.shown = PAGE; renderChips(); renderList(); renderFilterBar(); scrollFeedTop(); }
function currentTopic(){
  if (!state.topic) return null;
  return trendTopics().find(t => t.key === state.topic.key) || trendTopics.last && trendTopics.last.key === state.topic.key && trendTopics.last || null;
}
// "Trending in your feeds": a row of topics above Everything
function trendStrip(){
  if (!store.get("yf.trending", true) || view.saved || view.source !== "all" || view.type !== "all" || state.topic) return null;
  const topics = trendTopics().slice(0, 10);
  if (!topics.length) return null;
  const sec = el("section", "trendstrip"); sec.setAttribute("aria-label", "Trending in your feeds");
  sec.append(el("h3", null, "Trending in your feeds"));
  const row = el("div", "trow");
  topics.forEach(tp => {
    const b = el("button", "tchip"); b.type = "button";
    b.append(el("b", null, tp.label), el("span", null, `${tp.pubs.size} sources`));
    b.setAttribute("aria-label", `${tp.label}: ${tp.ids.size} stories from ${tp.pubs.size} sources`);
    b.onclick = () => { trendTopics.last = tp; openTopic(tp); };
    row.append(b);
  });
  sec.append(row); return sec;
}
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
// New = not seen yet: never on screen long enough to read the headline, and never tapped
const isNew = i => !state.looked.has(i.id) && !state.read.has(i.id);
// Nov 2026: "new" changed from "arrived since you last pressed Refresh" to "not seen yet". Seen tracking starts now:
// only stories you've tapped count as seen to begin with (a first try marked everything older than the last refresh,
// which made Hide seen hide the whole feed)
// Hide seen uses a snapshot, taken when you change the filter, refresh or come back, so cards never vanish under your thumb
state.lookSnap = new Set(state.looked);
const snapLooked = () => { state.lookSnap = new Set(state.looked); };
// A card counts as seen once it's mostly on screen (or fills half the screen) for two seconds
const LOOK_MS = 2000;
let lookSave = 0;
const lookTimers = new Map();
function markLooked(id){
  if (!id || state.looked.has(id)) return;
  state.looked.add(id);
  clearTimeout(lookSave);
  lookSave = setTimeout(() => {
    store.set("yf.looked", [...state.looked].slice(-6000));
    renderChips(); renderStatus && renderStatus();
    if (dlg.open && !$("#panelFeeds").hidden && !editingId) renderFeedList();
  }, 1500);
}
const lookObs = "IntersectionObserver" in window ? new IntersectionObserver(entries => entries.forEach(e => {
  const card = e.target, id = card.dataset.id;
  const vh = (e.rootBounds && e.rootBounds.height) || innerHeight;
  const ok = e.isIntersecting && (e.intersectionRatio >= 0.6 || e.intersectionRect.height >= vh * 0.5) && !document.hidden;
  if (ok && !lookTimers.has(card) && !state.looked.has(id)) lookTimers.set(card, setTimeout(() => { lookTimers.delete(card); markLooked(id); lookObs.unobserve(card); }, LOOK_MS));
  else if (!ok && lookTimers.has(card)){ clearTimeout(lookTimers.get(card)); lookTimers.delete(card); }
}), {threshold: [0, 0.25, 0.5, 0.6, 0.75, 1]}) : null;
function watchLook(card){ if (lookObs && card.dataset.id && !state.looked.has(card.dataset.id) && !view.saved) lookObs.observe(card); }
// Coming back to the app after a while: drop what you saw last time from Hide seen
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden){ hiddenAt = Date.now(); lookTimers.forEach(t => clearTimeout(t)); lookTimers.clear(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 10 * 60000 && view.unread){ snapLooked(); state.shown = PAGE; renderList(); renderChips(); }
});

