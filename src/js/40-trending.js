// Trending in your feeds, worked out on the phone: names and subjects from the last 48 hours against their usual
// level, and the row of topic chips.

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
