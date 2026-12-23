// Look settings: Colourful or Basic, colours, side bar, text and picture size.

const DESIGN_DEFAULT = {look:"colourful", rail:"right", paper:"#FFE600", hot:"#FF6FB5", theme:"system", accent:"orange", scale:"m", head:"serif", layout:"magazine", density:"normal", thumbs:"large", sum:"on", width:"narrow", stack:"off"};
const ACCENTS = {
  orange:["#c2410c","#ff8a4c"], teal:["#0d6b63","#55bdb1"], blue:["#1d5fd1","#79a8ff"], violet:["#6b3fd4","#b49cff"], rose:["#b4235a","#ff8fb4"],
  amber:["#9a5b00","#f2b453"], green:["#2f7a1f","#8fd47a"], slate:["#3d4a5c","#a9b6c8"], red:["#c0362c","#ff8a7e"]
};
const DESIGN_ROWS = [
  ["look","Style",[["colourful","Colourful"],["basic","Basic"]]],
  ["rail","Side bar",[["right","Right"],["left","Left"]]],
  ["paper","Paper colour",[["#FFE600","Yellow"],["#FFFFFF","White"],["#B8FF5A","Lime"],["#FFB3A1","Peach"]]],
  ["hot","Hot colour",[["#FF6FB5","Pink"],["#FF7A3D","Orange"],["#6FD3FF","Sky"],["#FFFFFF","White"]]],
  ["theme","Theme",[["system","Auto"],["light","Light"],["dark","Dark"],["black","Black"]]],
  ["layout","Layout",[["list","List"],["magazine","Magazine"]]],
  ["scale","Text size",[["s","Small"],["m","Medium"],["l","Large"],["xl","Extra large"]]],
  ["head","Headlines",[["serif","Serif"],["sans","Sans"]]],
  ["density","Spacing",[["compact","Compact"],["normal","Normal"],["roomy","Roomy"]]],
  ["thumbs","Images",[["off","Off"],["small","Small"],["large","Large"]]],
  ["sum","Summaries",[["on","Short"],["full","Full"],["off","Hide"]]],
  ["stack","Stack stories from the same source",[["off","Off"],["on","On"]]],
  ["width","Width on desktop",[["narrow","Narrow"],["wide","Wide"]]]
];
let design = {...DESIGN_DEFAULT, ...store.get("tl.design", {})};
// 23 Nov 2026: one look with two tones. Off-grid became Colourful (the default); Classic became Basic, which uses
// the same layout in white, black and yellow. Old saved choices move across.
if (design.look === "offgrid") design.look = "colourful";
if (design.look === "classic") design.look = "basic";
if (design.look !== "colourful" && design.look !== "basic") design.look = "colourful";
// Nov 2026: Magazine with large images became the default; move people still on the old defaults
if (!store.get("yf.design2", false)){ if (design.layout === "list" && design.thumbs === "small"){ design.layout = "magazine"; design.thumbs = "large"; store.set("tl.design", design); } store.set("yf.design2", true); }
design.accent = "orange";   // accent colour setting removed Nov 2026: always the brand orange
if (!store.get("tl.brand1", false)){ if (design.accent === "teal") design.accent = "orange"; store.set("tl.brand1", true); store.set("tl.design", design); }
function applyDesign(){
  const r = document.documentElement;
  if (design.theme === "system") r.removeAttribute("data-theme"); else r.dataset.theme = design.theme;
  const ac = ACCENTS[design.accent] || ACCENTS.teal;
  r.style.setProperty("--accent-l", ac[0]); r.style.setProperty("--accent-d", ac[1]);
  r.style.setProperty("--scale", {s:.9, m:1, l:1.12, xl:1.25}[design.scale] || 1);
  r.style.setProperty("--head", design.head === "sans" ? "var(--ui)" : "var(--read)");
  ["layout","density","thumbs","sum","width","rail"].forEach(k => r.dataset[k] = design[k]);
  r.dataset.look = "offgrid"; r.dataset.tone = design.look;
  // Off-grid colours; if both are white, Hot falls back to pink so slabs still alternate
  const hot = design.paper === "#FFFFFF" && design.hot === "#FFFFFF" ? "#FF6FB5" : design.hot;
  if (isBasic()){ r.style.setProperty("--og-paper", "#FFE600"); r.style.setProperty("--og-hot", "#FFE600"); }
  else { r.style.setProperty("--og-paper", design.paper || "#FFE600"); r.style.setProperty("--og-hot", hot || "#FF6FB5"); }
  try{ placeLook(); }catch(e){ console.warn(e); }
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = "#000000";
  if (meta) meta.content = bg;
  // In the app: Android's status and navigation bars take the page background (not orange), with matching icons
  try{
    if (window.YFNative && window.YFNative.setBars){
      const h = bg.replace("#", ""), rgb = h.length === 3 ? [...h].map(c => parseInt(c + c, 16)) : [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
      window.YFNative.setBars("#" + (h.length === 3 ? [...h].map(c => c + c).join("") : h), (rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114) < 128);
    }
  }catch{}
}
function saveDesign(){ store.set("tl.design", design); applyDesign(); }
function renderDesign(){
  const rows = $("#designRows"); rows.textContent = "";
  const OG_ROWS = ["look", "rail", "paper", "hot", "thumbs", "sum", "scale"];
  DESIGN_ROWS.forEach(([key, label, opts]) => {
    if (!OG_ROWS.includes(key)) return;
    if (isBasic() && (key === "paper" || key === "hot")) return;   // Basic is always yellow, white and black
    {
      if (key === "thumbs") opts = [["large", "Big"], ["small", "Small"], ["off", "None"]];
      if (key === "sum") opts = [["on", "On"], ["off", "Off"]];
      if (key === "scale") opts = [["m", "Normal"], ["l", "Large"]];
    }
    const row = el("div", "set-row");
    const lab = el("span", null, label); lab.id = "lbl-" + key;
    const seg = el("div", "seg"); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-labelledby", lab.id);
    opts.forEach(([v, t]) => {
      const b = el("button", null, t); b.type = "button"; b.id = "set-" + key + "-" + String(v).replace(/^#/, "");
      if (key === "paper" || key === "hot"){ b.classList.add("swatch-b"); b.style.setProperty("--sw", v); b.setAttribute("aria-label", t); }
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(design[key] === v)); b.setAttribute("aria-pressed", String(design[key] === v));
      b.onclick = () => { design[key] = v; saveDesign(); renderDesign(); if (key === "look"){ state.shown = PAGE; renderList(); renderFilterBar(); paintHealth(); } else if (key === "stack"){ state.shown = PAGE; renderList(); } else if (key === "layout" || key === "thumbs") renderList(); const nb = document.getElementById(b.id); if (nb) nb.focus(); if (key === "look" && dlg.open){ dlg.close(); openMenu("settings"); const d = $("#sf-look"); ogSetPage(d); const nb2 = document.getElementById(b.id); if (nb2) nb2.focus(); } };
      seg.append(b);
    });
    row.append(lab, seg); rows.append(row);
  });
}
$("#appVersion").textContent = IS_APP
  ? (APP_BUILD.startsWith("__") ? "Android app · development build" : "Android app · test build " + APP_BUILD)
  : "Website version";
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyDesign(); if (dlg.open && !$("#panelSettings").hidden) renderDesign(); });
applyDesign();
