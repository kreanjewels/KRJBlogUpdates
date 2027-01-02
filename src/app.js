(() => {
  "use strict";
  const app = document.getElementById("app");
  const tip = document.getElementById("tip");
  const PAGE = 50;
  const SIZES = [0.9, 1, 1.12, 1.25];
  const FILTER_KEYS = ["q", "month", "region", "topic", "issue", "domain", "status", "from", "to"];
  const FILTER_NAMES = { q: "Search", month: "Month", region: "Region", topic: "Topic", domain: "Source", issue: "Flag", status: "Status", from: "From", to: "To" };
  const STATUS = { unread: "Unread", read: "Read", saved: "Saved" };

  let notes = [];
  let shown = PAGE;
  let navOlder = null, navNewer = null;
  const filters = { q: "", month: "", region: "", topic: "", issue: "", domain: "", status: "", from: "", to: "", sort: "date", dir: -1 };

  /* ---------- per-viewer state (localStorage, safe if unavailable) ---------- */
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const persist = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
  const read = new Set(load("krj-read", []));
  const saved = new Set(load("krj-saved", []));
  const prefs = Object.assign({ size: 1 }, load("krj-prefs", {}));
  const toggleIn = (set, key, id) => { set.has(id) ? set.delete(id) : set.add(id); persist(key, [...set]); };

  /* ---------- helpers ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const day = (iso) => new Date(iso + "T00:00:00Z");
  const iso = (d) => d.toISOString().slice(0, 10);
  const fmt = (s, o = { day: "numeric", month: "short", year: "numeric" }) => day(s).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
  const monthName = (m) => fmt(m + "-01", { month: "long", year: "numeric" });
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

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
  // `heads` collects headings (with anchor ids) so the reader can build a table of contents.
  function markdown(text, heads = []) {
    let html = "", list = "", item = null, para = [];
    const flushItem = () => { if (item !== null) html += `<li>${inline(item)}</li>`; item = null; };
    const closeList = () => { flushItem(); if (list) html += `</${list}>`; list = ""; };
    const flushPara = () => { if (para.length) html += `<p>${inline(para.join("\n"))}</p>`; para = []; };
    for (const line of text.split("\n")) {
      const heading = line.match(/^(#{2,4})\s+(.*)/);
      const li = line.match(/^(?:([-*])|\d+\.)\s+(.*)/);
      if (!line.trim()) { flushPara(); flushItem(); }
      else if (heading) {
        flushPara(); closeList();
        const lvl = heading[1].length, id = `s-${slug(heading[2]) || "section"}-${heads.length}`;
        heads.push({ lvl, text: heading[2], id });
        html += `<h${lvl} id="${id}">${inline(heading[2])}</h${lvl}>`;
      }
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

  /* ---------- shared data ---------- */
  const dates = () => [...new Set(notes.map((n) => n.date))].sort();
  function allDays() {
    const d = dates(), out = [];
    for (let t = day(d[0]); t <= day(d.at(-1)); t.setUTCDate(t.getUTCDate() + 1)) out.push(iso(t));
    return out;
  }
  const missingDays = () => { const have = new Set(dates()); return allDays().filter((d) => !have.has(d)); };
  function streaks() {
    const have = new Set(dates()), all = allDays();
    let best = 0, run = 0, gap = 0, bestGap = 0;
    for (const d of all) {
      if (have.has(d)) { run++; best = Math.max(best, run); gap = 0; }
      else { run = 0; gap++; bestGap = Math.max(bestGap, gap); }
    }
    let current = 0;
    for (let i = all.length - 1; i >= 0 && have.has(all[i]); i--) current++;
    return { current, best, bestGap };
  }
  const ranked = (list) => [...count(list)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const uniq = (a) => [...new Set(a)].sort();
  const noteLink = (n) => `<a href="#/note/${n.id}">${esc(n.title)}</a>`;
  const tile = (value, label) => `<div class="card tile"><b>${value}</b><span>${label}</span></div>`;
  const dot = (n) => (read.has(n.id) ? "" : `<span class="dot" title="Unread" aria-label="Unread"></span>`);
  const star = (n) => `<button type="button" class="star" data-save="${n.id}" aria-pressed="${saved.has(n.id)}" aria-label="${saved.has(n.id) ? "Remove from saved" : "Save note"}" title="${saved.has(n.id) ? "Saved" : "Save"}">${saved.has(n.id) ? "★" : "☆"}</button>`;

  // Horizontal single-series bars; each one links to the matching filtered list.
  function bars(title, entries, key, labelOf = (k) => k) {
    const max = Math.max(1, ...entries.map((e) => e[1]));
    const rows = entries.map(([k, v]) =>
      `<a class="bar" href="#/notes?${key}=${encodeURIComponent(k)}" data-tip="${esc(labelOf(k))}: ${plural(v, "note")}">` +
      `<span>${esc(labelOf(k))}</span><span><i style="width:${(v / max) * 100}%"></i></span><b>${v}</b></a>`).join("");
    return `<section class="card"><h2>${title}</h2>${rows || "Nothing to show."}</section>`;
  }

  /* ---------- views ---------- */
  function overview() {
    const words = notes.reduce((s, n) => s + n.words, 0);
    const days = allDays().length, covered = dates().length;
    const months = [...count(notes.map((n) => n.date.slice(0, 7)))].sort();
    const flagged = notes.filter((n) => n.issues.length).length;
    const s = streaks();
    const next = notes.find((n) => !read.has(n.id));     // notes are newest first
    const savedNotes = notes.filter((n) => saved.has(n.id));
    return `<div class="page-head"><h1>${fmt(dates()[0])} – ${fmt(dates().at(-1))}</h1>
        <button type="button" data-random>Random note</button></div>
      <div class="grid tiles">
        ${tile(notes.length, "notes published")}
        ${tile(`${covered} / ${days}`, "days covered")}
        ${tile(s.current, "day streak now")}
        ${tile(s.best, "longest streak")}
        ${tile(s.bestGap, "longest gap (days)")}
        ${tile(words.toLocaleString("en-GB"), "words")}
        ${tile(Math.round(words / notes.length), "average words per note")}
        ${tile(`${read.size} / ${notes.length}`, "notes you have read")}
        ${tile(flagged, `<a href="#/audit">notes with audit flags</a>`)}
      </div>
      <div class="grid">
        <section class="card feature"><h2>${next ? "Continue reading" : "All caught up"}</h2>
          ${next
            ? `<p class="kicker">${fmt(next.date)}</p><p class="lede">${noteLink(next)}</p><p class="excerpt">${esc(next.excerpt)}</p><a class="btn" href="#/note/${next.id}">Read now →</a>`
            : `<p>You have read every note in the archive.</p>`}</section>
        <section class="card"><h2>Saved (${savedNotes.length})</h2>
          ${savedNotes.slice(0, 8).map((n) => `<p>${fmt(n.date)}<br>${noteLink(n)}</p>`).join("") || "<p>Star a note in the list or in the reader to keep it here.</p>"}</section>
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
      const st = !f.status || (f.status === "saved" ? saved.has(n.id) : f.status === "read" ? read.has(n.id) : !read.has(n.id));
      return terms.every((t) => hay.includes(t)) && st &&
        (!f.month || n.date.startsWith(f.month)) && (!f.from || n.date >= f.from) && (!f.to || n.date <= f.to) &&
        (!f.region || n.regions.includes(f.region)) && (!f.topic || n.topics.includes(f.topic)) &&
        (!f.domain || n.domains.includes(f.domain)) && (!f.issue || n.issues.includes(f.issue));
    }).sort((a, b) => {
      const x = a[f.sort], y = b[f.sort];
      return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * f.dir;
    });
  }

  function chips() {
    const shownChips = FILTER_KEYS.filter((k) => filters[k]).map((k) => {
      const v = k === "month" ? monthName(filters[k]) : k === "status" ? STATUS[filters[k]] : filters[k];
      return `<button type="button" class="chip" data-clear="${k}" aria-label="Remove ${FILTER_NAMES[k]} filter">${esc(FILTER_NAMES[k])}: ${esc(v)} <span aria-hidden="true">×</span></button>`;
    });
    return shownChips.length ? shownChips.join("") + `<button type="button" class="chip chip-clear" data-reset>Clear all</button>` : "";
  }

  function notesView() {
    const select = (key, label, values, labelOf = (v) => v) =>
      `<select data-f="${key}" aria-label="${label}"><option value="">${label}: all</option>${values.map((v) =>
        `<option value="${esc(v)}"${filters[key] === v ? " selected" : ""}>${esc(labelOf(v))}</option>`).join("")}</select>`;
    const status = `<select data-f="status" aria-label="Read status">${[["", "Status: all"], ["unread", "Unread"], ["read", "Read"], ["saved", "Saved"]]
      .map(([v, l]) => `<option value="${v}"${filters.status === v ? " selected" : ""}>${l}</option>`).join("")}</select>`;
    return `<div class="page-head"><h1>All notes</h1><button type="button" data-random>Random note</button></div>
      <div class="filters" role="search">
        <input type="search" data-f="q" value="${esc(filters.q)}" placeholder="Search titles and full text (press /)" aria-label="Search">
        ${select("month", "Month", uniq(notes.map((n) => n.date.slice(0, 7))), monthName)}
        ${select("region", "Region", uniq(notes.flatMap((n) => n.regions)))}
        ${select("topic", "Topic", uniq(notes.flatMap((n) => n.topics)))}
        ${select("domain", "Source", uniq(notes.flatMap((n) => n.domains)))}
        ${select("issue", "Audit flag", uniq(notes.flatMap((n) => n.issues)))}
        ${status}
        <label>From <input type="date" data-f="from" value="${filters.from}"></label>
        <label>To <input type="date" data-f="to" value="${filters.to}"></label>
        <button type="button" id="reset">Reset</button>
        <button type="button" id="csv">Export CSV</button>
      </div>
      <div class="chips" id="chips">${chips()}</div>
      <div id="results"></div>`;
  }

  function results() {
    const rows = filtered();
    const box = document.getElementById("results");
    const th = (key, label, cls = "") => `<th class="${cls}" aria-sort="${filters.sort === key ? (filters.dir > 0 ? "ascending" : "descending") : "none"}">
      <button type="button" data-sort="${key}">${label}${filters.sort === key ? (filters.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
    document.getElementById("chips").innerHTML = chips();
    if (!rows.length) {
      box.innerHTML = `<div class="card empty"><h2>No notes match these filters</h2><p>Try a shorter search or <button type="button" data-reset>clear all filters</button>.</p></div>`;
      return;
    }
    const visible = rows.slice(0, shown);
    const more = rows.length - shown;
    box.innerHTML = `<p role="status" class="count">${rows.length} of ${notes.length} notes${more > 0 ? ` · showing the first ${shown}` : ""}</p>
      <div class="card scroll"><table><thead><tr><th class="star-h"><span class="sr">Saved</span></th>${th("date", "Date")}${th("title", "Title")}${th("regionText", "Region", "opt")}${th("type", "Coverage", "opt")}${th("words", "Words", "num")}<th class="num opt">Sources</th></tr></thead>
      <tbody>${visible.map((n) => `<tr class="${read.has(n.id) ? "" : "is-unread"}"><td class="star-c">${star(n)}</td><td class="date">${fmt(n.date)}</td>
        <td>${dot(n)}${noteLink(n)}<div class="excerpt">${esc(n.excerpt)}</div>${n.issues.map((i) => `<span class="tag flag">${esc(i)}</span>`).join("")}</td>
        <td class="opt">${esc(n.regionText || n.regions.join(", "))}</td><td class="opt">${esc(n.type || "—")}</td>
        <td class="num">${n.words}</td><td class="num opt">${n.urls.length}</td></tr>`).join("")}</tbody></table></div>
      ${more > 0 ? `<div class="more"><button type="button" data-more>Show ${Math.min(PAGE, more)} more (${more} left)</button></div>` : ""}`;
  }

  function syncUrl() {
    const p = new URLSearchParams();
    FILTER_KEYS.forEach((k) => { if (filters[k]) p.set(k, filters[k]); });
    history.replaceState(null, "", "#/notes" + (p.toString() ? "?" + p : ""));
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
    toast(`Exported ${plural(lines.length - 1, "note")}`);
  }

  function calendar() {
    const byDate = new Map();
    notes.forEach((n) => byDate.set(n.date, [...(byDate.get(n.date) || []), n]));
    const first = dates()[0], last = dates().at(-1);
    const months = [...new Set(allDays().map((d) => d.slice(0, 7)))].reverse();
    const s = streaks();
    return `<div class="page-head"><h1>Publishing calendar</h1></div>
      <div class="grid tiles">${tile(s.current, "day streak now")}${tile(s.best, "longest streak")}${tile(s.bestGap, "longest gap (days)")}${tile(months.length, "months covered")}</div>
      <p class="legend"><span><i class="sw have"></i>Has a note (number = count when more than one)</span><span><i class="sw gap"></i>Missing day</span><span><i class="sw off"></i>Outside range</span></p>
      <div class="chips jump" aria-label="Jump to month">${months.map((m) => `<button type="button" class="chip" data-jump="m-${m}">${esc(fmt(m + "-01", { month: "short", year: "2-digit" }))}</button>`).join("")}</div>
      <div class="months">${months.map((m) => {
        const [y, mo] = m.split("-").map(Number);
        const lead = (day(m + "-01").getUTCDay() + 6) % 7;
        const total = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        let cells = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => `<span class="dow">${d}</span>`).join("") + "<span></span>".repeat(lead);
        for (let i = 1; i <= total; i++) {
          const d = `${m}-${String(i).padStart(2, "0")}`, list = byDate.get(d);
          if (list) cells += `<a aria-label="${fmt(d)}: ${plural(list.length, "note")}" href="${list.length > 1 ? `#/notes?from=${d}&to=${d}` : `#/note/${list[0].id}`}" data-tip="${esc(fmt(d) + ": " + list.map((n) => n.title).join(" · "))}">${i}${list.length > 1 ? `<small> ×${list.length}</small>` : ""}</a>`;
          else cells += d < first || d > last ? `<span class="off">${i}</span>` : `<span class="gap" data-tip="${fmt(d)}: no note">${i}</span>`;
        }
        return `<section class="card" id="m-${m}"><h2>${monthName(m)}</h2><div class="cal">${cells}</div></section>`;
      }).join("")}</div>`;
  }

  function audit() {
    const gaps = missingDays();
    const issues = ranked(notes.flatMap((n) => n.issues));
    const flagged = notes.filter((n) => n.issues.length);
    const noLinks = notes.filter((n) => !n.urls.length).length;
    return `<div class="page-head"><h1>Content audit</h1></div>
      <p>Automatic structural checks. They do not verify that facts or links are correct.</p>
      <div class="grid tiles">${tile(flagged.length, "notes with flags")}${tile(gaps.length, "missing days")}${tile(noLinks, "notes without links")}</div>
      <div class="grid">
        ${bars("Flags by type", issues, "issue")}
        <section class="card"><h2>Missing days (${gaps.length})</h2>${gaps.map((d) => `<span class="tag">${fmt(d)}</span>`).join("") || "No gaps."}</section>
      </div>
      <section class="card scroll"><h2>Flagged notes (${flagged.length})</h2><table><thead><tr><th>Date</th><th>Note</th><th>Flags</th></tr></thead>
      <tbody>${flagged.map((n) => `<tr><td class="date">${fmt(n.date)}</td><td>${noteLink(n)}</td><td>${n.issues.map((i) => `<span class="tag flag">${esc(i)}</span>`).join("")}</td></tr>`).join("")}</tbody></table></section>`;
  }

  function sources() {
    const domains = ranked(notes.flatMap((n) => n.domains));
    return `<div class="page-head"><h1>Sources</h1></div>
      ${bars("Notes citing each site (top 15)", domains.slice(0, 15), "domain")}
      <section class="card scroll"><div class="section-head"><h2>All sites (${domains.length})</h2>
        <input type="search" id="srcq" placeholder="Filter sites" aria-label="Filter sites"></div>
      <table><thead><tr><th>Site</th><th class="num">Notes</th></tr></thead>
      <tbody id="srcBody">${domains.map(([d, v]) => `<tr data-name="${esc(d.toLowerCase())}"><td><a href="#/notes?domain=${encodeURIComponent(d)}">${esc(d)}</a></td><td class="num">${v}</td></tr>`).join("")}</tbody></table></section>`;
  }

  function reader(id) {
    const i = notes.findIndex((n) => n.id === id);
    if (i < 0) return `<h1>Note not found</h1><a href="#/notes">Back to all notes</a>`;
    const n = notes[i];
    navNewer = notes[i - 1] || null;
    navOlder = notes[i + 1] || null;
    read.add(n.id);
    persist("krj-read", [...read]);
    document.title = n.title + " · KRJ Blog Archive";
    const heads = [];
    const body = markdown(n.body, heads);
    const toc = heads.length > 1
      ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ol>${heads.map((h) => `<li class="l${h.lvl}"><a href="#${h.id}" data-anchor="${h.id}">${esc(h.text)}</a></li>`).join("")}</ol></nav>`
      : "";
    const mins = Math.max(1, Math.round(n.words / 220));
    const isSaved = saved.has(n.id);
    return `<div class="reader-tools" role="toolbar" aria-label="Reading tools">
        <button type="button" data-fs="-1" aria-label="Smaller text" ${prefs.size === 0 ? "disabled" : ""}>A−</button>
        <button type="button" data-fs="1" aria-label="Larger text" ${prefs.size === SIZES.length - 1 ? "disabled" : ""}>A+</button>
        <button type="button" data-save="${n.id}" aria-pressed="${isSaved}">${isSaved ? "★ Saved" : "☆ Save"}</button>
        <button type="button" data-copy>Copy link</button>
        <button type="button" data-print>Print</button>
      </div>
      <article style="font-size:${SIZES[prefs.size]}em">
      <div class="pager"><span>${navOlder ? `<a href="#/note/${navOlder.id}" title="Shortcut: [">← Older</a>` : ""}</span><a href="#/notes">All notes</a><span>${navNewer ? `<a href="#/note/${navNewer.id}" title="Shortcut: ]">Newer →</a>` : ""}</span></div>
      <div class="card"><h1>${esc(n.title)}</h1>
      <dl><dt>Archive date</dt><dd>${fmt(n.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</dd>
      ${n.meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${inline(v)}</dd>`).join("")}
      <dt>Length</dt><dd>${n.words} words, about ${mins} min read</dd>
      <dt>File</dt><dd>daily-notes/${esc(n.file)}</dd></dl>
      <p>${[...n.regions, ...n.topics].map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${n.issues.map((x) => `<span class="tag flag">${esc(x)}</span>`).join("")}</p>
      ${toc}
      <div class="prose">${body}</div></div></article>`;
  }

  /* ---------- routing ---------- */
  const views = { overview, notes: notesView, calendar, audit, sources };
  const titles = { notes: "Notes", calendar: "Calendar", audit: "Audit", sources: "Sources" };

  // Draws the current view from the URL and the saved filters. It never changes the scroll position.
  function render() {
    const [path] = (location.hash.slice(2) || "overview").split("?");
    const [view, id] = path.split("/");
    navOlder = navNewer = null;
    app.innerHTML = view === "note" ? reader(decodeURIComponent(id || "")) : (views[view] || overview)();
    if (view === "notes") results();
    document.title = (view === "note" ? "Note" : titles[view] || "Overview") + " · KRJ Blog Archive";
    document.querySelectorAll("nav a").forEach((a) => a.toggleAttribute("aria-current", a.hash === "#/" + (view === "note" ? "notes" : view)));
    tip.hidden = true;
    onScroll();
  }

  // Runs on navigation: a link such as #/notes?region=India starts from a clean filter set.
  function route() {
    const [, query] = (location.hash.slice(2) || "overview").split("?");
    if (query) {
      FILTER_KEYS.forEach((k) => { filters[k] = ""; });
      new URLSearchParams(query).forEach((v, k) => { if (FILTER_KEYS.includes(k)) filters[k] = v; });
      shown = PAGE;
    }
    render();
    window.scrollTo(0, 0);
  }

  function resetFilters() {
    Object.assign(filters, { q: "", month: "", region: "", topic: "", issue: "", domain: "", status: "", from: "", to: "", sort: "date", dir: -1 });
    shown = PAGE;
    history.replaceState(null, "", "#/notes");
  }

  function goRandom() {
    if (notes.length) location.hash = "#/note/" + notes[Math.floor(Math.random() * notes.length)].id;
  }

  function filterSources(q) {
    const term = q.trim().toLowerCase();
    document.querySelectorAll("#srcBody tr").forEach((tr) => { tr.hidden = !tr.dataset.name.includes(term); });
  }

  /* ---------- events ---------- */
  function onInput(e) {
    if (e.target.id === "srcq") return filterSources(e.target.value);
    const key = e.target.dataset.f;
    if (!key) return;
    filters[key] = e.target.value;
    shown = PAGE;
    syncUrl();
    results();
  }
  app.addEventListener("input", onInput);
  app.addEventListener("change", (e) => { if (e.target.dataset.f) onInput(e); });

  app.addEventListener("click", (e) => {
    const t = e.target;
    const sort = t.closest("[data-sort]");
    if (sort) {
      const k = sort.dataset.sort;
      filters.dir = filters.sort === k ? -filters.dir : k === "date" || k === "words" ? -1 : 1;
      filters.sort = k;
      results();
      return;
    }
    const save = t.closest("[data-save]");
    if (save) {
      toggleIn(saved, "krj-saved", save.dataset.save);
      toast(saved.has(save.dataset.save) ? "Saved" : "Removed from saved");
      return render();
    }
    const clear = t.closest("[data-clear]");
    if (clear) { filters[clear.dataset.clear] = ""; shown = PAGE; syncUrl(); return render(); }
    if (t.closest("[data-more]")) { shown += PAGE; return results(); }
    if (t.closest("[data-reset]") || t.id === "reset") { resetFilters(); return render(); }
    if (t.closest("[data-random]")) return goRandom();
    if (t.id === "csv") return exportCsv();
    const fs = t.closest("[data-fs]");
    if (fs) { prefs.size = Math.min(SIZES.length - 1, Math.max(0, prefs.size + Number(fs.dataset.fs))); persist("krj-prefs", prefs); return render(); }
    if (t.closest("[data-copy]")) {
      navigator.clipboard?.writeText(location.href).then(() => toast("Link copied"), () => toast("Could not copy link"));
      return;
    }
    if (t.closest("[data-print]")) return window.print();
    const anchor = t.closest("[data-anchor]");
    if (anchor) { e.preventDefault(); document.getElementById(anchor.dataset.anchor)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const jump = t.closest("[data-jump]");
    if (jump) { document.getElementById(jump.dataset.jump)?.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });

  document.addEventListener("mousemove", (e) => {
    const el = e.target.closest?.("[data-tip]");
    tip.hidden = !el;
    if (!el) return;
    tip.textContent = el.dataset.tip;
    tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px";
    tip.style.top = e.clientY + 14 + "px";
  });

  /* ---------- theme ---------- */
  const themeBtn = document.getElementById("theme");
  const isDark = () => {
    const root = document.documentElement;
    return root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const paintTheme = () => {
    themeBtn.textContent = isDark() ? "☀ Light" : "☾ Dark";
    themeBtn.setAttribute("aria-label", isDark() ? "Switch to light theme" : "Switch to dark theme");
  };
  function toggleTheme() {
    const next = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* ignore */ }
    paintTheme();
  }
  try { if (localStorage.getItem("theme")) document.documentElement.dataset.theme = localStorage.getItem("theme"); } catch { /* ignore */ }
  paintTheme();
  themeBtn.addEventListener("click", toggleTheme);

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

  /* ---------- keyboard shortcuts ---------- */
  let help = null;
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !help || help.open) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key === "/") {
      e.preventDefault();
      const q = document.querySelector('[data-f="q"]');
      if (q) return q.focus();
      location.hash = "#/notes";
      setTimeout(() => document.querySelector('[data-f="q"]')?.focus(), 50);
    } else if (e.key === "?") help.showModal();
    else if (e.key === "t") toggleTheme();
    else if (e.key === "r") goRandom();
    else if (e.key === "[" && navOlder) location.hash = "#/note/" + navOlder.id;
    else if (e.key === "]" && navNewer) location.hash = "#/note/" + navNewer.id;
  });

  /* ---------- page chrome: toast, progress, back-to-top, help ---------- */
  let toastTimer;
  const toastEl = document.createElement("div");
  toastEl.id = "toast"; toastEl.setAttribute("role", "status");
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("on"), 2200);
  }

  const progress = document.createElement("div");
  progress.id = "progress"; progress.setAttribute("aria-hidden", "true");
  const toTop = document.createElement("button");
  toTop.id = "top"; toTop.type = "button"; toTop.textContent = "↑ Top"; toTop.setAttribute("aria-label", "Back to top");
  toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

  function onScroll() {
    const max = document.documentElement.scrollHeight - innerHeight;
    const ratio = max > 0 ? scrollY / max : 0;
    progress.style.transform = `scaleX(${document.querySelector("article") ? ratio : 0})`;
    toTop.classList.toggle("on", scrollY > 600);
  }

  function buildHelp() {
    help = document.createElement("dialog");
    help.id = "help";
    help.setAttribute("aria-labelledby", "help-title");
    help.innerHTML = `<h2 id="help-title">Keyboard shortcuts</h2>
      <dl class="keys">
        <dt><kbd>/</kbd></dt><dd>Search notes</dd>
        <dt><kbd>r</kbd></dt><dd>Open a random note</dd>
        <dt><kbd>t</kbd></dt><dd>Toggle light / dark theme</dd>
        <dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>Older / newer note while reading</dd>
        <dt><kbd>?</kbd></dt><dd>Show this help</dd>
      </dl>
      <button type="button" data-close>Close</button>`;
    help.addEventListener("click", (e) => { if (e.target === help || e.target.dataset.close !== undefined) help.close(); });
    document.body.append(help);
  }

  /* ---------- start ---------- */
  async function start() {
    const embedded = document.getElementById("data");
    const data = embedded ? JSON.parse(embedded.textContent) : await (await fetch("data.json", { cache: "no-cache" })).json();
    notes = data.notes;
    if (!notes.length) { app.textContent = "No notes found."; return; }
    document.getElementById("foot").innerHTML = `Built ${new Date(data.built).toLocaleString("en-GB")}` +
      (embedded ? " · offline copy" : ` · <a href="krj-blog-archive.html" download>Download offline copy</a>`) +
      ` · Press <kbd>?</kbd> for shortcuts`;
    document.body.append(progress, toTop, toastEl);
    buildHelp();
    addEventListener("hashchange", route);
    addEventListener("scroll", onScroll, { passive: true });
    route();
    if (!embedded && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  start().catch((err) => { app.textContent = "Could not load the archive: " + err.message; });
})();
