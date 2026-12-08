"""Downloaded episodes play from the file on the phone, also after a reconnect; a missing file falls back to streaming."""
import io, json, struct, wave

def wav():
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"\0\0" * 8000 * 3)
    return b.getvalue()

LOCAL = "https://app.yourfeed.test/_capacitor_file_/data/episodes/ep1.mp3"
STREAM = "https://pod.example/ep1.mp3"

def setup(app, file_there=True, local_ok=True):
    init = ("window.Capacitor={isNativePlatform:()=>true,convertFileSrc:u=>'https://app.yourfeed.test/_capacitor_file_'+u.replace('file://',''),"
            "Plugins:{FileTransfer:{},Filesystem:{stat:async()=>{%s},getUri:async()=>({uri:''}),mkdir:async()=>{},deleteFile:async()=>{}}}};"
            % ("return {size:48000}" if file_there else "throw new Error('missing')"))
    data = wav()
    def local(r): return r.fulfill(body=data, headers={"content-type": "audio/wav"}) if local_ok else r.fulfill(status=404, body="")
    def stream(r): return r.fulfill(body=data, headers={"content-type": "audio/wav", "access-control-allow-origin": "*"})
    a = app(init=init, storage={"yf.downloads": json.dumps({"ep1": {"path": "episodes/ep1.mp3", "uri": "file:///data/episodes/ep1.mp3", "size": 48000}})},
            routes={"**/_capacitor_file_/**": local, STREAM: stream})
    a.page.wait_for_function("window.__yfPod")
    a.page.evaluate("__yfPod.play({id:'ep1', audioUrl:%s, feedId:'none', title:'Episode one'})" % json.dumps(STREAM))
    return a

def test_downloaded_episode_plays_from_the_file(app):
    a = setup(app)
    assert a.page.evaluate("__yfPod.src") == LOCAL
    a.page.evaluate("__yfPod.recover('stalled')")
    assert a.page.evaluate("__yfPod.src") == LOCAL, "a reconnect must not switch to streaming"
    assert not any(u.startswith(STREAM) for u in a.requests)

def test_missing_download_streams_and_is_forgotten(app):
    a = setup(app, file_there=False, local_ok=False)
    a.page.wait_for_function("__yfPod.src === %s" % json.dumps(STREAM), timeout=8000)
    assert a.page.evaluate("__yfPod.isDownloaded('ep1')") is False

def test_download_that_wont_play_is_kept(app):
    a = setup(app, file_there=True, local_ok=False)
    a.page.wait_for_function("__yfPod.src === %s" % json.dumps(STREAM), timeout=10000)
    assert a.page.evaluate("__yfPod.isDownloaded('ep1')") is True
