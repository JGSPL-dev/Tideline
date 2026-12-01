"""Google News topics fall back to Bing News when Google refuses."""
from conftest import CORS

BING = """<?xml version="1.0" encoding="utf-8" ?><rss version="2.0" xmlns:News="https://www.bing.com/news/search?q=Analogue+Pocket&amp;format=rss&amp;mkt=en-GB"><channel>
<title>Analogue Pocket - BingNews</title><link>https://www.bing.com/news/search?q=Analogue+Pocket&amp;format=rss&amp;mkt=en-GB</link><description>Search results</description>
<item><title>Analogue Pocket gets a new firmware update</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=1&amp;url=https%3a%2f%2fwww.timeextension.com%2fnews%2fpocket-update&amp;c=1&amp;mkt=en-gb</link>
<description>The handheld gets another update.</description><pubDate>{date}</pubDate><News:Source>Time Extension</News:Source><News:Image>https://www.bing.com/th?id=OVFT.abc</News:Image></item>
</channel></rss>"""

def test_topic_reads_bing_when_google_refuses(app):
    import email.utils, time
    gn = "https://news.google.com/rss/search?q=Analogue%20Pocket&hl=en-GB&gl=GB&ceid=GB:en"
    asked = []
    def bing(r):
        asked.append(r.request.url)
        return r.fulfill(body=BING.replace("{date}", email.utils.formatdate(time.time() - 3600)), headers={**CORS, "content-type": "application/rss+xml"})
    def google(r): return r.fulfill(status=503, body="busy", headers=CORS)
    a = app(feeds=[{"id": "g", "title": "g/Analogue Pocket", "url": gn, "color": "#345"}],
            routes={"https://www.bing.com/**": bing, "https://news.google.com/**": google}); p = a.page
    p.wait_for_function("document.querySelector('#list').textContent.toLowerCase().includes('firmware update')", timeout=15000)
    assert asked and "q=Analogue%20Pocket" in asked[0].replace("+", "%20") and "mkt=en-GB" in asked[0]
    # The story links straight to the publisher, with its name after the headline
    href = p.evaluate("[...document.querySelectorAll('#list a')].map(x => x.href).find(h => h.includes('timeextension')) || ''")
    assert href == "https://www.timeextension.com/news/pocket-update", href
    assert "time extension" in p.text_content("#list").lower()
    f = p.evaluate("JSON.parse(localStorage.getItem('tl.feeds'))[0]")
    assert f["url"] == gn and not f.get("error"), "still the Google address, no error"
    assert a.errors == []
