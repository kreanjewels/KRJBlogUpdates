(() => {
  "use strict";
  const app = document.getElementById("app");
  const tip = document.getElementById("tip");
  let notes = [];
  const filters = { q: "", month: "", region: "", topic: "", issue: "", domain: "", from: "", to: "", sort: "date", dir: -1 };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const day = (iso) => new Date(iso + "T00:00:00Z");
  const iso = (d) => d.toISOString().slice(0, 10);
  const fmt = (s, o = { day: "numeric", month: "short", year: "numeric" }) => day(s).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  const monthName = (m) => fmt(m + "-01", { month: "long", year: "numeric" });
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());

  /* ---------- minimal Markdown renderer (input is escaped first) ---------- */
  function inline(s) {
    const links = [];
    const keep = (url, label) => `\u0000${links.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`) - 1}\u0000`;
    return esc(s)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => keep(url, label))
      .replace(/https?:\/\/[^\s<)\u0000]+[^\s<).,;:*\u0000]/g, (url) => keep(url, url))
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
      .replace(/ {2,}\n/g, "<br>")
      .replace(/\u0000(\d+)\u0000/g, (_, i) => links[i]);
  }
  function markdown(text) {
    let html = "", list = "", item = null, para = [];
    const flushItem = () => { if (item !== null) html += `<li>${inline(item)}</li>`; item = null; };
    const closeList = () => { flushItem(); if (list) html += `</${list}>`; list = ""; };
    const flushPara = () => { if (para.length) html += `<p>${inline(para.join("\n"))}</p>`; para = []; };
    for (const line of text.split("\n")) {
      const heading = line.match(/^(#{2,4})\s+(.*)/);
      const li = line.match(/^(?:([-*])|\d+\.)\s+(.*)/);
      if (!line.trim()) { flushPara(); flushItem(); }
      else if (heading) { flushPara(); closeList(); html += `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`; }
      else if (li) {
        flushPara(); flushItem();
        const tag = li[1] ? "ul" : "ol";
        if (list !== tag) { closeList(); list = tag; html += `<${tag}>`; }
        item = li[2];
      } else if (list && /^\s/.test(line)) item = (item ?? "") + " " + line.trim();
      else { closeList(); para.push(line); }
    }
    flushPara(); closeList();
    return html;
  }

  /* ---------- shared pieces ---------- */
  const dates = () => [...new Set(notes.map((n) => n.date))].sort();
  function allDays() {
    const d = dates(), out = [];
    for (let t = day(d[0]); t <= day(d.at(-1)); t.setUTCDate(t.getUTCDate() + 1)) out.push(iso(t));
    return out;
  }
  const missingDays = () => { const have = new Set(dates()); return allDays().filter((d) => !have.has(d)); };

  // Horizontal single-series bars; each one links to the matching filtered list.
  function bars(title, entries, key, labelOf = (k) => k) {
    const max = Math.max(1, ...entries.map((e) => e[1]));
    const rows = entries.map(([k, v]) =>
      `<a class="bar" href="#/notes?${key}=${encodeURIComponent(k)}" data-tip="${esc(labelOf(k))}: ${v} note${v === 1 ? "" : "s"}">` +
      `<span>${esc(labelOf(k))}</span><span><i style="width:${(v / max) * 100}%"></i></span><b>${v}</b></a>`).join("");
    return `<section class="card"><h2>${title}</h2>${rows || "Nothing to show."}</section>`;
  }
  const ranked = (list) => [...count(list)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const tile = (value, label) => `<div class="card tile"><b>${value}</b><span>${label}</span></div>`;
  const noteLink = (n) => `<a href="#/note/${n.id}">${esc(n.title)}</a>`;

  /* ---------- views ---------- */
  function overview() {
    const words = notes.reduce((s, n) => s + n.words, 0);
    const days = allDays().length, covered = dates().length;
    const months = [...count(notes.map((n) => n.date.slice(0, 7)))].sort();
    const flagged = notes.filter((n) => n.issues.length).length;
    return `<h1>${fmt(dates()[0])} – ${fmt(dates().at(-1))}</h1>
      <div class="grid tiles">
        ${tile(notes.length, "notes published")}
        ${tile(`${covered} / ${days}`, "days covered")}
        ${tile(words.toLocaleString("en-GB"), "words")}
        ${tile(Math.round(words / notes.length), "average words per note")}
        ${tile(new Set(notes.flatMap((n) => n.urls)).size, "unique source links")}
        ${tile(flagged, `<a href="#/audit">notes with audit flags</a>`)}
      </div>
      <div class="grid">
        ${bars("Notes per month", months, "month", monthName)}
        ${bars("Regions", ranked(notes.flatMap((n) => n.regions)), "region")}
        ${bars("Topics (auto-tagged from text)", ranked(notes.flatMap((n) => n.topics)), "topic")}
        <section class="card"><h2>Latest notes</h2>${notes.slice(0, 6).map((n) => `<p>${fmt(n.date)}<br>${noteLink(n)}</p>`).join("")}</section>
      </div>`;
  }

  function filtered() {
    const f = filters, terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    return notes.filter((n) => {
      const hay = `${n.date} ${n.title} ${n.type} ${n.regionText} ${n.body}`.toLowerCase();
      return terms.every((t) => hay.includes(t)) &&
        (!f.month || n.date.startsWith(f.month)) && (!f.from || n.date >= f.from) && (!f.to || n.date <= f.to) &&
        (!f.region || n.regions.includes(f.region)) && (!f.topic || n.topics.includes(f.topic)) &&
        (!f.domain || n.domains.includes(f.domain)) && (!f.issue || n.issues.includes(f.issue));
    }).sort((a, b) => {
      const x = a[f.sort], y = b[f.sort];
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * f.dir;
    });
  }

  function notesView() {
    const select = (key, label, values, labelOf = (v) => v) =>
      `<select data-f="${key}" aria-label="${label}"><option value="">${label}: all</option>${values.map((v) =>
        `<option value="${esc(v)}"${filters[key] === v ? " selected" : ""}>${esc(labelOf(v))}</option>`).join("")}</select>`;
    const uniq = (a) => [...new Set(a)].sort();
    return `<h1>All notes</h1>
      <div class="filters">
        <input type="search" data-f="q" value="${esc(filters.q)}" placeholder="Search titles and full text" aria-label="Search">
        ${select("month", "Month", uniq(notes.map((n) => n.date.slice(0, 7))), monthName)}
        ${select("region", "Region", uniq(notes.flatMap((n) => n.regions)))}
        ${select("topic", "Topic", uniq(notes.flatMap((n) => n.topics)))}
        ${select("domain", "Source", uniq(notes.flatMap((n) => n.domains)))}
        ${select("issue", "Audit flag", uniq(notes.flatMap((n) => n.issues)))}
        <label>From <input type="date" data-f="from" value="${filters.from}"></label>
        <label>To <input type="date" data-f="to" value="${filters.to}"></label>
        <button type="button" id="reset">Reset</button>
        <button type="button" id="csv">Export CSV</button>
      </div>
      <div id="results"></div>`;
  }

  function results() {
    const rows = filtered();
    const th = (key, label, cls = "") => `<th class="${cls}" aria-sort="${filters.sort === key ? (filters.dir > 0 ? "ascending" : "descending") : "none"}">
      <button type="button" data-sort="${key}">${label}${filters.sort === key ? (filters.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
    if (!rows.length) {
      document.getElementById("results").innerHTML = `<div class="card empty"><h2>No notes match these filters</h2><p>Try a shorter search or <button type="button" data-reset>clear all filters</button>.</p></div>`;
      return;
    }
    document.getElementById("results").innerHTML = `<p role="status">${rows.length} of ${notes.length} notes</p>
      <div class="card scroll"><table><thead><tr>${th("date", "Date")}${th("title", "Title")}${th("regionText", "Region", "opt")}${th("type", "Coverage", "opt")}${th("words", "Words", "num")}<th class="num opt">Sources</th></tr></thead>
      <tbody>${rows.map((n) => `<tr><td class="date">${fmt(n.date)}</td>
        <td>${noteLink(n)}<div class="excerpt">${esc(n.excerpt)}</div>${n.issues.map((i) => `<span class="tag flag">${esc(i)}</span>`).join("")}</td>
        <td class="opt">${esc(n.regionText || n.regions.join(", "))}</td><td class="opt">${esc(n.type || "—")}</td>
        <td class="num">${n.words}</td><td class="num opt">${n.urls.length}</td></tr>`).join("")}</tbody></table></div>`;
  }

  function exportCsv() {
    // The leading apostrophe stops spreadsheets from treating a cell as a formula.
    const cell = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const head = ["Date", "Title", "Region", "Coverage type", "Topics", "Words", "Source links", "Audit flags", "File"];
    const lines = [head, ...filtered().map((n) => [n.date, n.title, n.regionText, n.type, n.topics.join("; "), n.words, n.urls.join(" "), n.issues.join("; "), n.file])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
    a.download = "krj-blog-notes.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function calendar() {
    const byDate = new Map();
    notes.forEach((n) => byDate.set(n.date, [...(byDate.get(n.date) || []), n]));
    const first = dates()[0], last = dates().at(-1);
    const months = [...new Set(allDays().map((d) => d.slice(0, 7)))].reverse();
    return `<h1>Publishing calendar</h1>
      <p class="legend"><span><i class="sw have"></i>Has a note (number = count when more than one)</span><span><i class="sw gap"></i>Missing day</span><span><i class="sw off"></i>Outside range</span></p>
      <div class="months">${months.map((m) => {
        const [y, mo] = m.split("-").map(Number);
        const lead = (day(m + "-01").getUTCDay() + 6) % 7;
        const total = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        let cells = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => `<span class="dow">${d}</span>`).join("") + "<span></span>".repeat(lead);
        for (let i = 1; i <= total; i++) {
          const d = `${m}-${String(i).padStart(2, "0")}`, list = byDate.get(d);
          if (list) cells += `<a aria-label="${fmt(d)}: ${list.length} note${list.length === 1 ? "" : "s"}" href="${list.length > 1 ? `#/notes?from=${d}&to=${d}` : `#/note/${list[0].id}`}" data-tip="${esc(fmt(d) + ": " + list.map((n) => n.title).join(" · "))}">${i}${list.length > 1 ? `<small> ×${list.length}</small>` : ""}</a>`;
          else cells += d < first || d > last ? `<span class="off">${i}</span>` : `<span class="gap" data-tip="${fmt(d)}: no note">${i}</span>`;
        }
        return `<section class="card"><h2>${monthName(m)}</h2><div class="cal">${cells}</div></section>`;
      }).join("")}</div>`;
  }

  function audit() {
    const gaps = missingDays();
    const issues = ranked(notes.flatMap((n) => n.issues));
    const flagged = notes.filter((n) => n.issues.length);
    return `<h1>Content audit</h1>
      <p>Automatic structural checks. They do not verify that facts or links are correct.</p>
      <div class="grid">
        ${bars("Flags by type", issues, "issue")}
        <section class="card"><h2>Missing days (${gaps.length})</h2>${gaps.map((d) => `<span class="tag">${fmt(d)}</span>`).join("") || "No gaps."}</section>
      </div>
      <section class="card scroll"><h2>Flagged notes (${flagged.length})</h2><table><thead><tr><th>Date</th><th>Note</th><th>Flags</th></tr></thead>
      <tbody>${flagged.map((n) => `<tr><td class="date">${fmt(n.date)}</td><td>${noteLink(n)}</td><td>${n.issues.map((i) => `<span class="tag flag">${esc(i)}</span>`).join("")}</td></tr>`).join("")}</tbody></table></section>`;
  }

  function sources() {
    const domains = ranked(notes.flatMap((n) => n.domains));
    return `<h1>Sources</h1>
      ${bars("Notes citing each site (top 15)", domains.slice(0, 15), "domain")}
      <section class="card scroll"><h2>All sites (${domains.length})</h2><table><thead><tr><th>Site</th><th class="num">Notes</th></tr></thead>
      <tbody>${domains.map(([d, v]) => `<tr><td><a href="#/notes?domain=${encodeURIComponent(d)}">${esc(d)}</a></td><td class="num">${v}</td></tr>`).join("")}</tbody></table></section>`;
  }

  function reader(id) {
    const i = notes.findIndex((n) => n.id === id);
    if (i < 0) return `<h1>Note not found</h1><a href="#/notes">Back to all notes</a>`;
    const n = notes[i], newer = notes[i - 1], older = notes[i + 1];
    document.title = n.title + " · KRJ Blog Archive";
    return `<article>
      <div class="pager"><span>${older ? `<a href="#/note/${older.id}">← Older</a>` : ""}</span><a href="#/notes">All notes</a><span>${newer ? `<a href="#/note/${newer.id}">Newer →</a>` : ""}</span></div>
      <div class="card"><h1>${esc(n.title)}</h1>
      <dl><dt>Archive date</dt><dd>${fmt(n.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</dd>
      ${n.meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${inline(v)}</dd>`).join("")}
      <dt>Length</dt><dd>${n.words} words, about ${Math.max(1, Math.round(n.words / 220))} min</dd>
      <dt>File</dt><dd>daily-notes/${esc(n.file)}</dd></dl>
      <p>${[...n.regions, ...n.topics].map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${n.issues.map((x) => `<span class="tag flag">${esc(x)}</span>`).join("")}</p>
      ${markdown(n.body)}</div></article>`;
  }

  /* ---------- routing and events ---------- */
  function route() {
    const [path, query] = (location.hash.slice(2) || "overview").split("?");
    const [view, id] = path.split("/");
    // A link such as #/notes?region=India starts from a clean filter set.
    if (query) {
      Object.keys(filters).forEach((k) => { if (k !== "sort" && k !== "dir") filters[k] = ""; });
      new URLSearchParams(query).forEach((v, k) => { if (k in filters) filters[k] = v; });
    }
    const views = { overview, notes: notesView, calendar, audit, sources };
    const names = { notes: "Notes", calendar: "Calendar", audit: "Audit", sources: "Sources" };
    app.innerHTML = view === "note" ? reader(decodeURIComponent(id || "")) : (views[view] || overview)();
    if (view === "notes") results();
    document.title = (view === "note" ? "Note" : names[view] || "Overview") + " · KRJ Blog Archive";
    document.querySelectorAll("nav a").forEach((a) => a.toggleAttribute("aria-current", a.hash === "#/" + (view === "note" ? "notes" : view)));
    tip.hidden = true;
    window.scrollTo(0, 0);
  }

  function onInput(e) {
    const key = e.target.dataset.f;
    if (!key) return;
    filters[key] = e.target.value;
    results();
  }
  app.addEventListener("input", onInput);
  app.addEventListener("click", (e) => {
    const sort = e.target.closest("[data-sort]");
    if (sort) {
      const k = sort.dataset.sort;
      filters.dir = filters.sort === k ? -filters.dir : k === "date" || k === "words" ? -1 : 1;
      filters.sort = k;
      results();
    } else if (e.target.id === "csv") exportCsv();
    else if (e.target.id === "reset" || e.target.closest("[data-reset]")) {
      Object.assign(filters, { q: "", month: "", region: "", topic: "", issue: "", domain: "", from: "", to: "", sort: "date", dir: -1 });
      history.replaceState(null, "", "#/notes");
      route();
    }
  });
  document.addEventListener("mousemove", (e) => {
    const el = e.target.closest?.("[data-tip]");
    tip.hidden = !el;
    if (!el) return;
    tip.textContent = el.dataset.tip;
    tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px";
    tip.style.top = e.clientY + 14 + "px";
  });

  const store = (v) => { try { return v ? localStorage.setItem("theme", v) : localStorage.getItem("theme"); } catch { return null; } };
  const themeBtn = document.getElementById("theme");
  const isDark = () => {
    const root = document.documentElement;
    return root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const paintTheme = () => {
    themeBtn.textContent = isDark() ? "☀ Light" : "☾ Dark";
    themeBtn.setAttribute("aria-label", isDark() ? "Switch to light theme" : "Switch to dark theme");
  };
  if (store()) document.documentElement.dataset.theme = store();
  paintTheme();
  themeBtn.addEventListener("click", () => {
    store((document.documentElement.dataset.theme = isDark() ? "light" : "dark"));
    paintTheme();
  });

  // Tooltips also appear on keyboard focus, not only on mouse hover.
  const showTip = (el) => {
    tip.textContent = el.dataset.tip;
    const r = el.getBoundingClientRect();
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8)) + "px";
    tip.style.top = r.bottom + 8 + "px";
  };
  document.addEventListener("focusin", (e) => { const el = e.target.closest?.("[data-tip]"); if (el) showTip(el); });
  document.addEventListener("focusout", () => { tip.hidden = true; });

  async function start() {
    const embedded = document.getElementById("data");
    const data = embedded ? JSON.parse(embedded.textContent) : await (await fetch("data.json", { cache: "no-cache" })).json();
    notes = data.notes;
    if (!notes.length) { app.textContent = "No notes found."; return; }
    document.getElementById("foot").innerHTML = `Built ${new Date(data.built).toLocaleString("en-GB")}` +
      (embedded ? " · offline copy" : ` · <a href="krj-blog-archive.html" download>Download offline copy</a>`);
    addEventListener("hashchange", route);
    route();
    if (!embedded && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  start().catch((err) => { app.textContent = "Could not load the archive: " + err.message; });
})();
