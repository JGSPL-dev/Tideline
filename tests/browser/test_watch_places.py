"""Places from the watch: the phone takes a place that changed more recently than its own, and sends its own back."""
import json

INIT = ("window.__sync=[];window.YFNative={watchStatus(){},watchFetch(){},sendToWatch(){},removeFromWatch(){},"
        "watchSync(j){window.__sync.push(JSON.parse(j))}};")

def test_watch_place_newer_wins(app):
    a = app(init=INIT, storage={"tl.podPos": json.dumps({"ep1": 60, "ep2": 300}),
                                "yf.podLast": json.dumps({"ep1": 1000, "ep2": 9_000_000_000_000})})
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.evaluate("yfWatch({type:'list', ids:['ep1','ep2']})")
    sent = p.evaluate("__sync[0]")
    assert sent["autoRemove"] is True
    assert {x["id"]: x["posMs"] for x in sent["places"]} == {"ep1": 60000, "ep2": 300000}
    p.evaluate("yfWatch({type:'places', places:[{id:'ep1',posMs:1234000,at:5000,played:false},"
               "{id:'ep2',posMs:10000,at:5000,played:false}]})")
    pos = p.evaluate("JSON.parse(localStorage.getItem('tl.podPos'))")
    assert pos["ep1"] == 1234, "the watch's newer place is taken"
    assert pos["ep2"] == 300, "the phone's newer place is kept"
    p.evaluate("yfWatch({type:'places', places:[{id:'ep1',posMs:0,at:6000,played:true}]})")
    assert "ep1" in p.evaluate("JSON.parse(localStorage.getItem('yf.played'))")

def test_watch_settings_and_removed(app):
    a = app(init=INIT, storage={"yf.onWatch": json.dumps(["ep1", "ep2"])})
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.evaluate("yfWatch({type:'status', connected:true, name:'Galaxy Watch Ultra'})")
    assert not p.evaluate("document.getElementById('watchSettings').hidden")
    assert "Galaxy Watch Ultra" in p.inner_text("#watchState")
    assert "2 episodes" in p.inner_text("#watchCount")
    p.evaluate("yfWatch({type:'removed', id:'ep1'})")
    assert "1 episode on" in p.inner_text("#watchCount")
    p.evaluate("document.getElementById('watchAutoRemove').click()")
    assert p.evaluate("JSON.parse(localStorage.getItem('yf.watchAutoRemove'))") is False
    assert p.evaluate("__sync.at(-1).autoRemove") is False

def test_finished_on_watch_reaches_phone_after_removal(app):
    a = app(init=INIT, storage={"tl.podPos": json.dumps({"ep1": 4200}), "yf.podLast": json.dumps({"ep1": 1000}),
                                "yf.onWatch": json.dumps(["ep1"])})
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.evaluate("yfWatch({type:'status', connected:true, name:'Watch'})")
    p.evaluate("__sync.length = 0; yfWatch({type:'removed', id:'ep1'})")
    p.wait_for_function("__sync.length > 0", timeout=3000)   # asks again even with nothing left on the watch
    p.evaluate("yfWatch({type:'places', places:[{id:'ep1',posMs:0,at:5000,played:true}]})")
    assert "ep1" in p.evaluate("JSON.parse(localStorage.getItem('yf.played'))")
    assert "ep1" not in p.evaluate("JSON.parse(localStorage.getItem('tl.podPos'))")

def test_sending_progress_shows_on_the_feed_post(app):
    a = app(init=INIT)
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.wait_for_selector("[data-watch-tag]", state="attached", timeout=8000)
    eid = p.get_attribute("[data-watch-tag]", "data-watch-tag")
    bar = f'[data-watch-tag="{eid}"]'
    assert p.is_hidden(bar)
    p.evaluate(f"yfWatch({{type:'progress', id:{eid!r}, pct:43}})")
    assert "43%" in p.inner_text(bar)
    p.evaluate(f"yfWatch({{type:'saved', id:{eid!r}}})")
    p.wait_for_function(f"!document.querySelector('[data-watch-tag=\"{eid}\"]') || document.querySelector('[data-watch-tag=\"{eid}\"]').hidden")

def test_watch_crash_is_logged(app):
    a = app(init=INIT)
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.evaluate("yfWatch({type:'crash', text:'IllegalArgumentException: Navigation destination', at:5000})")
    log = p.evaluate("JSON.parse(localStorage.getItem('yf.errlog'))")
    assert any("App crashed on the watch" in e["m"] and "Navigation destination" in e["m"] for e in log)

def test_stop_sending_to_watch(app):
    a = app(init=INIT.replace("watchSync(j)", "cancelWatch(id){window.__cancel=(window.__cancel||[]).concat(id)},watchSync(j)"))
    p = a.page
    p.wait_for_function("!!window.yfWatch")
    p.wait_for_selector("[data-watch-tag]", state="attached", timeout=8000)
    eid = p.get_attribute("[data-watch-tag]", "data-watch-tag")
    bar = f'[data-watch-tag="{eid}"]'
    p.evaluate(f"yfWatch({{type:'progress', id:{eid!r}, pct:44}})")
    p.locator(bar).scroll_into_view_if_needed()
    p.click(f"{bar} .og-wstop")
    assert p.evaluate("window.__cancel") == [eid]
    assert p.is_hidden(bar)
    # Late news from the stopped send is ignored
    p.evaluate(f"yfWatch({{type:'progress', id:{eid!r}, pct:50}})")
    assert p.is_hidden(bar)
    assert p.locator(".og-sheet").count() == 0     # the ✕ didn't open the long-press menu or the post
