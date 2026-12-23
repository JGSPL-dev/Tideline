// Builds index.html from the files in src/. index.html is what the website serves and what the Android app ships,
// so it's kept in the repo; edit src/, never index.html, then run this.
//
//   node tools/build.mjs           writes index.html
//   node tools/build.mjs --check   fails if index.html isn't what src/ builds (run on every push)
//   node tools/build.mjs --where 4321   says which src/ file and line index.html line 4321 came from
//
// How it joins: src/index.html is the page with three marker lines. "@@include css" becomes every file in src/css/,
// "@@include js" every file in src/js/, both in file-name order (the number at the front of each name sets the order,
// and order matters: the parts run as one script). "@@include boot.js" becomes src/boot.js. Nothing else changes.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");
const OUT = path.join(root, "index.html");

const folder = dir => readdirSync(path.join(src, dir)).filter(n => !n.startsWith(".")).sort().map(n => `src/${dir}/${n}`);
const INCLUDES = {"@@include css": () => folder("css"), "@@include js": () => folder("js"), "@@include boot.js": () => ["src/boot.js"]};

/** Builds the page. Returns the text and a map of output lines: [{from, file, start}] (from = first output line). */
export function build(){
  const map = [];
  let out = "", line = 1;
  const add = (text, file, start) => {
    if (!text) return;
    if (!text.endsWith("\n")) throw new Error(`${file} must end with a new line`);
    map.push({from: line, file, start});
    out += text;
    line += text.split("\n").length - 1;
  };
  const tpl = readFileSync(path.join(src, "index.html"), "utf8").split("\n");
  let chunk = [], chunkStart = 1;
  const flush = next => { add(chunk.length ? chunk.join("\n") + "\n" : "", "src/index.html", chunkStart); chunk = []; chunkStart = next; };
  tpl.forEach((t, i) => {
    if (i === tpl.length - 1 && t === "") return;   // the file's own last new line
    const inc = INCLUDES[t.trim()];
    if (!inc){ chunk.push(t); return; }
    flush(i + 2);
    for (const f of inc()) add(readFileSync(path.join(root, f), "utf8"), f, 1);
  });
  flush(tpl.length);
  return {text: out, map};
}

/** Which src/ file and line an index.html line came from. */
export function where(map, n){
  let hit = map[0];
  for (const m of map) if (m.from <= n) hit = m; else break;
  return {file: hit.file, line: hit.start + (n - hit.from)};
}

if (process.argv[1] === fileURLToPath(import.meta.url)){
  const {text, map} = build();
  const arg = process.argv[2];
  if (arg === "--check"){
    let now = "";
    try{ now = readFileSync(OUT, "utf8"); }catch{}
    if (now !== text){
      const a = now.split("\n"), b = text.split("\n");
      let i = 0; while (i < a.length && a[i] === b[i]) i++;
      const w = where(map, i + 1);
      console.error(`index.html is out of date with src/ (first difference at index.html line ${i + 1}, ${w.file}:${w.line}).`);
      console.error("Edit the files in src/, then run: node tools/build.mjs");
      process.exit(1);
    }
    console.log("index.html matches src/");
  } else if (arg === "--where"){
    const w = where(map, Number(process.argv[3]));
    console.log(`${w.file}:${w.line}`);
  } else {
    writeFileSync(OUT, text);
    console.log(`Built index.html from ${map.length} parts (${text.split("\n").length - 1} lines)`);
  }
}
