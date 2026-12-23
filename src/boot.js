// Start-up safety net. Kept separate from the app script so it still works if that script fails to start.
// An error while the app script is starting (before B.started), a failure it reports (B.fail), or a start that hasn't
// finished after 20 seconds shows a rescue screen. Every other error goes into a short log (yf.errlog).
(() => {
  const B = window.__yfBoot = {started: false, done: false, errs: []};
  const text = e => { try{ return String(e && (e.stack || e.message) || e).slice(0, 600); }catch{ return "Unknown error"; } };
  const log = msg => { try{ const l = JSON.parse(localStorage.getItem("yf.errlog") || "[]"); l.push({t: Date.now(), m: msg.slice(0, 300)}); localStorage.setItem("yf.errlog", JSON.stringify(l.slice(-20))); }catch{} };
  const note = e => { const m = text(e); log(m); if (!B.done) B.errs.push(m); if (!B.started) show(); };
  window.addEventListener("error", e => note(e.error || e.message));
  window.addEventListener("unhandledrejection", e => note(e.reason));
  B.finish = () => { B.done = true; clearTimeout(B.timer); };
  B.fail = e => { const m = text(e); log(m); B.errs.push(m); show(); };
  window.addEventListener("load", () => { B.timer = setTimeout(() => { if (!B.done){ B.errs.push("Start-up didn't finish within 20 seconds"); show(); } }, 20000); });
  const esc = t => String(t).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
  async function save(name, body, mime){
    const P = window.Capacitor && window.Capacitor.Plugins || {};
    if (P.Filesystem && P.Share){
      const w = await P.Filesystem.writeFile({path: name, data: body, directory: "CACHE", encoding: "utf8"});
      return P.Share.share({title: name, files: [w.uri], dialogTitle: "Save or send your sources"});
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], {type: mime})); a.download = name; document.body.append(a); a.click(); a.remove();
  }
  function opml(){
    let feeds = []; try{ feeds = JSON.parse(localStorage.getItem("tl.feeds") || "[]"); }catch{}
    const x = t => String(t || "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
    const rows = feeds.filter(f => f && f.url).map(f => `    <outline type="rss" text="${x(f.title)}" title="${x(f.title)}" xmlUrl="${x(f.url)}"${f.folder ? ` category="${x(f.folder)}"` : ""}/>`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>YourFeed sources</title></head>\n  <body>\n${rows.join("\n")}\n  </body>\n</opml>\n`;
  }
  let shown = false;
  function show(){
    if (shown) { const d = document.getElementById("bootErr"); if (d) d.textContent = B.errs.join("\n\n"); return; }
    if (!document.body) return document.addEventListener("DOMContentLoaded", show);
    shown = true;
    const box = document.createElement("div");
    box.id = "bootFail";
    box.setAttribute("style", "position:fixed;inset:0;z-index:99999;overflow:auto;background:#fff;color:#222;font:16px/1.45 system-ui,sans-serif;padding:max(24px,env(safe-area-inset-top)) 20px 24px");
    const btn = "display:block;width:100%;margin:10px 0;padding:12px;border-radius:10px;border:1px solid #ccc;background:#f4f4f4;color:#222;font:inherit;text-align:left";
    box.innerHTML = `<h2 style="margin:0 0 8px">YourFeed couldn't start</h2>
      <p style="margin:0 0 12px">Something went wrong while opening. Your sources are still saved on this device.</p>
      <button data-a="reload" style="${btn};background:#d9480f;color:#fff;border-color:#d9480f">Try again</button>
      <button data-a="stories" style="${btn}">Clear saved stories and try again<br><small>Keeps your sources and settings; stories load again from your sources</small></button>
      <button data-a="export" style="${btn}">Save my sources (OPML file)<br><small>Includes any private feed links, so keep the file to yourself</small></button>
      <button data-a="copy" style="${btn}">Copy error details</button>
      <pre id="bootErr" style="white-space:pre-wrap;font-size:12px;color:#666;margin-top:14px">${esc(B.errs.join("\n\n"))}</pre>`;
    // Off-grid look: the same safety screen, drawn on Paper
    const og = true;   // one look now
    if (og){
      let paper = "#FFE600"; try{ const d = JSON.parse(localStorage.getItem("tl.design")); if (d.look !== "basic" && d.look !== "classic") paper = d.paper || paper; }catch{}
      const ob = "display:block;width:100%;margin:10px 0;min-height:56px;padding:12px;border:3px solid #000;border-radius:0;background:none;color:#000;font:700 14px 'Space Mono',monospace;text-transform:uppercase;text-align:left";
      box.setAttribute("style", `position:fixed;inset:0;z-index:99999;overflow:auto;background:${paper};color:#000;font:14px/1.5 'Space Mono',monospace;padding:max(24px,env(safe-area-inset-top)) 18px 24px`);
      box.innerHTML = `<h2 style="margin:0 0 12px;font:400 64px/1 Anton,Impact,sans-serif;text-transform:uppercase">Something broke</h2>
        <p style="margin:0 0 14px">YourFeed couldn't open. Your sources are still saved on this device.</p>
        <button data-a="reload" style="${ob};background:#000;color:#fff">Reload</button>
        <button data-a="export" style="${ob}">Export my sources</button>
        <button data-a="stories" style="${ob}">Clear saved stories and reload</button>
        <button data-a="copy" style="${ob}">Copy error details</button>
        <pre id="bootErr" style="white-space:pre-wrap;font-size:11px;margin-top:14px">${esc(B.errs.join("\n\n"))}</pre>`;
    }
    box.addEventListener("click", async e => {
      const a = e.target.closest("button") && e.target.closest("button").dataset.a; if (!a) return;
      try{
        if (a === "reload") location.reload();
        if (a === "stories"){
          try{ localStorage.removeItem("tl.items"); }catch{}
          await new Promise(res => { try{ const r = indexedDB.open("yourfeed", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").delete("items"); t.oncomplete = t.onerror = res; }; r.onerror = res; }catch{ res(); } });
          location.reload();
        }
        if (a === "export") await save("yourfeed-sources.opml", opml(), "text/x-opml");
        if (a === "copy") await navigator.clipboard.writeText("YourFeed __APP_BUILD__\n" + navigator.userAgent + "\n\n" + B.errs.join("\n\n"));
      }catch(err){ alert(String(err && err.message || err)); }
    });
    document.body.append(box);
  }
})();
