// Match scoring algorithm for citation verification

import type { NormalizedPaper, CitationInput } from './types.js';
import {
  EARLY_EXIT_THRESHOLD,
  HIGH_CONFIDENCE_THRESHOLD,
  EXACT_TITLE_POINTS,
  PARTIAL_TITLE_POINTS,
} from './types.js';

// How a result title relates to the cited title:
// - exact:   the same title once case, punctuation, accents and spacing are ignored
// - partial: the result title contains the start of the cited title (a subtitle, a truncation)
// - related: a different work about the cited one (a correction, comment, reply, review...)
// - none:    no title match
export type TitleMatch = 'exact' | 'partial' | 'related' | 'none';

// Compared titles are lowercase words and digits separated by single spaces
export function normalizeTitle(title: string): string {
  return title
    .replace(/<[^>]*>/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Phrases that mark a record as a work about another work. Written against normalized titles,
// so "Author's reply" is "author s reply".
const BYLINE = '(?:(?:author|authors|publisher|publishers)(?: s)? )?';
const MARKERS: Array<[family: string, pattern: string]> = [
  ['recommendation', 'recommendation of'],
  ['comment', '(?:invited |editorial )?comment(?:s|ary|aries)?'],
  ['correction', `${BYLINE}corrections?`],
  ['erratum', 'errat(?:um|a)'],
  ['corrigendum', 'corrigend(?:um|a)'],
  ['addendum', 'addend(?:um|a)'],
  ['reply', `(?:in )?${BYLINE}repl(?:y|ies)`],
  ['response', '(?:in )?response to|(?:author|authors)(?: s)? response'],
  ['retraction', '(?:notice of )?retraction|retracted|withdrawn'],
  ['concern', 'expression of concern'],
  ['editorial', 'editorial'],
  ['review', 'book reviews?|review of'],
  ['discussion', 'discussion (?:of|on)'],
  ['letter', 'letter to the editor'],
];

const START_MARKERS = MARKERS.map(
  ([family, pattern]) => [family, new RegExp(`^(?:an? |the )?(?:${pattern})\\b`)] as const
);
const ANY_MARKER = new RegExp(`\\b(?:${MARKERS.map(([, pattern]) => pattern).join('|')})\\b`);
// What a related work appends to the title it is about: "X: Erratum", "X (Authors' reply)"
const TAIL_MARKER = new RegExp(
  `^(?:an? |the )?${BYLINE}(?:repl(?:y|ies)|response|errat(?:um|a)|corrigend(?:um|a)|addend(?:um|a)|` +
  'corrections?|comments?|commentary|retraction(?: notice| note)?|retracted(?: article)?|withdrawn|' +
  'editorial|discussion)$'
);

function startMarker(normalized: string): string | null {
  for (const [family, regex] of START_MARKERS) {
    if (regex.test(normalized)) return family;
  }
  return null;
}

export function compareTitles(resultTitle?: string, queryTitle?: string): TitleMatch {
  const result = normalizeTitle(resultTitle || '');
  const query = normalizeTitle(queryTitle || '');
  if (!result || !query) return 'none';
  if (result === query) return 'exact';

  // "Erratum: X" is not X, unless the erratum itself is what was cited
  const marker = startMarker(result);
  if (marker && marker !== startMarker(query)) return 'related';

  // The first 30 chars allow for a subtitle, a truncated title or a differing ending
  const index = result.indexOf(query.substring(0, 30));
  if (index === -1) return 'none';

  // "Faculty Opinions recommendation of X": the cited title follows a marker
  if (ANY_MARKER.test(result.substring(0, index))) return 'related';
  // "X: Erratum": the cited title is followed by nothing but a marker
  if (result.startsWith(query, index) && TAIL_MARKER.test(result.substring(index + query.length).trim())) {
    return 'related';
  }

  return 'partial';
}

function countAuthorMatches(result: NormalizedPaper, filters: CitationInput): number {
  if (!filters.authors?.length || !result.authors?.length) return 0;
  const resultAuthorsLower = result.authors.map(a => a.toLowerCase());
  return filters.authors.filter(filterAuthor => {
    const lastName = filterAuthor.toLowerCase().split(' ').pop() || '';
    return resultAuthorsLower.some(ra => ra.includes(lastName));
  }).length;
}

interface CandidateScore {
  score: number;
  title: TitleMatch;
  authors: number;
}

function scoreCandidate(result: NormalizedPaper, filters: CitationInput): CandidateScore {
  const title = compareTitles(result.title, filters.title);
  const authors = countAuthorMatches(result, filters);
  let score = 0;

  // Title matching (3 points exact, 2 points partial)
  if (title === 'exact') {
    score += EXACT_TITLE_POINTS;
  } else if (title === 'partial') {
    score += PARTIAL_TITLE_POINTS;
  }

  // Year matching (3 points exact, 1 point within ±1 year)
  if (filters.year && result.year) {
    if (result.year === filters.year) {
      score += 3;
    } else if (Math.abs(result.year - filters.year) <= 1) {
      score += 1;
    }
  }

  // Author matching (2 points per matched author)
  score += 2 * authors;

  return { score, title, authors };
}

// A candidate must match on title or author to count; year alone identifies nothing.
// A related work (a correction to, comment on or review of the cited paper) never counts.
function isIdentityMatch(candidate: CandidateScore): boolean {
  if (candidate.title === 'related') return false;
  return candidate.title !== 'none' || candidate.authors > 0;
}

// A partial title and a year fit a paper's corrections and commentaries as well as the paper,
// so they are not high confidence without an author
function isHighConfidence(candidate: CandidateScore): boolean {
  if (candidate.title === 'partial' && candidate.authors === 0) return false;
  return candidate.score >= HIGH_CONFIDENCE_THRESHOLD;
}

// Record types (CrossRef, OpenAlex) that are not a primary publication. Only a tie-breaker:
// most databases report no type.
const SECONDARY_TYPES = new Set([
  'peer-review', 'erratum', 'editorial', 'letter', 'paratext', 'retraction', 'component',
  'supplementary-materials',
]);

function isSecondaryType(paper: NormalizedPaper): boolean {
  return !!paper.type && SECONDARY_TYPES.has(paper.type.toLowerCase());
}

export function calculateMatchScore(
  result: NormalizedPaper,
  filters: CitationInput
): number {
  return scoreCandidate(result, filters).score;
}

export function hasIdentityMatch(result: NormalizedPaper, filters: CitationInput): boolean {
  return isIdentityMatch(scoreCandidate(result, filters));
}

export interface BestMatch<T> {
  match: T | null;
  score: number;
  highConfidence: boolean;
  // Set instead of `match` when no candidate has the cited title exactly and two or more
  // different DOIs that contain it share the top score: nothing says which of them was meant
  ambiguous: T[];
}

export function findBestMatch<T extends NormalizedPaper>(
  papers: T[],
  filters: CitationInput
): BestMatch<T> {
  let best: { paper: T; candidate: CandidateScore } | null = null;
  // Partial-title candidates by DOI, each at the best score any database's record of it reached
  const partialByDoi = new Map<string, { paper: T; score: number }>();

  for (const paper of papers) {
    const candidate = scoreCandidate(paper, filters);
    if (!isIdentityMatch(candidate)) continue;

    if (candidate.title === 'partial' && paper.doi) {
      const doi = paper.doi.toLowerCase();
      const seen = partialByDoi.get(doi);
      if (!seen || candidate.score > seen.score) {
        partialByDoi.set(doi, { paper, score: candidate.score });
      }
    }

    if (!best || beats(paper, candidate, best.paper, best.candidate)) {
      best = { paper, candidate };
      // Early exit for a high scoring match; only an exact title rules out a better candidate
      if (candidate.title === 'exact' && candidate.score >= EARLY_EXIT_THRESHOLD) {
        break;
      }
    }
  }

  if (!best) {
    return { match: null, score: 0, highConfidence: false, ambiguous: [] };
  }

  if (best.candidate.title !== 'exact') {
    const topScore = best.candidate.score;
    const tied = [...partialByDoi.values()].filter(p => p.score === topScore).map(p => p.paper);
    if (tied.length > 1) {
      return { match: null, score: 0, highConfidence: false, ambiguous: tied };
    }
  }

  return {
    match: best.paper,
    score: best.candidate.score,
    highConfidence: isHighConfidence(best.candidate),
    ambiguous: [],
  };
}

// An exact title wins over any other candidate, then the higher score; on a tie the earlier
// candidate stays unless it is a secondary record type and the later one is not
function beats(
  paper: NormalizedPaper,
  candidate: CandidateScore,
  bestPaper: NormalizedPaper,
  best: CandidateScore
): boolean {
  const exact = candidate.title === 'exact';
  const bestExact = best.title === 'exact';
  if (exact !== bestExact) return exact;
  if (candidate.score !== best.score) return candidate.score > best.score;
  return isSecondaryType(bestPaper) && !isSecondaryType(paper);
}
