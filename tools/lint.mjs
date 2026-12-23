// Runs the code checker on the app's main script and the service, and reports problems against the src/ files.
// The app's parts in src/js/ run as one script (they share names), so they're checked joined: the script is copied
// out of the built page with its line numbers kept, and each problem is traced back to its src/ file and line.
// Usage: node tools/lint.mjs   (needs ESLint 9+: npx eslint, or a global install)
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build, where } from "./build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, "..");
const {text: html, map} = build();
const open = html.indexOf("<script>", html.indexOf("<script>") + 1) + 8, close = html.lastIndexOf("</script>");
mkdirSync(path.join(here, "build"), {recursive: true});
writeFileSync(path.join(here, "build/app.js"), "\n".repeat(html.slice(0, open).split("\n").length - 1) + html.slice(open, close));
writeFileSync(path.join(here, "build/worker.js"), readFileSync(path.join(root, "service/worker.js"), "utf8"));
const eslint = process.env.ESLINT || "eslint";
let out = "";
try{
  out = execFileSync(eslint, ["-c", "eslint.config.mjs", "-f", "json", "build/app.js", "build/worker.js"], {cwd: here, encoding: "utf8"});
}catch(e){
  out = e.stdout || "";
  if (!out){ console.error(e.message); process.exit(1); }
}
let problems = 0;
for (const r of JSON.parse(out)){
  const app = r.filePath.endsWith(path.join("build", "app.js"));
  for (const m of r.messages){
    problems++;
    const at = app ? where(map, m.line) : {file: "service/worker.js", line: m.line};
    console.error(`${at.file}:${at.line}:${m.column}  ${m.message}  (${m.ruleId || "parse"})`);
  }
}
if (problems){ console.error(`${problems} problem${problems === 1 ? "" : "s"}`); process.exit(1); }
console.log("Code check passed");
