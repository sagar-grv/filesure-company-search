# Claude chat — search ranking review

One chat, exported in full: the message sent and the reply received, both complete.

- Tool: Claude (claude.ai), Sonnet 5.6
- Date: 25 December 2026
- Shared copy: https://claude.ai/share/db829f2d-a375-4c5c-b8c5-641660625cc2
- Exported from the chat page on 26 December 2026, message by message, with the long message expanded. Nothing was summarised, reworded or added. The code inside the first message is the real scoring and ranking code from `app.js` in this repository at the time of the review.

---

## Message 1 — sent to Claude

I'm finishing a take-home project for FileSure: a static search page over 600 Indian companies. Each row has a name, an optional former name, a company number (like U63241UP2023PTC100000), a state, an incorporation date, a status, and paid-up capital. It runs entirely client-side, one JS file, no dependencies.

Below is the search core (scoring and ranking only, DOM code stripped). Please review it for correctness bugs, not style:

- a reasonable query returning the wrong company, or missing the right one
- the ranking putting a wrong match above the right one
- the fallback for long pasted queries misfiring
- anything that behaves badly for one-character queries or pure numbers

Be specific and brief; I have about an hour to fix things.


```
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
      if (covered.length) return { hits: covered, mode: "partial", used: tokens };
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
```

---

## Message 2 — Claude's reply

These are in priority order. I couldn’t check `queryTokens`, `STOP` or `scoreCompany`, since they weren’t included.

**1. Exact words lose to substrings.** In `fieldScore`, the compact substring check returns 0.92 before the word loop runs. So for `art`, “Kala **Art**” ties with “Sm**art**ex”, and “**Art**ha” (0.98) beats both.

js
```js
if (fieldCompact === token) return 1;
var words = fieldNorm.split(" ");
var at = words.indexOf(token);
if (at === 0) return 1;
if (at > 0) return 0.99;
if (fieldCompact.indexOf(token) === 0) return 0.98;
if (words.some(function (w) { return w.indexOf(token) === 0; })) return 0.97;
if (token.length >= 3 && fieldCompact.indexOf(token) > 0) return 0.85;
```

**2. Company numbers are fuzzy-matched.** A 0.7 threshold on 21 characters allows about 6 edits, so a CIN that isn’t in your data can confidently return other companies. Also, `u` or `l` prefix-matches nearly every CIN at 0.98. Don’t use `fieldScore` for numbers:

js
```js
function numScore(t, num) {
  if (t.length < 4 || !/\d/.test(t)) return 0;
  return num === t ? 1 : num.indexOf(t) >= 0 ? 0.92 : 0;
}
```

**3. A pasted CIN can be ignored.** With 4+ words, `need = 2`, so a company matched only by its exact CIN is dropped. Before any other ranking, extract `/\b[lu]\d{5}[a-z]{2}\d{4}[a-z]{3}\d{6}\b/` from the normalized query and return an exact hit if there is one.

**4. The paragraph fallback favours generic words.** It sorts by `matched` first, so three hits on words like “private”, “services” or “india” beat a two-word distinctive name, whatever its phrase bonus. It also doesn’t use rarity, despite the comment on `rank`. Weight each word by `Math.log(DATA.length / (1 + companiesMatchingIt))`, sum `weight × sc` plus the phrase bonus, and sort by that. Also require `sc >= 0.85` here, so paragraph noise doesn’t fuzzy-match.

**5. Former names are penalised too much.** An exact old-name hit gets 0.9, below a mid-word substring in a current name (0.92). Use `* 0.96`; with fix 1, substrings drop to 0.85.

**6. Some typos never match.**

- A substitution or swap in a 4-letter word scores 0.75, below the 0.8 floor (`ttaa` → `tata`). Allow distance 1 when `t === 4`, perhaps only with the same first letter.
- The joined-words fallback compares against the *whole* name, so `everlinfoods` fails against “everlinefoodsprivatelimited” on length. Compare against each adjacent pair, `words[i] + words[i+1]`.

**7. “Did you mean” has the same suffix problem.** `infosis` is compared with the full “…privatelimited” string and may fall under 0.42. Strip legal suffixes before `similarity`, or compare word by word.

With one hour, I’d do 1, 2, 3 and 5 first, then 4. Test with `art`, `u`, a made-up CIN, an exact former name, and a paragraph containing only one real CIN.

yesterdayDec 25, 11:59 AMyesterdayDec 25, 11:59 AM
