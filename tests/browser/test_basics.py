"""The app starts, reads every kind of feed, and adding and editing feeds work."""
import fixtures as fx

def test_starts_and_reads_feeds(app):
    a = app(); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    feeds = "JSON.parse(localStorage.getItem('tl.feeds')).filter(f => 'npab'.includes(f.id))"   # news, podcast, blog, Bluesky
    p.wait_for_function(feeds + ".every(f => f.lastFetched || f.error)", timeout=15000)
    broken = p.evaluate(feeds + ".filter(f => f.error).map(f => f.title + ': ' + f.error)")
    assert broken == []
    assert "news story 0" in p.inner_text("#list").lower()
    assert a.errors == []

def test_add_a_feed_by_address(app):
    a = app(feeds=[]); p = a.page
    a.open_add(); p.fill("#addInput", "https://news.example/feed"); p.click("#addBtn")
    p.wait_for_function("document.querySelector('#addMsg').textContent.startsWith('Added')", timeout=10000)
    assert "Example News" in p.inner_text("#addMsg")
    assert a.errors == []

def _open_all_categories(p):
    while p.locator('.ogf-cathead[aria-expanded="false"]').count():
        p.locator('.ogf-cathead[aria-expanded="false"]').first.click()

def test_podcast_start_point_is_set_per_show(app):
    a = app(); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    p.click("#filterBtn"); _open_all_categories(p)
    p.locator('.ogf-feed:has(.ogf-kind:text-is("Listen")) .ogf-edit').first.click()
    sa = p.locator(".ef-startat"); sa.wait_for()
    sa.locator('button:text-is("3:00")').click()
    saved = p.evaluate("JSON.parse(localStorage.getItem('tl.feeds')).filter(f => f.startAt).map(f => f.startAt)")
    assert saved == [180]
    p.click(".ef-cancel")
    # Articles have no start point
    p.locator('.ogf-feed:has(.ogf-kind:text-is("Read")) .ogf-edit').first.click()
    p.locator(".ef-cancel").wait_for()
    assert p.locator(".ef-startat").count() == 0
    assert a.errors == []

def test_catalogue_search(app):
    # The catalogue lives in catalogue.js; searching it works before any web results arrive
    a = app(feeds=[]); p = a.page
    assert p.evaluate("Array.isArray(window.YF_CATALOGUE) && window.YF_CATALOGUE.length > 500")
    a.open_add(); p.fill("#addInput", "bbc sport"); p.click("#addBtn")
    p.wait_for_function("document.querySelector('#searchResults').innerText.toUpperCase().includes('BBC SPORT')", timeout=10000)
    assert a.errors == []

def test_feeds_panel_type_bar(app):
    # The type bar narrows the list of feeds (not the stories); picking a type opens the categories that have one
    a = app(); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    p.click("#filterBtn")
    bar = p.locator(".ogf-types"); bar.wait_for()
    p.locator(".ogf-types button", has_text="Listen").click()
    kinds = [k.strip().upper() for k in p.locator(".ogf-feed .ogf-kind").all_inner_texts()]
    assert kinds and set(kinds) == {"LISTEN"}, kinds
    p.locator(".ogf-types button", has_text="All").click()
    assert p.locator(".ogf-feed").count() == 0, "back to folded categories"
    assert a.errors == []

def test_back_to_top_shows_waiting_stories(app):
    # Reading further down when a check brings new stories shows "N NEW · TAP TO SEE";
    # the rail's up arrow then shows them at the top and the banner goes (27 Nov 2026)
    a = app(clock=True); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    p.evaluate("window.scrollTo(0, 1500)"); p.wait_for_timeout(300)
    fx.FEEDS["https://news.example/feed"] = fx.rss("news", [fx.item("Breaking: a brand new story", "https://news.example/new", 0)] +
        [fx.item(f"News story {i}", f"https://news.example/{i}", i + 1) for i in range(12)])
    p.clock.fast_forward(20 * 60 * 1000)
    p.locator("#ogNew").wait_for(timeout=15000)
    p.click("#ogTop")
    p.wait_for_timeout(800)
    assert p.locator("#ogNew").count() == 0, "banner gone"
    assert p.evaluate("scrollY") < 100
    assert "brand new story" in p.text_content("#list").lower()
    assert a.errors == []

def test_see_all_results_stays_in_the_add_screen(app):
    # "See all N results" shows every result grouped by kind in the same screen (no old-style page)
    a = app(feeds=[]); p = a.page
    a.open_add(); p.fill("#addInput", "football"); p.click("#addBtn")
    more = p.locator("#searchResults .more-btn"); more.wait_for(timeout=10000)
    more.click()
    p.locator("#searchResults .rsec h3").first.wait_for()
    assert p.locator("dialog[open]").count() <= 1, "no second page opened"
    heads = p.locator("#searchResults .rsec h3").all_inner_texts()
    assert any(h.upper().startswith("ARTICLES") for h in heads), heads
    p.screenshot(path="/tmp/seeall.png")
    assert a.errors == []

def test_remove_something_just_added(app):
    # Added the wrong thing: ADDED takes it straight off again; the "Added to …" note has Remove too
    def bbc(r): return r.fulfill(body=fx.rss("BBC Sport - Football", [fx.item("Match report", "https://www.bbc.co.uk/sport/1", 1)]), headers={"access-control-allow-origin": "*"})
    a = app(feeds=[], routes={"https://feeds.bbci.co.uk/**": bbc}); p = a.page
    a.open_add(); p.fill("#addInput", "bbc sport football"); p.click("#addBtn")
    row = p.locator("#searchResults li", has_text="BBC Sport").first; row.wait_for(timeout=10000)
    btn = row.locator("button.btn").last
    feeds = lambda: len(p.evaluate("JSON.parse(localStorage.getItem('tl.feeds'))"))
    btn.click(); p.wait_for_function("document.querySelector('#addMsg').textContent.startsWith('Added')", timeout=10000)
    assert btn.inner_text().upper() == "ADDED" and feeds() == 1
    btn.click()                                   # one tap: gone, and the button offers Add again
    assert feeds() == 0 and btn.inner_text().upper() == "ADD"
    btn.click(); p.wait_for_function("document.querySelector('#addMsg').textContent.startsWith('Added')", timeout=10000)
    p.locator("#addFolder .fnote-rm").click()     # the note's Remove
    assert feeds() == 0
    assert a.errors == []

def test_crash_paused_sources_are_released_once(app):
    # Sources the crash guard paused before 0.2.101 (blamed for the podcast-artwork crash) start again
    import json
    feeds = [dict(f) for f in fx.INIT]
    feeds[0].update(crashPaused=True, crashes=2, error="YourFeed closed while loading this, so it's paused.")
    a = app(feeds=feeds, storage={"yf.migrated": "4"}); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    p.wait_for_function("localStorage.getItem('yf.migrated') === '5'", timeout=10000)
    f0 = p.evaluate("JSON.parse(localStorage.getItem('tl.feeds'))[0]")
    assert not f0.get("crashPaused") and not f0.get("error"), f0
    assert a.errors == []

def test_hide_publisher_and_category_from_main_feed(app):
    # Eye buttons in the FEEDS panel hide a publisher or a whole category from the main feed only
    a = app(); p = a.page
    p.locator("article.card:not(.skel)").first.wait_for(timeout=10000)
    news = lambda: "news story 0" in p.text_content("#list").lower()
    assert news()
    p.click("#filterBtn")
    while p.locator('.ogf-cathead[aria-expanded="false"]').count():
        p.locator('.ogf-cathead[aria-expanded="false"]').first.click()
    row = p.locator(".ogf-feed", has_text="Example News")
    row.locator(".ogf-eye").click()
    assert "hidden from your feed" in row.inner_text().lower()
    assert not news(), "hidden from the main feed"
    row.locator(".ogf-pick").click()                 # picking it still shows it
    assert news()
    p.locator(".ogf-feed", has_text="Example News").locator(".ogf-pick").click()   # back to everything
    p.locator(".ogf-feed", has_text="Example News").locator(".ogf-eye").click()    # show it again
    assert news()
    # A whole category
    cat = p.locator(".ogf-cat", has=p.locator(".ogf-feed", has_text="Example News"))
    cat.locator(".ogf-catrow .ogf-eye").click()
    assert not news() and "hidden from your feed" in cat.inner_text().lower()
    p.screenshot(path="/tmp/hide.png")
    assert a.errors == []

def test_shop_feed_from_our_site(app):
    # Shop feeds made by tools/shopfeed.mjs (RSS on our site): product name and price in the title, photo, Shopping
    import os
    path = os.path.join(os.path.dirname(__file__), "..", "..", "shop", "cash-converters", "all.xml")
    xml = open(path).read() if os.path.exists(path) else None
    if not xml: return
    url = "https://yourfeed.appsforus.co.uk/shop/cash-converters/all.xml"
    def shop(r): return r.fulfill(body=xml, headers={"access-control-allow-origin": "*", "content-type": "application/rss+xml"})
    a = app(feeds=[], routes={url: shop}); p = a.page
    a.open_add(); p.fill("#addInput", "cash converters"); p.click("#addBtn")
    row = p.locator("#searchResults li", has_text="Newest listings").first; row.wait_for(timeout=10000)
    row.locator("button.btn").last.click()
    p.wait_for_function("document.querySelector('#addMsg').textContent.startsWith('Added')", timeout=10000)
    assert "shopping" in p.inner_text("#addFolder").lower(), p.inner_text("#addFolder")
    assert "£" in p.text_content("#list")
    assert a.errors == []


def test_long_press_menu_and_tap_to_close(app):
    a = app()
    p = a.page
    p.set_viewport_size({"width": 390, "height": 844})
    p.wait_for_selector("article.card.og", timeout=8000)
    p.wait_for_timeout(1500); box = p.locator("article.card.og:visible").first.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + 40
    popups = []
    p.on("popup", lambda pg: popups.append(pg))
    # 0.6 s is no longer long enough (the hold is 635 ms)
    p.mouse.move(x, y); p.mouse.down(); p.wait_for_timeout(600); p.mouse.up()
    p.wait_for_timeout(200)
    assert p.locator(".og-sheet").count() == 0
    p.evaluate("document.querySelectorAll('.og-sheet').forEach(n => n.remove())")
    # Holding longer opens the menu
    p.mouse.move(x, y); p.mouse.down(); p.wait_for_timeout(750); p.mouse.up()
    p.wait_for_selector(".og-sheet", timeout=2000)
    n_popups, url = len(popups), p.url
    # A tap on the feed only closes the menu: nothing opens underneath
    p.mouse.click(x, y - 20)
    p.wait_for_timeout(400)
    assert p.locator(".og-sheet").count() == 0
    assert len(popups) == n_popups and p.url == url
    assert p.locator("#ogVideo, .og-video").count() == 0


def test_long_press_survives_android_cancel(app):
    """Android cancels the pointer when its own long press or a link drag starts; the hold must carry on."""
    a = app()
    p = a.page
    p.set_viewport_size({"width": 390, "height": 844})
    p.wait_for_selector("article.card.og", timeout=8000); p.wait_for_timeout(1500)
    card = p.locator("article.card.og:visible").first
    b = card.bounding_box(); x, y = b["x"] + b["width"] / 2, b["y"] + 40
    opts = {"clientX": x, "clientY": y, "bubbles": True, "pointerType": "touch", "isPrimary": True}
    card.dispatch_event("pointerdown", opts)
    p.wait_for_timeout(450)
    card.dispatch_event("pointercancel", opts)
    p.wait_for_timeout(400)
    assert p.locator(".og-sheet").count() == 1
    p.evaluate("document.querySelectorAll('.og-sheet').forEach(n => n.remove())")
    # Moving the finger (a scroll) stops it, even after the pointer was cancelled
    card.dispatch_event("pointerdown", opts)
    card.dispatch_event("pointercancel", opts)
    p.evaluate("""([x, y]) => { const c = [...document.querySelectorAll('article.card.og')].find(n => n.offsetParent);
      const t = new Touch({identifier: 1, target: c, clientX: x, clientY: y + 40});
      c.dispatchEvent(new TouchEvent('touchmove', {touches: [t], bubbles: true})); }""", [x, y])
    p.wait_for_timeout(800)
    assert p.locator(".og-sheet").count() == 0
