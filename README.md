# Company search

A search page over 600 Indian companies, built for FileSure's AI Builder take-home project.

Live: **https://sagar-grv.github.io/filesure-company-search/**

People rarely type a company's name the way it is registered. This page finds the right company anyway: by name, by former name, or by company number, with typos, partial words and pasted paragraphs.

## What it does

- **Search by name, former name or company number.** One input covers all three. `Everline Foods` finds Quillon Agro India Private Limited, whose former name it was.
- **Forgives spelling.** `chandka textles` finds Chandika Textiles; `parvatiya tradng` finds Parvatiya Trading; `U63241UP2023PTC1O0000` (letter O for zero) finds U63241UP2023PTC100000.
- **Tells similar companies apart.** Company names repeat in Indian filings, so every result carries the company number, state, incorporation date, status and paid-up capital. Where a name repeats exactly, the card says so: "4 other companies have this exact name. Check the number, state and date."
- **Filters by state and status.** Filters combine with the search, and when a filter hides a match the page says how many it hid and offers to clear them.
- **Explains emptiness.** No query, no match, a single letter, a long pasted paragraph: each has its own state with the next thing to try, plus "did you mean" suggestions from the closest names. Type a filter value instead of a name (`strike off`, `gujarat`) and the page points you at the filter.
- **Works on a phone.** Single column, comfortable tap targets, native selects, nothing that scrolls sideways.

## How the search works

`app.js`, no dependencies, no build step.

1. **Normalise.** Lowercase, strip accents and punctuation, collapse spaces, and build a compact form with spaces removed so `U63241 UP2023` and `U63241UP2023` behave the same.
2. **Score each word.** Every query word is scored against three fields: name (weight 1.0), former name (0.9) and company number (1.0). Within a field: exact, prefix, substring, then a Damerau-Levenshtein similarity with a length-aware floor (a 3-letter word needs 0.86, a 7-letter word 0.70), so short words have to be close and long words may be further off.
3. **Require every word.** A company has to match all query words to be a result. Bonuses then order the results: exact number, exact name, name prefix, former-name exact, and shorter names ahead of longer ones.
4. **Fall back for long queries.** If no company matches every word (a pasted paragraph, say), results are ranked by how many of the meaningful words they match, ignoring stopwords and 1-2 letter noise, with a bonus when two query words sit next to each other in a name or former name. Only the companies that match the most of those words (within one word of the best match) are listed, so a paragraph returns a shortlist instead of most of the list. The page says when it has done that.
5. **Explain the miss.** When nothing matches, the closest names by whole-string similarity appear as "did you mean", with their number, state and status so the right one is easy to pick.

Single characters are treated as prefixes only (`a` lists names starting with A), which is why the count line says "names starting with 'a'".

## Structure

```
index.html          the page
styles.css          design tokens and layout (Geist, ink #192839, accent #A860B9, taken from filesure.in)
app.js              search, filters, states, URL sync
companies.js        the 600 rows from companies.csv, as data
companies.csv       the supplied list, unmodified
```

State lives in the URL (`?q=chandika&state=Gujarat&status=Active`), so any view can be linked, refreshed or sent to someone else.

## Running it

Open `index.html`, or serve the folder:

```
python3 -m http.server 8000
```

No build, no dependencies, no API keys. Deployed on GitHub Pages from `main`.

## Data

`companies.csv` is the list FileSure supplied with the project brief: 600 made-up companies with company number, name, former name, state, incorporation date, status and paid-up capital. Nothing in it was edited.

## Known limits

- Company numbers go through the same similarity rule as names. That is what makes a number with a letter O for a zero still land, but it also means a CIN that is not in the list can occasionally match a different company: the floor for a 21-character token allows several edits. An exact-number check before the fuzzy pass would remove that.
- A long pasted paragraph is ranked by how many meaningful words each company matches, and only the closest matches are listed; it still does not weight rare words above common ones, so a paragraph full of "India" and "Private Limited" can rank a generic name above the intended one. Shorter searches are exact.
- Legal suffixes ("Private Limited", "LLP") are not stripped before comparison, so "did you mean" suggestions can be conservative on very short queries.
- The list is the 600 companies supplied; there is no server, so nothing is saved between visits except the URL.
