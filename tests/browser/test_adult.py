"""Adult content on social sources: always filtered (search results, live posts, posts from social feeds)."""
import json
import fixtures as fx
from conftest import CORS

def bsky_actor(did, name, desc="", labels=()):
    return {"did": did, "handle": name.lower().replace(" ", "") + ".bsky.social", "displayName": name, "description": desc,
            "labels": [{"val": l} for l in labels]}

def test_social_search_hides_adult_accounts_and_plain_mastodon(app):
    actors = [bsky_actor("did:plc:a1", "Movie Club", "Films every week"),
              bsky_actor("did:plc:a2", "Late Night Movies", "", ["porn"]),
              bsky_actor("did:plc:a3", "Spicy Clips", "NSFW 18+ only")]
    accts = [{"url": "https://mastodon.social/@cinema", "acct": "cinema", "username": "cinema", "display_name": "Cinema Fan", "note": "Films", "statuses_count": 50},
             {"url": "https://piefed.social/c/movies", "acct": "movies@piefed.social", "username": "movies", "display_name": "Movies", "note": "A community about movies", "statuses_count": 50, "group": True},
             {"url": "https://mastodon.example/@twinks", "acct": "twinks@mastodon.example", "username": "twinks", "display_name": "Gay Twinks Movies", "note": "The best twink gay movies", "statuses_count": 50},
             {"url": "https://baraag.net/@someone", "acct": "someone@baraag.net", "username": "someone", "display_name": "Someone", "note": "art", "statuses_count": 50}]
    def bsky(r):
        u = r.request.url
        if "searchActors" in u: return r.fulfill(body=json.dumps({"actors": actors}), headers=CORS)
        if "getProfiles" in u: return r.fulfill(body=json.dumps({"profiles": [{"did": a["did"], "postsCount": 99} for a in actors]}), headers=CORS)
        return r.abort()
    def masto(r): return r.fulfill(body=json.dumps({"accounts": accts}), headers=CORS)
    a = app(feeds=[], routes={"https://public.api.bsky.app/**": bsky, "https://mastodon.social/api/v2/search**": masto}); p = a.page
    a.open_add(); p.fill("#addInput", "movies"); p.click("#addBtn")
    p.locator(".sfilters button", has_text="Conversations").click()
    p.wait_for_timeout(2500)
    text = p.inner_text("#searchResults").lower()
    assert "movie club" in text
    assert "late night movies" not in text and "spicy clips" not in text, "Bluesky adult labels and words"
    assert "gay twinks movies" not in text and "someone" not in text, "Mastodon/fediverse words and block list"
    assert "cinema fan" not in text, "plain Mastodon accounts only for a Mastodon search"
    assert "a community about movies" in text, "Lemmy communities still found"
    assert a.errors == []

def test_social_feed_posts_with_adult_words_are_left_out(app):
    url = "https://bsky.app/profile/did:plc:zz/rss"
    fx.FEEDS[url] = fx.rss("Someone", [fx.item("Great match today", "https://bsky.app/profile/x/post/1", 1),
                                       fx.item("New NSFW pics up now", "https://bsky.app/profile/x/post/2", 2)])
    a = app(feeds=[{"id": "s", "title": "bs/Someone", "url": url, "color": "#333", "kind": "social"}]); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    text = p.text_content("#list").lower()
    assert "great match today" in text and "nsfw pics" not in text
    assert a.errors == []
