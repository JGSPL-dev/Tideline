// The adult content filter for social sources (Bluesky, Mastodon, Lemmy, PeerTube): labels, words and the block list.

// Social search results, live posts and posts from social feeds (Bluesky, Mastodon, Lemmy, PeerTube) are checked
// against: the platforms' own adult labels and flags, clearly sexual words, and the block list (servers and accounts:
// built-in, plus the service's /blocklist fetched once a day). Websites, YouTube and podcasts aren't filtered.
// Clearly sexual words and phrases only. Identity words (gay, lesbian, bi, trans, queer) never count on their own;
// "twink" only next to movies/videos/pics. Whole words, so "Cumbria", "Essex", "Scunthorpe", "The Kinks", "Ford
// Escort", "Pussy Riot", "blue tits" and "The Naked Chef" are fine (tested: tests/browser/test_adult.py).
const ADULT_WORDS = /(?:^|[^\p{L}\p{N}])(porn\p{L}*|pr0n|xxx+|nsfw|onlyfans|only\s?fans|fansly|hentai|nudes?|nudity|nudist\p{L}*|fetish\p{L}*|bdsm|camgirls?|cam\s?models?|sex\s?work(?:er|ers|ing)?|erotic\p{L}*|erotica|lewd|horny|milfs?|dilfs?|cumshots?|dick\s?pics?|boobs?|titties|lolicon|shotacon|yiff\p{L}*|rule\s?34|r18|twinks?\s+(?:movies?|videos?|vids|pics|photos|porn|sex)|(?:gay|lesbian|bi)\s+(?:porn|sex\s?videos?|xxx))(?=$|[^\p{L}\p{N}])/iu;
const ADULT_AGE = /(?:^|\s)18\s?\+(?:\s|$|[^\p{L}\p{N}])|\b(?:adults?\s+only|over\s?18s?\s+only|minors?\s+(?:dni|do\s+not\s+interact))\b/iu;
const adultText = t => !!t && (ADULT_WORDS.test(t) || ADULT_AGE.test(t));
const ADULT_LABELS = new Set(["porn", "sexual", "nudity", "graphic-media", "gore", "sexual-figurative"]);
const BLOCK_SERVERS = ["baraag.net", "pawoo.net"];
function loadBlockList(){
  if (!serviceBase() || Date.now() - store.get("yf.blocklistAt", 0) < 86400000) return;
  viaService("/blocklist", {}, 15000).then(t => { const j = JSON.parse(t);
    store.set("yf.blocklist", {servers: (j.servers || []).slice(0, 5000), accounts: (j.accounts || []).slice(0, 5000)}); store.set("yf.blocklistAt", Date.now()); }).catch(() => {});
}
// Is any of these addresses or handles ("https://server/@name", "@name@server", "name.bsky.social") on the block list?
function isBlocked(...xs){
  const b = store.get("yf.blocklist", {}), servers = [...BLOCK_SERVERS, ...(b.servers || [])], accounts = new Set(b.accounts || []);
  return xs.filter(Boolean).some(x => {
    x = String(x).toLowerCase();
    const acct = x.match(/@?([\w.-]+)@([\w-]+(?:\.[\w-]+)+)/), at = x.match(/^https?:\/\/([^/]+)\/@([\w.-]+)/);
    let host = ""; try{ host = /^https?:/.test(x) ? new URL(x).hostname : acct ? acct[2] : x; }catch{}
    if (acct && accounts.has(acct[1] + "@" + acct[2])) return true;
    if (at && accounts.has(at[2] + "@" + at[1])) return true;
    return !!host && servers.some(sv => host === sv || host.endsWith("." + sv));
  });
}
const isAdultSocial = ({labels, nsfw, text, ids = []}) => !!nsfw || (labels || []).some(l => ADULT_LABELS.has(String(l && l.val || l))) || adultText(text) || isBlocked(...ids);
const isSocialFeed = f => platformOf(f) === "Social" || /\/feeds\/videos\.xml\?videoChannelName=/.test(f.url || "");
