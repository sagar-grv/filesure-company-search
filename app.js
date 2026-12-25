/* FileSure company search — plain JS, no build step.
   Data: window.COMPANIES from assets/companies.js (600 rows from companies.csv). */

(function () {
  "use strict";

  var DATA = (window.COMPANIES || []).slice();
  var PAGE = 40;

  /* ---------- text helpers ---------- */

  function normalize(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function compactOf(s) {
    return normalize(s).replace(/ /g, "");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Damerau-Levenshtein distance with an early exit. */
  function distance(a, b, max) {
    if (a === b) return 0;
    var al = a.length, bl = b.length;
    if (!al) return bl;
    if (!bl) return al;
    if (Math.abs(al - bl) > max) return max + 1;
    var prev2 = null, prev = new Array(bl + 1), cur = new Array(bl + 1), i, j;
    for (j = 0; j <= bl; j++) prev[j] = j;
    for (i = 1; i <= al; i++) {
      cur[0] = i;
      var rowMin = cur[0];
      for (j = 1; j <= bl; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          v = Math.min(v, prev2[j - 2] + 1);
        }
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      prev2 = prev; prev = cur; cur = new Array(bl + 1);
    }
    return prev[bl];
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    var max = Math.max(a.length, b.length);
    return 1 - distance(a, b, Math.ceil(max * 0.6)) / max;
  }

  /* How much a single query token counts as matching one word. */
  function wordScore(token, word) {
    if (!word) return 0;
    if (token === word) return 1;
    var t = token.length;
    if (t <= 2) return word.indexOf(token) === 0 ? 0.88 : 0;
    if (word.indexOf(token) === 0) return 0.97;
    if (word.indexOf(token) > 0) return 0.9;
    var floor = t <= 3 ? 0.86 : t === 4 ? 0.8 : t === 5 ? 0.76 : 0.7;
    if (Math.abs(word.length - t) > Math.ceil(t * 0.5)) return 0;
    var sim = similarity(token, word);
    return sim >= floor ? sim * 0.92 : 0;
  }

  /* Best score of a token across a whole field (phrase match beats word match). */
  function fieldScore(token, fieldNorm, fieldCompact) {
    if (!fieldNorm) return 0;
    if (fieldCompact === token) return 1;
    if (fieldCompact.indexOf(token) === 0) return 0.98;
    if (token.length >= 3 && fieldCompact.indexOf(token) > 0) return 0.92;
    var words = fieldNorm.split(" "), best = 0;
    for (var i = 0; i < words.length; i++) {
      var s = wordScore(token, words[i]);
      if (s > best) best = s;
      if (best === 1) break;
    }
    /* Also allow a token to match across two adjacent words ("everlinefoods"). */
    if (best < 0.7 && words.length > 1) {
      var joined = fieldCompact;
      var sim = similarity(token, joined);
      if (sim >= 0.72 && Math.abs(joined.length - token.length) <= 6) best = sim * 0.9;
    }
    return best;
  }

  /* ---------- index ---------- */

  var nameCounts = Object.create(null);

  DATA.forEach(function (c, i) {
    c.id = i;
    c.nameN = normalize(c.name);
    c.oldN = normalize(c.old_name || "");
    c.numN = compactOf(c.company_number);
    c.numRaw = String(c.company_number || "");
    c.nameWords = c.nameN ? c.nameN.split(" ") : [];
    c.capital = parseInt(c.paid_up_capital_inr, 10) || 0;
    nameCounts[c.nameN] = (nameCounts[c.nameN] || 0) + 1;
  });

  var STATES = Array.from(new Set(DATA.map(function (c) { return c.state; }))).sort();
  var STATUSES = ["Active", "Amalgamated", "Strike Off", "Under Liquidation"];

  /* ---------- search ---------- */

  function scoreCompany(c, tokens, queryCompact) {
    var total = 0;
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      var s;
      if (t.length <= 2) {
        /* One or two letters only ever match the first word of a name, never a
           company number and never a legal suffix: every number starts with U and
           carries an L, and every name ends in Limited, so "u" or "l" would
           otherwise return all 600. */
        s = Math.max(
          wordScore(t, c.nameWords[0] || ""),
          c.oldN ? wordScore(t, c.oldN.split(" ")[0]) * 0.95 : 0
        );
      } else {
        s = Math.max(
          fieldScore(t, c.nameN, compactOf(c.nameN)) * 1.0,
          fieldScore(t, c.oldN, compactOf(c.oldN)) * 0.95,
          fieldScore(t, c.numN, c.numN) * 1.0
        );
      }
      if (s <= 0) return null; /* every token has to land somewhere */
      total += s;
    }
    var score = (total / tokens.length) * 100;
    if (c.numN === queryCompact) score += 120;
    else if (c.numN.indexOf(queryCompact) === 0 && queryCompact.length >= 4) score += 45;
    if (c.nameN === queryCompact) score += 90;
    else if (compactOf(c.nameN).indexOf(queryCompact) === 0) score += 30;
    if (c.oldN && compactOf(c.oldN) === queryCompact) score += 70;
    score -= c.nameWords.length * 0.6;
    return score;
  }

  function queryTokens(query) {
    return normalize(query).split(" ").filter(function (t) { return t.length > 0; });
  }

  /* A query made only of punctuation, emoji or spaces searches for nothing, so it
     is treated as no query at all: the full list, no “600 companies for “---””. */
  function cleanQuery(value) {
    return queryTokens(value).length ? String(value).trim() : "";
  }

  var STOP = { the: 1, and: 1, for: 1, with: 1, that: 1, this: 1, from: 1, have: 1, has: 1, was: 1, were: 1,
    are: 1, is: 1, in: 1, on: 1, of: 1, to: 1, a: 1, an: 1, it: 1, its: 1, or: 1, be: 1, been: 1, called: 1,
    used: 1, now: 1, please: 1, help: 1, me: 1, find: 1, looking: 1, company: 1, companies: 1, something: 1,
    else: 1, entirely: 1, about: 1, thereabouts: 1, after: 1, before: 1, because: 1, name: 1, changed: 1,
    am: 1, i: 1, my: 1, we: 1, want: 1, need: 1, search: 1, called: 1 };

  function bestFieldScore(c, token) {
    return Math.max(
      fieldScore(token, c.nameN, compactOf(c.nameN)),
      fieldScore(token, c.oldN, compactOf(c.oldN)) * 0.9,
      fieldScore(token, c.numN, c.numN)
    );
  }

  /* Fallback for long or partly-noise queries: rank by how many of the
     meaningful words a company matches, so a pasted paragraph still lands. */
  function rankCoverage(tokens) {
    var words = tokens.filter(function (t) { return t.length >= 3 && !STOP[t]; });
    if (!words.length) return [];
    var need = words.length >= 4 ? 2 : 1;
    var out = [];
    for (var i = 0; i < DATA.length; i++) {
      var c = DATA[i], matched = 0, sum = 0;
      for (var j = 0; j < words.length; j++) {
        var sc = bestFieldScore(c, words[j]);
        if (sc > 0) { matched++; sum += sc; }
      }
      if (matched >= need) {
        /* Two query words sitting next to each other in a name are a strong signal. */
        var phrase = 0;
        for (var k = 0; k + 1 < words.length; k++) {
          var pair = words[k] + " " + words[k + 1];
          if (c.nameN.indexOf(pair) >= 0) phrase += 40;
          else if (c.oldN && c.oldN.indexOf(pair) >= 0) phrase += 55;
        }
        out.push({ c: c, matched: matched, score: matched * 100 + sum + phrase });
      }
    }
    out.sort(function (a, b) {
      if (b.matched !== a.matched) return b.matched - a.matched;
      if (b.score !== a.score) return b.score - a.score;
      return a.c.name.localeCompare(b.c.name);
    });
    return out;
  }

  function rankWith(tokens) {
    if (!tokens.length) return [];
    var queryCompact = tokens.join("");
    var hits = [];
    for (var i = 0; i < DATA.length; i++) {
      var s = scoreCompany(DATA[i], tokens, queryCompact);
      if (s !== null) hits.push({ c: DATA[i], score: s });
    }
    hits.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.c.name.localeCompare(b.c.name);
    });
    return hits;
  }

  /* Strict: every word has to land. If that finds nothing, fall back to the
     rarest words in the query, so a pasted paragraph still lands somewhere. */
  function rank(query) {
    var tokens = queryTokens(query);
    if (!tokens.length) return null;
    var strict = rankWith(tokens);
    if (strict.length) return { hits: strict, mode: "strict", used: tokens };

    if (tokens.length >= 2) {
      var covered = rankCoverage(tokens);
      if (covered.length) {
        /* Keep the companies that match the most of the words, within one word of
           the best match. A pasted paragraph otherwise lists hundreds of names
           that share only “india private limited”. */
        var best = covered[0].matched;
        covered = covered.filter(function (r) { return r.matched >= best - 1; });
        return { hits: covered, mode: "partial", used: tokens };
      }
    }
    return { hits: [], mode: "none", used: tokens };
  }

  /* Close names for the "did you mean" row when nothing matched. */
  function nearest(query, limit) {
    var qc = compactOf(query);
    if (!qc) return [];
    var scored = [];
    for (var i = 0; i < DATA.length; i++) {
      var c = DATA[i];
      var best = Math.max(
        similarity(qc, compactOf(c.nameN)),
        c.oldN ? similarity(qc, compactOf(c.oldN)) : 0,
        similarity(qc, c.numN)
      );
      if (best > 0.42) scored.push({ c: c, s: best });
    }
    scored.sort(function (a, b) { return b.s - a.s; });
    var seen = Object.create(null), out = [];
    for (var j = 0; j < scored.length && out.length < limit; j++) {
      var key = scored[j].c.nameN + "|" + scored[j].c.numN;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(scored[j].c);
    }
    return out;
  }

  /* ---------- formatting ---------- */

  function money(n) {
    if (!n) return "—";
    if (n >= 1e7) return "₹" + (n / 1e7).toFixed(n % 1e7 === 0 ? 0 : 2) + " Cr";
    if (n >= 1e5) return "₹" + (n / 1e5).toFixed(n % 1e5 === 0 ? 0 : 2) + " L";
    return "₹" + n.toLocaleString("en-IN");
  }

  function moneyFull(n) {
    return "₹" + (n || 0).toLocaleString("en-IN");
  }

  function dateText(iso) {
    var d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso || "—";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  function badgeClass(status) {
    return "badge badge--" + String(status || "").toLowerCase().replace(/[^a-z]+/g, "-");
  }

  function highlight(text, tokens) {
    var safe = escapeHtml(text);
    if (!tokens || !tokens.length) return safe;
    var pattern = tokens
      .filter(function (t) { return t.length >= 2; })
      .sort(function (a, b) { return b.length - a.length; })
      .map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); })
      .join("|");
    if (!pattern) return safe;
    return safe.replace(new RegExp("(" + pattern + ")", "gi"), "<mark>$1</mark>");
  }

  /* ---------- render ---------- */

  var el = {
    form: document.getElementById("search-form"),
    q: document.getElementById("q"),
    clear: document.getElementById("clear-query"),
    state: document.getElementById("state"),
    status: document.getElementById("status"),
    reset: document.getElementById("reset"),
    count: document.getElementById("count"),
    panel: document.getElementById("panel"),
    list: document.getElementById("list"),
    more: document.getElementById("more"),
    moreBtn: document.getElementById("more-btn")
  };

  var view = { hits: [], shown: PAGE, query: "", state: "", status: "" };

  function fillSelects() {
    STATES.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s; o.textContent = s;
      el.state.appendChild(o);
    });
    STATUSES.forEach(function (s) {
      var n = DATA.filter(function (c) { return c.status === s; }).length;
      var o = document.createElement("option");
      o.value = s; o.textContent = s + " (" + n + ")";
      el.status.appendChild(o);
    });
  }

  function applyFilters(rows) {
    return rows.filter(function (c) {
      if (view.state && c.state !== view.state) return false;
      if (view.status && c.status !== view.status) return false;
      return true;
    });
  }

  function plural(n, one, many) {
    return n === 1 ? one : many;
  }

  function render() {
    var tokens = queryTokens(view.query);
    var result = rank(view.query);
    var rows = result
      ? result.hits.map(function (r) { return r.c; })
      : DATA.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    var filtered = applyFilters(rows);
    view.hits = filtered;

    el.clear.hidden = !el.q.value;
    el.reset.hidden = !(view.query || view.state || view.status);

    /* count line */
    var bits = [];
    if (view.query) {
      bits.push("<strong>" + filtered.length + "</strong> " + plural(filtered.length, "company", "companies") +
        " for <span class=\"count__query\">“" + escapeHtml(view.query) + "”</span>");
    } else {
      bits.push("<strong>" + filtered.length + "</strong> " + plural(filtered.length, "company", "companies"));
      if (!view.state && !view.status) bits.push("<span class=\"count__muted\"> · the full list</span>");
    }
    if (view.state || view.status) {
      var activeNames = [];
      if (view.state) activeNames.push(view.state);
      if (view.status) activeNames.push(view.status);
      bits.push("<span class=\"count__muted\"> · " + escapeHtml(activeNames.join(" · ")) + "</span>");
    }
    if (tokens.length === 1 && tokens[0].length <= 2) {
      bits.push("<span class=\"count__muted\"> · names or former names starting with “" + escapeHtml(tokens[0]) + "”</span>");
    }
    el.count.innerHTML = bits.join("");

    el.list.innerHTML = "";
    el.panel.hidden = true;
    el.panel.className = "panel";
    el.panel.innerHTML = "";
    el.more.hidden = true;

    if (filtered.length === 0) {
      renderNoResults(result);
      return;
    }

    if (result && result.mode === "partial") {
      el.panel.hidden = false;
      el.panel.className = "panel panel--notice";
      el.panel.innerHTML = "<p class=\"notice__text\">No company matches every word you typed, so these are ranked by how many of your words they match. " +
        "Shorten the search to one or two words for an exact answer.</p>";
    }

    var slice = filtered.slice(0, view.shown);
    el.list.innerHTML = slice.map(function (c) {
      var same = nameCounts[c.nameN] - 1;
      var former = c.old_name
        ? "<p class=\"card__former\"><span class=\"label\">Formerly</span> " + highlight(c.old_name, tokens) + "</p>"
        : "";
      var sameLine = same > 0
        ? "<p class=\"card__same\">" +
          "<svg viewBox=\"0 0 16 16\" width=\"14\" height=\"14\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" aria-hidden=\"true\"><circle cx=\"8\" cy=\"8\" r=\"6.2\"></circle><path d=\"M8 5.2v.1M8 7.6v3.2\" stroke-linecap=\"round\"></path></svg>" +
          same + " other " + plural(same, "company has", "companies have") + " this exact name. Check the number, state and date." +
          "</p>"
        : "";
      return "<li class=\"card\">" +
        "<div class=\"card__main\">" +
          "<p class=\"card__name\">" + highlight(c.name, tokens) + "</p>" +
          former +
          "<p class=\"card__meta\">" +
            "<span class=\"card__num\">" + highlight(c.numRaw, tokens) + "</span>" +
            "<span class=\"sep\">·</span><span>" + escapeHtml(c.state) + "</span>" +
            "<span class=\"sep\">·</span><span>Incorporated " + dateText(c.incorporated) + "</span>" +
          "</p>" +
        "</div>" +
        "<div class=\"card__aside\">" +
          "<span class=\"" + badgeClass(c.status) + "\">" + escapeHtml(c.status) + "</span>" +
          "<span class=\"card__money\" title=\"" + escapeHtml(moneyFull(c.capital)) + " paid-up capital\">" +
            "<small>Paid-up</small>" + money(c.capital) +
          "</span>" +
        "</div>" +
        sameLine +
      "</li>";
    }).join("");

    if (filtered.length > slice.length) {
      el.more.hidden = false;
      el.moreBtn.textContent = "Show " + Math.min(PAGE, filtered.length - slice.length) + " more of " + filtered.length;
    }
  }

  function renderNoResults(result) {
    var panel = el.panel;
    panel.hidden = false;
    panel.className = "panel";

    /* Filters on, nothing in them. */
    if (!view.query) {
      panel.innerHTML =
        "<div class=\"panel__icon\">" + iconSearch() + "</div>" +
        "<h3>No companies in this filter</h3>" +
        "<p>Every company in the list sits outside the state or status you picked. Clear the filters to see all 600.</p>" +
        "<div class=\"panel__actions\"><button class=\"btn btn--primary\" data-act=\"reset\">Clear filters</button></div>";
      return;
    }

    var matchedButHidden = result && result.hits ? result.hits.length : 0;
    var longQuery = view.query.length > 48;
    /* “Strike Off” and “Gujarat” are filter values, not names: point at the filter. */
    var qNorm = normalize(view.query);
    var asStatus = STATUSES.filter(function (s) { return normalize(s) === qNorm; })[0];
    var asState = STATES.filter(function (s) { return normalize(s) === qNorm; })[0];
    var suggestions = matchedButHidden ? [] : nearest(view.query, 3);
    var html = "";

    html += "<div class=\"panel__icon\">" + iconEmpty() + "</div>";
    html += "<h3>No company matches <span class=\"panel__query\">“" + escapeHtml(view.query) + "”</span></h3>";

    if (matchedButHidden > 0) {
      html += "<p>" + matchedButHidden + " " + plural(matchedButHidden, "company matches", "companies match") +
        " that search, but " + plural(matchedButHidden, "is", "are") + " hidden by your filters" +
        (view.state ? " (state: " + escapeHtml(view.state) + ")" : "") +
        (view.status ? " (status: " + escapeHtml(view.status) + ")" : "") + ".</p>";
      html += "<div class=\"panel__actions\"><button class=\"btn btn--primary\" data-act=\"keep-query\">Clear the filters, keep the search</button></div>";
    } else {
      if (asStatus || asState) {
        html += "<p>“" + escapeHtml(view.query) + "” is a " + (asStatus ? "status" : "state") +
          " in this list, not a company name. Use the filter instead.</p>" +
          "<div class=\"panel__actions\"><button class=\"btn btn--primary\" data-" + (asStatus ? "status" : "state") +
          "=\"" + escapeHtml(asStatus || asState) + "\">Show " + escapeHtml(asStatus || asState) + " companies</button></div>";
      } else {
        html += "<p>" + (longQuery
          ? "That is " + view.query.length + " characters, longer than any name in the list. Try the first few words, or the company number."
          : "Nothing in the 600 companies matches that. Spelling doesn’t have to be exact, so the name may simply not be here.") + "</p>";
        html += "<ul class=\"panel__tips\">" +
          "<li><span class=\"dot\"></span><span>Try fewer words: <code>chandika</code> instead of the full registered name.</span></li>" +
          "<li><span class=\"dot\"></span><span>Search a former name too, or a company number like <code>U63241UP2023PTC100000</code>.</span></li>" +
          "<li><span class=\"dot\"></span><span>Check the state and status filters are off.</span></li>" +
          "</ul>";
      }
    }

    if (suggestions.length && !asStatus && !asState) {
      html += "<div class=\"suggest\"><p class=\"suggest__label\">Did you mean</p><div class=\"suggest__list\">" +
        suggestions.map(function (c) {
          return "<button class=\"suggest__item\" data-suggest=\"" + escapeHtml(c.name) + "\">" +
            "<span class=\"suggest__name\">" + escapeHtml(c.name) + "</span>" +
            "<span class=\"suggest__meta\">" + escapeHtml(c.numRaw) + " · " + escapeHtml(c.state) + " · " + escapeHtml(c.status) + "</span>" +
          "</button>";
        }).join("") + "</div></div>";
    }

    html += "<div class=\"panel__actions\"><button class=\"btn\" data-act=\"reset\">Clear the search</button></div>";
    panel.innerHTML = html;
  }

  function iconSearch() {
    return "<svg viewBox=\"0 0 24 24\" width=\"26\" height=\"26\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"><circle cx=\"11\" cy=\"11\" r=\"6.5\"></circle><path d=\"M16 16l4.2 4.2\"></path></svg>";
  }

  function iconEmpty() {
    return "<svg viewBox=\"0 0 24 24\" width=\"26\" height=\"26\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\"><circle cx=\"11\" cy=\"11\" r=\"6.5\"></circle><path d=\"M16 16l4.2 4.2M8.6 11h4.8\"></path></svg>";
  }

  /* ---------- state, url ---------- */

  function syncUrl() {
    var p = new URLSearchParams();
    if (view.query) p.set("q", view.query);
    if (view.state) p.set("state", view.state);
    if (view.status) p.set("status", view.status);
    var qs = p.toString();
    var next = location.pathname + (qs ? "?" + qs : "");
    history.replaceState(null, "", next);
  }

  function readUrl() {
    var p = new URLSearchParams(location.search);
    view.query = cleanQuery(p.get("q") || "");
    view.state = p.get("state") || "";
    view.status = p.get("status") || "";
    el.q.value = view.query;
    if (view.state) el.state.value = view.state;
    if (view.status) el.status.value = view.status;
  }

  function setQuery(value, opts) {
    view.query = cleanQuery(value);
    el.q.value = value;
    view.shown = PAGE;
    syncUrl();
    render();
    if (!opts || !opts.silent) el.q.focus();
  }

  /* ---------- events ---------- */

  var debounceTimer = null;
  el.q.addEventListener("input", function () {
    clearTimeout(debounceTimer);
    var v = el.q.value;
    el.clear.hidden = !v;
    debounceTimer = setTimeout(function () {
      view.query = cleanQuery(v);
      view.shown = PAGE;
      syncUrl();
      render();
    }, 90);
  });

  el.form.addEventListener("submit", function (e) {
    e.preventDefault();
    clearTimeout(debounceTimer);
    setQuery(el.q.value.trim(), { silent: true });
    el.q.blur();
  });

  el.clear.addEventListener("click", function () { setQuery(""); });

  el.state.addEventListener("change", function () {
    view.state = el.state.value;
    view.shown = PAGE;
    syncUrl();
    render();
  });

  el.status.addEventListener("change", function () {
    view.status = el.status.value;
    view.shown = PAGE;
    syncUrl();
    render();
  });

  el.reset.addEventListener("click", function () {
    view.state = ""; view.status = "";
    el.state.value = ""; el.status.value = "";
    setQuery("");
  });

  el.moreBtn.addEventListener("click", function () {
    view.shown += PAGE;
    render();
  });

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act],[data-suggest],[data-try],[data-status],[data-state]");
    if (!t) return;
    if (t.hasAttribute("data-status") || t.hasAttribute("data-state")) {
      view.query = ""; el.q.value = "";
      view.state = t.getAttribute("data-state") || "";
      view.status = t.getAttribute("data-status") || "";
      el.state.value = view.state; el.status.value = view.status;
      view.shown = PAGE;
      syncUrl();
      render();
      return;
    }
    if (t.hasAttribute("data-try")) { setQuery(t.getAttribute("data-try")); return; }
    if (t.hasAttribute("data-suggest")) { setQuery(t.getAttribute("data-suggest")); return; }
    var act = t.getAttribute("data-act");
    if (act === "reset") {
      view.state = ""; view.status = "";
      el.state.value = ""; el.status.value = "";
      setQuery("");
    }
    if (act === "keep-query") {
      view.state = ""; view.status = "";
      el.state.value = ""; el.status.value = "";
      syncUrl();
      render();
    }
  });

  document.addEventListener("keydown", function (e) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); el.q.focus(); el.q.select(); }
    if (e.key === "Escape" && document.activeElement === el.q) { setQuery(""); el.q.blur(); }
  });

  /* ---------- boot ---------- */

  fillSelects();
  readUrl();
  render();
})();
