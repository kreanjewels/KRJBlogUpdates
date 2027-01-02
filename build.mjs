// Builds the dashboard from daily-notes/*.md. No dependencies: `node build.mjs`.
//   dist/                        web app (host on any static server / GitHub Pages)
//   dist/krj-blog-archive.html   single-file static app (double-click to open)
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const out = join(root, "dist");
const read = (...p) => readFileSync(join(...p), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

const REGIONS = {
  "India": /\bindia|surat|mumbai|delhi|gujarat|gurugram|hyderabad|kollam|bengaluru/i,
  "United States": /united states|\bUS\b|new york|america/,
  "Europe": /europe|\bEU\b|belgium|antwerp|london|united kingdom|switzerland|geneva|\bG7\b/,
  "China & Hong Kong": /china|hong kong/i,
  "Middle East": /middle east|dubai|emirates|\bgulf\b|israel/i,
  "Africa": /africa|botswana|ghana|angola|namibia/i,
  "Russia": /russia/i,
  "Global": /global|international/i,
};

const TOPICS = {
  "Lab-grown": /lab[- ]grown|laboratory[- ]grown|\bLGD\b/gi,
  "Natural diamonds": /natural[- ]diamond/gi,
  "Rough & mining": /\brough\b|\bmine[sd]?\b|\bmining\b/gi,
  "Auctions": /auction|christie|sotheby/gi,
  "Retail": /retail|showroom|\bstore/gi,
  "Trade & tariffs": /tariff|export|import/gi,
  "Gold": /\bgold\b/gi,
  "Policy & compliance": /sanction|traceab|kimberley|hallmark|regulat|\bpolicy\b/gi,
  "Certification": /certif|grading|\bIGI\b|\bGIA\b/gi,
};

const unique = (a) => [...new Set(a)];

function parse(file) {
  const raw = read(root, "daily-notes", file);
  const lines = raw.split("\n");
  const title = (lines.find((l) => l.startsWith("# ")) || "# " + file).slice(2).trim();
  const date = file.slice(0, 10);

  // "**Key:** value" lines between the title and the first paragraph/heading.
  const meta = [];
  let i = lines.findIndex((l) => l.startsWith("# ")) + 1;
  for (; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const m = l.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
    if (!m) break;
    meta.push([m[1], m[2]]);
  }
  const body = lines.slice(i).join("\n").trim();
  const get = (re) => (meta.find(([k]) => re.test(k)) || [])[1] || "";

  const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`]/g, "").trim();
  const excerpt = plain(body.split(/\n\s*\n/).find((b) => !/^(#|[-*] |\d+\. )/.test(b.trim())) || "");

  const sourceSection = (body.split(/^## Sources\s*$/m)[1] || "").split(/^## /m)[0];
  const urls = unique((body.match(/https?:\/\/[^\s)<>\]]+/g) || []).map((u) => u.replace(/[.,;:*]+$/, "")));
  const domains = unique(urls.map((u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean));

  const regionText = get(/^primary (region|market)/i) || title;
  let regions = Object.keys(REGIONS).filter((r) => REGIONS[r].test(regionText));
  if (!regions.length) regions = Object.keys(REGIONS).filter((r) => REGIONS[r].test(title));

  const topics = Object.keys(TOPICS).filter((t) => {
    const re = TOPICS[t];
    return new RegExp(re.source, "i").test(title) || (body.match(re) || []).length >= 3;
  });

  const words = (body.replace(/https?:\/\/\S+/g, "").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}’'.,-]*/gu) || []).length;

  // Quality checks shown on the Audit page.
  const issues = [];
  const stated = get(/^news date$/i);
  if (!stated) issues.push("No news date line");
  else {
    const d = new Date(stated + " UTC");
    if (isNaN(d) || d.toISOString().slice(0, 10) !== date) issues.push("News date differs from filename");
  }
  if (!sourceSection.trim()) issues.push("No Sources section");
  else if (!urls.length) issues.push("No source links");
  if (words < 250) issues.push("Short note (under 250 words)");

  return {
    id: file.replace(/\.md$/, ""), file, date, title, meta, body, excerpt,
    type: get(/^(coverage type|format)$/i), regionText: get(/^primary (region|market)/i),
    regions: regions.length ? regions : ["Unspecified"], topics, words, urls, domains, issues,
  };
}

const notes = readdirSync(join(root, "daily-notes"))
  .filter((f) => /^\d{4}-\d{2}-\d{2}.*\.md$/.test(f))
  .map(parse)
  .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

const data = JSON.stringify({ built: new Date().toISOString(), notes });
const html = read(src, "index.html");
const css = read(src, "styles.css");
const js = read(src, "app.js");

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "data.json"), data);
for (const f of ["index.html", "styles.css", "app.js", "sw.js", "manifest.webmanifest", "icon.svg"])
  copyFileSync(join(src, f), join(out, f));

// Replacement functions, so "$" in the content is inserted literally.
const single = html
  .replace(/<!--web-->[\s\S]*?<!--\/web-->\n?/g, "")
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}</style>`)
  .replace('<script src="app.js"></script>', () =>
    `<script type="application/json" id="data">${data.replace(/</g, "\\u003c")}</script>\n<script>\n${js}</script>`);
writeFileSync(join(out, "krj-blog-archive.html"), single);

console.log(`Built ${notes.length} notes (${notes.at(-1)?.date} to ${notes[0]?.date}) into dist/`);
