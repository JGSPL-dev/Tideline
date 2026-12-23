// The fixed categories (INTERESTS) and sorting new sources into one (categorise).

// The fixed categories. New sources are sorted into one automatically (people can move them);
// the words are matched against the source's name and address (strongly) and its recent posts (weakly).
const INTERESTS = [
  ["News", "news headlines breaking reuters politics political election government minister parliament war police court"],
  ["Sport", "sport sports espn sky|sports bt|sport tnt|sports nfl nba nhl mlb cycling athletics olympics paralympics snooker darts swimming match"],
  ["Cricket", "cricket ashes test|match wisden ecb ipl t20 odi county|championship hundred wicket wickets batting bowler"],
  ["Rugby", "rugby six|nations premiership|rugby rugby|league super|league all|blacks springboks lions try scrum"],
  ["Tennis", "tennis wimbledon atp wta grand|slam us|open australian|open roland|garros djokovic alcaraz sinner"],
  ["Motorsport", "f1 formula|one formula|1 grand|prix motorsport motogp nascar indycar wec le|mans rally wrc verstappen hamilton norris ferrari mclaren paddock race racing"],
  ["Golf", "golf pga ryder|cup masters open|championship liv golfer birdie tour|pro"],
  ["Combat Sports", "boxing boxer ufc mma fight fighter fights knockout heavyweight bout bellator wrestling wrestler wwe aew raw smackdown wrestlemania njpw judo kickboxing muay|thai"],
  ["Football", "football soccer premier|league champions|league arsenal gunners chelsea liverpool united city spurs tottenham everton newcastle villa west|ham fc afc transfer goal striker midfielder manager fixture fixtures epl efl fa|cup arsenal|fc arseblog"],
  ["Tech", "tech technology verge wired gadgets gadget android apple iphone ipad mac google software hardware ai computing laptop smartphone app apps startup developer programming linux windows microsoft chip cpu gpu"],
  ["Gaming", "gaming games game gamer nintendo playstation ps5 xbox ign eurogamer retro steam switch console consoles rpg fps esports speedrun pokemon zelda mario analogue emulation n64 snes sega"],
  ["Science", "science space nasa physics chemistry biology veritasium nature research scientists study astronomy climate rocket universe planet"],
  ["Business", "business markets market economy ft bloomberg economics startup startups company companies earnings inflation ceo industry trade"],
  ["Finance", "finance financial money personal|finance investing investor invest stocks shares savings saving mortgage mortgages pension pensions isa crypto bitcoin budget budgeting debt credit tax"],
  ["Music", "music album albums band bands songs song pitchfork guitar gig gigs tour concert singer rapper vinyl spotify"],
  ["Film & TV", "film films movie movies tv television cinema netflix series trailer season streaming hbo disney marvel actor director box|office"],
  ["Literature & Arts", "books book literature literary fiction novel novels novelist poetry poems poet authors author writers reading art arts artist artists gallery galleries museum museums exhibition painting theatre theater stage opera ballet dance classical"],
  ["Food", "food recipes recipe cooking kitchen chef baking bake restaurant eat dinner dessert"],
  ["Cars", "cars car motoring auto autos ev electric|car top|gear drive driving vehicle tesla porsche bmw"],
  ["Comedy", "comedy funny humour humor sketch comedians comedian standup stand-up jokes"],
  ["Health & Fitness", "health fitness workout gym running runner nutrition diet wellbeing wellness yoga marathon"],
  ["Travel", "travel trip trips holiday holidays flights airline hotel destination tourism backpacking"],
  ["Lifestyle", "lifestyle life tips hobbies"],
  ["Fashion & Beauty", "fashion style beauty makeup skincare outfit outfits vogue clothing wardrobe hair"],
  ["Home & Garden", "home homes interiors interior decor garden gardens gardening gardener gardeners diy renovation plants house"],
  ["Shopping", "shopping shop shops deals bargains sale second-hand secondhand preloved pre-loved listings marketplace cash|converters"],
  ["Parenting & Family", "parenting parents parent mumsnet mum mums dad dads family kids children baby babies toddler pregnancy"]
];
const BROAD = new Set(["Sport", "Lifestyle", "Business"]);
const FAMILY = {Sport: ["Football", "Cricket", "Rugby", "Tennis", "Motorsport", "Golf", "Combat Sports"], Lifestyle: ["Fashion & Beauty", "Home & Garden", "Parenting & Family", "Food", "Travel", "Health & Fitness"], Business: ["Finance"]};
const CAT_WORDS = INTERESTS.map(([name, words]) => [name, words.split(/\s+/).map(w => w.replace(/\|/g, " "))]);
// Pick a category for a source; null when there's no clear winner
// A feed from our directory: its first tag names its category ("cricket sport" → Cricket, "news uk" → News)
const TAG_CAT = {games: "Gaming", game: "Gaming", film: "Film & TV", tv: "Film & TV", f1: "Motorsport", boxing: "Combat Sports", mma: "Combat Sports",
  wrestling: "Combat Sports", health: "Health & Fitness", fitness: "Health & Fitness", running: "Health & Fitness", fashion: "Fashion & Beauty",
  beauty: "Fashion & Beauty", home: "Home & Garden", garden: "Home & Garden", gardening: "Home & Garden", parenting: "Parenting & Family",
  family: "Parenting & Family", books: "Literature & Arts", art: "Literature & Arts", arts: "Literature & Arts", theatre: "Literature & Arts",
  culture: "Literature & Arts", literature: "Literature & Arts", nfl: "Sport", nba: "Sport", cycling: "Sport", athletics: "Sport", horse: "Sport"};
function tagCategory(tags){
  const w = (tags || "").trim().split(/\s+/)[0].toLowerCase(); if (!w) return null;
  return TAG_CAT[w] || (INTERESTS.find(([n]) => n.toLowerCase() === w || n.toLowerCase().split(/\s+/)[0] === w) || [])[0] || null;
}
function categorise(feed, items){
  const dirE = DIRECTORY.find(([, u]) => u === feed.url);
  if (dirE){ const c = tagCategory(dirE[2]); if (c) return c; }
  const strong = " " + [feed.title, (feed.url || "").replace(/[\/._?=&-]+/g, " ").replace(/\b(https?|www|com|co|uk|org|net|io|feeds?|rss|xml|atom|index)\b/gi, " "),
    ...DIRECTORY.filter(([, u]) => u === feed.url).map(([, , tags]) => tags)].join(" ").toLowerCase() + " ";
  const weak = " " + (items || []).slice(0, 25).map(i => (i.title || "") + " " + (i.summary || "").slice(0, 160)).join(" ").toLowerCase().replace(/[^a-z0-9&+ -]+/g, " ") + " ";
  const has = (hay, w) => { let n = 0, i = 0; const k = " " + w + " "; while ((i = hay.indexOf(k, i)) >= 0 && n < 3){ n++; i += k.length - 1; } return n; };
  const strongHay = strong.replace(/[^a-z0-9&+ -]+/g, " ");
  // Our own tags for a directory feed say what it's about: they decide ties like "The Guardian – Cricket" (guardian = News, cricket = Cricket)
  const tagHay = " " + DIRECTORY.filter(([, u]) => u === feed.url).map(([, , tags]) => tags).join(" ").toLowerCase() + " ";
  // Broad categories count for less, so "BBC Sport – Cricket" goes to Cricket rather than Sport
  const scores = CAT_WORDS.map(([name, words]) => [name, words.reduce((sc, w) => sc + (has(strongHay, w) ? 4 : 0) + (has(tagHay, w) ? 3 : 0) + has(weak, w), 0) * (BROAD.has(name) ? 0.6 : 1)]).sort((a, b) => b[1] - a[1]);
  // A clear specific match beats its broad family (Sky Sports Golf → Golf, not Sport)
  let pick = scores;
  if (BROAD.has(scores[0][0])){
    const kids = scores.filter(([n, sc]) => (FAMILY[scores[0][0]] || []).includes(n) && sc >= 2.4);
    if (kids.length) pick = [kids[0], ...scores.filter(x => x !== kids[0] && x[0] !== scores[0][0])];
  }
  const [best] = pick, fam = Object.keys(FAMILY).find(k => FAMILY[k].includes(best[0]));
  const rival = pick.slice(1).find(x => x[0] !== fam) || [null, 0];
  return best[1] >= 2.4 && best[1] >= rival[1] * 1.4 ? best[0] : null;
}
