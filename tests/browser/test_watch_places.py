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
    assert {x["id"]: x["posMs"] for x in sent} == {"ep1": 60000, "ep2": 300000}
    p.evaluate("yfWatch({type:'places', places:[{id:'ep1',posMs:1234000,at:5000,played:false},"
               "{id:'ep2',posMs:10000,at:5000,played:false}]})")
    pos = p.evaluate("JSON.parse(localStorage.getItem('tl.podPos'))")
    assert pos["ep1"] == 1234, "the watch's newer place is taken"
    assert pos["ep2"] == 300, "the phone's newer place is kept"
    p.evaluate("yfWatch({type:'places', places:[{id:'ep1',posMs:0,at:6000,played:true}]})")
    assert "ep1" in p.evaluate("JSON.parse(localStorage.getItem('yf.played'))")
