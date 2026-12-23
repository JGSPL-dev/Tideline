// Reddit (dropped since its feeds ended in November 2026): telling existing Reddit sources apart and stopping them.

// Reddit: read both the main list (which feed services already know) and the "new" list, and combine them
function redditVariants(url){
  const m = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/r\/(\w+)/i);
  return m ? [`https://www.reddit.com/r/${m[1]}/.rss`, `https://www.reddit.com/r/${m[1]}/new/.rss`] : null;
}
// Reddit: its RSS is often refused to cloud servers (including our service), but its
// JSON listing answers this device directly. Same posts and links as the RSS, newest first.
function redditJsonUrl(url){
  const sub = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/r\/(\w+)/i);
  if (sub) return `https://www.reddit.com/r/${sub[1]}/new.json?limit=50&raw_json=1`;
  const usr = (url || "").match(/^https:\/\/(?:www\.|old\.)?reddit\.com\/(?:u|user)\/([\w-]+)/i);
  if (usr) return `https://www.reddit.com/user/${usr[1]}/submitted.json?limit=50&raw_json=1`;
  return null;
}
async function fetchViaRedditJson(url, feed){
  const api = redditJsonUrl(url); if (!api) throw new Error("Not a Reddit address");
  let j;
  try{
    const r = await fetchWithTimeout(api, 10000);
    if (!r.ok) throw new Error("Reddit answered with error " + r.status);
    j = await r.json();
  }catch(e){
    if (!serviceBase()) throw friendlyNetErr(e);
    j = JSON.parse(await viaService("/json", {url: api}, 14000));
  }
  const kids = j && j.data && j.data.children;
  if (!Array.isArray(kids)) throw new Error("Reddit sent no posts");
  const posts = kids.map(c => c.data).filter(d => d && d.permalink);
  const items = posts.map(d => {
    const prev = d.preview && d.preview.images && d.preview.images[0];
    const img = (prev && prev.source && prev.source.url) || (/^https?:/.test(d.thumbnail || "") ? d.thumbnail : "");
    return makeItem(feed, {
      title: d.title || "", link: "https://www.reddit.com" + d.permalink,
      date: (d.created_utc || 0) * 1000,
      summary: (d.selftext || "").replace(/\s+/g, " ").trim() || (d.domain && !/^self\./.test(d.domain) ? "Link to " + d.domain : ""),
      image: img
    });
  }).sort((a, b) => b.date - a.date);
  const name = posts[0] && (posts[0].subreddit_name_prefixed || (posts[0].author && "u/" + posts[0].author));
  return {title: name || "", items};
}
// Reddit ends its RSS feeds on 13 Nov 2026 (and its public API by March 2027). Once Reddit sources start failing after
// that date, all of them are paused together with one plain message instead of each one being flagged a day later.
const REDDIT_END = Date.UTC(2026, 10, 13);
const isRedditFeed = f => /(^|\.)reddit\.com\//.test(String(f.url).replace(/^https?:\/\//, ""));
const redditGone = () => true;   // Reddit dropped (22 Nov 2026): its feeds ended on 13 Nov
const REDDIT_NO = "Reddit no longer offers feeds, so YourFeed can't follow it";
function noteRedditFailure(f){
  if (Date.now() < REDDIT_END || redditGone()) return;
  f.redditFail = Date.now();
  const rs = state.feeds.filter(isRedditFeed), failing = rs.filter(g => g.redditFail && Date.now() - g.redditFail < 86400000);
  if (failing.length >= Math.min(2, rs.length)){ store.set("yf.redditGone", Date.now()); renderStatus(); renderAttention(); }
}
