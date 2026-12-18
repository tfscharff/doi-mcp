# Changelog

All notable changes to doi-mcp. Every change to `main` is a release, written by `npm run ship`
([Semantic Versioning](https://semver.org/), [Conventional Commits](https://www.conventionalcommits.org/)).

## [8.0.0] - 2026-12-18

- **fix!:** do not verify a related work as the cited paper

A title that merely contained the cited title used to score like the title itself, so with the right year a recommendation, correction, comment or reply about a paper could be verified as the paper with high confidence (issue 3: the AlphaFold paper returned a Faculty Opinions recommendation).

- Titles are compared after normalising case, punctuation, accents and spacing. An exact title scores 3 and wins over any other candidate; a title that only contains the start of the cited one scores 2.
- A record that is a work about another work (recommendation of, correction, erratum, corrigendum, comment, reply, response, retraction, editorial, review of and similar) is never matched, unless the citation itself carries the same marker.
- When no candidate has the exact title and two or more candidates with different DOIs tie on the top score, verifyCitation and batchVerifyCitations answer verified: false, ambiguous: true with a candidates list.
- CrossRef and OpenAlex record types break an equal-score tie in favour of a primary record.

BREAKING CHANGE: a partial title with nothing else no longer verifies; a partial title plus the year is medium confidence instead of high unless an author also matches; related works are never matched, so a record retitled "Retracted: X" does not verify a citation of X; and both verify tools can return the new unverified ambiguous result.

## [7.0.1] - 2026-12-01

- **test:** cover scoring edges, DOI fallback and malformed upstream records

Tests only: no change to what the server verifies or returns.

## [7.0.0] - 2026-10-28

- **feat!:** remove DBLP and retry rate-limited Semantic Scholar requests

BREAKING CHANGE: DBLP is removed. `"dblp"` is no longer a valid `source` for `findVerifiedPapers`, and searches cover 8 databases. dblp.org serves a bot-check page to API clients instead of JSON, so every DBLP search failed and added an error to every response. Computer-science papers with DOIs are still found through CrossRef and OpenAlex.

Semantic Scholar: a 429 on a request without an API key is now retried once after one second, since the shared anonymous quota is often only briefly full. If the retry is also limited, the `RATE_LIMITED` error is reported as before. Requests with `SEMANTIC_SCHOLAR_API_KEY` are not retried.

## [6.0.0] - 2026-10-28

- **feat!:** report database failures and fix broken adapters

BREAKING CHANGE: `findVerifiedPapers` with no results now returns JSON (`count`, `message`, `sourcesQueried`, `errors`) instead of a plain-text sentence, and is flagged `isError` when every database queried failed. Unverified `verifyCitation` and `batchVerifyCitations` results now include `errors`.

Database failures are no longer swallowed. Before, a rate limit or outage came back as "No verified papers found", which reads as "no such paper". Responses now name each failed database and say why.

Each database is now asked for 3× `limit` results, then trimmed back to `limit` after dropping records without a DOI, so DOI-less top hits no longer empty a source.

Adapters fixed after live testing (single-source, limit 2):
- HAL: asked for no fields, so no record had a DOI. Now requests fields and only DOI-bearing records.
- ERIC: has no DOI field. DOIs are now read from doi.org links in `url`, and the search is limited to such records.
- zbMATH: the old endpoint returned HTTP 400. Moved to the zbMATH Open v1 search API.
- INSPIRE-HEP: sorted by most recent, which surfaced preprints without DOIs. Now sorted by relevance.
- Semantic Scholar: the shared anonymous quota answers HTTP 429. Set `SEMANTIC_SCHOLAR_API_KEY` for a dedicated quota; a 429 is reported as `RATE_LIMITED` with that hint.
- DBLP: dblp.org now serves a bot-check page instead of JSON. This is reported as an explanatory error; the server does not try to get around it.

## [5.0.2] - 2026-10-27

- **fix(release):** refuse inline --body when npm runs ship on Windows

On Windows, npm runs scripts through cmd.exe, which cuts an inline `--body` off at the first newline and silently drops every flag after it. A `--dry-run` was lost that way and 5.0.1 was published for real under the title "fix: probe". `ship` now refuses `--body` when npm runs it on Windows; pass the notes with `--body-file` instead.

The 5.0.0 and 5.0.1 changelog entries are corrected. The server is unchanged.

## [5.0.1] - 2026-10-27

- **fix(release):** write the full release notes into the changelog and add `--body-file`

Published by mistake under the title "fix: probe" (see 5.0.2). The server and `dist/` are unchanged from 5.0.0.

## [5.0.0] - 2026-10-27

- **feat!:** only verify and return papers that have a DOI

BREAKING CHANGE: every tool drops results without a DOI. A citation only verifies against a DOI-backed paper, and every verified result includes a `doiUrl`.

## [4.0.0] - 2026-07-30

- **feat!:** modular architecture (`src/tools/`, `src/databases/`), 9 databases, Vitest suite
