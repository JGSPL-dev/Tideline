// Spotting private (paid) feed links (isPrivateUrl, isPrivateFeed) and blanking them in reports (redactUrl). Private
// links are read only from the phone, never through the service without consent.

// Ask the YourFeed service. Errors come back as {error} with a plain-English reason.
/* private (paid) feeds
   Patreon, Supercast, Substack and the like give each subscriber a personal feed address with an access code in it.
   Those addresses never leave the phone: no YourFeed service, no reports, no export unless asked. */
const PUBLIC_CODES = /(^|\.)(news\.google\.com|youtube\.com|reddit\.com|bsky\.app)$/i;
// The same rules run in the service
// The same rules run in the service (service/worker.js looksPrivate) as a second line: keep the two in step.
const PRIVATE_HOSTS = /(^|\.)(patreon\.com|supercast\.(com|tech)|supportingcast\.fm|memberful\.com|glow\.fm|substack\.com|plus\.acast\.com|hello-audio\.com|passport\.online|private\.)/i;
const SECRET_WORDS = new Set(["token", "auth", "key", "apikey", "secret", "sig", "signature", "pass", "password", "passwd", "pwd", "private", "session", "sid", "uid", "user", "member", "access", "hash", "code", "credential"]);
// A parameter whose name says it's a key: "rss_token", "feedAuth", "api-key"… (but not "keyword")
const secretName = k => /token|secret|passw|auth|credential/i.test(k) || k.toLowerCase().split(/[^a-z]+/).some(w => SECRET_WORDS.has(w));
// A random-looking code: a UUID, or a long run of letters and digits with no word breaks (not a YouTube channel or playlist ID)
const randomCode = v => { v = String(v).replace(/\.\w{2,5}$/, "");
  return /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(v)
    || (/^[A-Za-z0-9_]{20,}$/.test(v) && (v.match(/\d/g) || []).length >= 3 && (v.match(/[a-z]/gi) || []).length >= 3 && !/^(UC|UU|PL|FL)[\w-]{16,}$/.test(v)); };
function isPrivateUrl(raw){
  let u; try{ u = new URL(raw); }catch{ return false; }
  if (u.username || u.password) return true;
  for (const [k, v] of u.searchParams) if (secretName(k) || (randomCode(v) && !PUBLIC_CODES.test(u.hostname))) return true;
  if (/\/private\//i.test(u.pathname)) return true;
  if (/patreon\.com$/i.test(u.hostname) && /^\/rss\//.test(u.pathname)) return true;
  // Public by nature: their long codes are topic, channel or show IDs, not personal keys
  if (PUBLIC_CODES.test(u.hostname) || /\/public\//i.test(u.pathname)) return false;
  // A subscriber's key in the path (a long random segment), on any host; paid-podcast hosts with a shorter one too
  const segs = u.pathname.split("/");
  if (segs.some(randomCode)) return true;
  if (PRIVATE_HOSTS.test(u.hostname) && segs.some(seg => /^[\w-]{16,}(\.\w+)?$/.test(seg) && /\d/.test(seg) && /[a-z]/i.test(seg))) return true;
  return false;
}
// Private: the link looks like one, or the person switched "Private feed" on for it
const isPrivateFeed = f => !!f && (f.private === true || isPrivateUrl(f.url));
// An address with its access code blanked out, for anything that might be shared
function redactUrl(raw){
  let u; try{ u = new URL(raw); }catch{ return raw; }
  if (u.username || u.password){ u.username = "•••"; u.password = ""; }
  for (const [k, v] of [...u.searchParams]) if (secretName(k) || randomCode(v)) u.searchParams.set(k, "•••");
  u.pathname = u.pathname.split("/").map(seg => randomCode(seg) || (/^[\w-]{20,}(\.\w+)?$/.test(seg) && /\d/.test(seg) && /[a-z]/i.test(seg)) ? "•••" + (seg.match(/\.\w+$/) || [""])[0] : seg).join("/");
  return decodeURI(u.href);
}
