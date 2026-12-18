import { describe, it, expect } from 'vitest';
import { calculateMatchScore, compareTitles, findBestMatch, hasIdentityMatch, normalizeTitle } from '../../src/scoring.js';
import type { NormalizedPaper } from '../../src/types.js';

describe('calculateMatchScore', () => {
  it('returns 0 for empty inputs', () => {
    const paper: NormalizedPaper = { source: 'Test' };
    const score = calculateMatchScore(paper, {});
    expect(score).toBe(0);
  });

  it('scores +3 for an exact title match', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'Deep Learning for Natural Language Processing',
    };
    const score = calculateMatchScore(paper, {
      title: 'Deep Learning for Natural Language Processing',
    });
    expect(score).toBe(3);
  });

  it('scores +2 for a partial title match (first 30 chars)', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'Deep Learning for Natural Language Processing',
    };
    const score = calculateMatchScore(paper, {
      title: 'Deep Learning for Natural Language',
    });
    expect(score).toBe(2);
  });

  it('scores nothing for the title of a related work', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'Correction to: Deep Learning for Natural Language Processing',
      year: 2020,
    };
    const score = calculateMatchScore(paper, {
      title: 'Deep Learning for Natural Language Processing',
      year: 2020,
    });
    expect(score).toBe(3); // the year only
  });

  it('is case-insensitive for title matching', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'DEEP LEARNING FOR NLP',
    };
    const score = calculateMatchScore(paper, {
      title: 'deep learning for nlp',
    });
    expect(score).toBe(3);
  });

  it('scores +3 for exact year match', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      year: 2023,
    };
    const score = calculateMatchScore(paper, { year: 2023 });
    expect(score).toBe(3);
  });

  it('scores +1 for year within ±1', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      year: 2023,
    };
    expect(calculateMatchScore(paper, { year: 2022 })).toBe(1);
    expect(calculateMatchScore(paper, { year: 2024 })).toBe(1);
  });

  it('scores 0 for year difference >1', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      year: 2023,
    };
    expect(calculateMatchScore(paper, { year: 2020 })).toBe(0);
  });

  it('scores +2 per matched author (by last name)', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      authors: ['John Smith', 'Jane Doe', 'Bob Johnson'],
    };
    const score = calculateMatchScore(paper, {
      authors: ['Smith', 'Doe'],
    });
    expect(score).toBe(4); // 2 authors matched
  });

  it('handles partial last name matches', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      authors: ['John Smith-Williams'],
    };
    const score = calculateMatchScore(paper, {
      authors: ['Williams'],
    });
    expect(score).toBe(2);
  });

  it('compares only the first 30 characters of a long cited title', () => {
    // The first 30 chars ("A Study of Graph Neural Networ") match; the endings differ
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'A Study of Graph Neural Networks for Chemistry',
    };
    expect(calculateMatchScore(paper, { title: 'A Study of Graph Neural Networks in Social Media' })).toBe(2);
    // A difference inside the first 30 chars is not a match
    expect(calculateMatchScore(paper, { title: 'A Survey of Graph Neural Networks for Chemistry' })).toBe(0);
  });

  it('combines multiple scoring factors', () => {
    const paper: NormalizedPaper = {
      source: 'Test',
      title: 'Machine Learning Advances',
      year: 2023,
      authors: ['John Smith'],
    };
    const score = calculateMatchScore(paper, {
      title: 'Machine Learning Advances',
      year: 2023,
      authors: ['Smith'],
    });
    expect(score).toBe(8); // 3 (title) + 3 (year) + 2 (author)
  });
});

describe('findBestMatch', () => {
  it('returns null match and 0 score for empty array', () => {
    const result = findBestMatch([], { title: 'Test' });
    expect(result.match).toBeNull();
    expect(result.score).toBe(0);
  });

  it('returns the highest scoring paper', () => {
    const papers: NormalizedPaper[] = [
      { source: 'A', title: 'Wrong Paper', year: 2020 },
      { source: 'B', title: 'Machine Learning', year: 2023 },
      { source: 'C', title: 'Another Paper', year: 2021 },
    ];
    const result = findBestMatch(papers, {
      title: 'Machine Learning',
      year: 2023,
    });
    expect(result.match?.source).toBe('B');
    expect(result.score).toBe(6);
  });

  it('returns first match when scores are equal', () => {
    const papers: NormalizedPaper[] = [
      { source: 'First', title: 'Test Paper', year: 2023 },
      { source: 'Second', title: 'Test Paper', year: 2023 },
    ];
    const result = findBestMatch(papers, { title: 'Test Paper', year: 2023 });
    expect(result.match?.source).toBe('First');
  });

  it('ignores papers that match only on year', () => {
    // Regression: a fabricated title verified because an unrelated paper shared its year
    const papers: NormalizedPaper[] = [
      { source: 'CrossRef', title: 'Prayer Basket', year: 2019 },
    ];
    const result = findBestMatch(papers, {
      title: 'Quantum Entanglement in Medieval Basket Weaving Guilds',
      authors: ['Zzyzx'],
      year: 2019,
    });
    expect(result.match).toBeNull();
    expect(result.score).toBe(0);
  });

  it('prefers a lower-scoring title match over a year-only match listed first', () => {
    const papers: NormalizedPaper[] = [
      { source: 'YearOnly', title: 'Unrelated', year: 2019 },
      { source: 'TitleOnly', title: 'Deep Learning', year: 2001 },
    ];
    const result = findBestMatch(papers, { title: 'Deep Learning', year: 2019 });
    expect(result.match?.source).toBe('TitleOnly');
    expect(result.score).toBe(3);
  });

  it('accepts an author match without a title match', () => {
    const papers: NormalizedPaper[] = [
      { source: 'A', title: 'Different Wording', authors: ['Jane Smith'], year: 2020 },
    ];
    const result = findBestMatch(papers, { title: 'Something', authors: ['Smith'], year: 2020 });
    expect(result.match?.source).toBe('A');
    expect(result.score).toBe(5);
  });

  it('performs early exit at score ≥8 even if a later paper would score higher', () => {
    const papers: NormalizedPaper[] = [
      { source: 'Eight', title: 'Test Paper', year: 2023, authors: ['Smith'] },
      { source: 'Ten', title: 'Test Paper', year: 2023, authors: ['Smith', 'Doe'] },
    ];
    const result = findBestMatch(papers, { title: 'Test Paper', year: 2023, authors: ['Smith', 'Doe'] });
    // First paper: 3 + 3 + 2 = 8 hits the early exit, so the 10-point paper is never scored
    expect(result.match?.source).toBe('Eight');
    expect(result.score).toBe(8);
  });

  it('performs early exit at score ≥8', () => {
    const papers: NormalizedPaper[] = [
      {
        source: 'Perfect',
        title: 'Test Paper',
        year: 2023,
        authors: ['Smith'],
      },
      {
        source: 'Also Good',
        title: 'Test Paper',
        year: 2023,
        authors: ['Smith', 'Doe'],
      },
    ];
    // First paper scores 8, should exit early and not check second
    const result = findBestMatch(papers, {
      title: 'Test Paper',
      year: 2023,
      authors: ['Smith'],
    });
    expect(result.match?.source).toBe('Perfect');
    expect(result.score).toBe(8);
  });
});

describe('identity matching with blank input', () => {
  const unrelated: NormalizedPaper = {
    source: 'CrossRef',
    title: 'Prayer Basket',
    authors: ['Ann Other'],
    year: 2019,
  };

  it.each([
    ['an empty author', { authors: [''] }],
    ['an author with a trailing space', { authors: ['Zzyzx '] }],
  ])('CURRENT BEHAVIOUR (suspected bug): %s matches any paper', (_label, filters) => {
    // The last name of "Zzyzx " is "" (split on ' '), and every string includes "";
    // so blank input counts as an identity match and, with the year, verifies an unrelated paper
    expect(hasIdentityMatch(unrelated, filters)).toBe(true);

    const result = findBestMatch([unrelated], { title: 'Quantum Basket Weaving Guilds', ...filters, year: 2019 });
    expect(result.match?.source).toBe('CrossRef');
    expect(result.score).toBeGreaterThanOrEqual(5);
  });

  it.each([' ', '...', ''])('a title with no letters or digits (%j) matches nothing', (title) => {
    // Was a suspected bug: every title contains " ", so a blank title matched any paper
    expect(hasIdentityMatch(unrelated, { title })).toBe(false);
    expect(findBestMatch([unrelated], { title, year: 2019 }).match).toBeNull();
  });
});

describe('normalizeTitle', () => {
  it.each([
    ['case', 'DEEP Learning', 'deep learning'],
    ['punctuation', 'Deep learning: a (short) review!', 'deep learning a short review'],
    ['a trailing full stop', 'Deep learning.', 'deep learning'],
    ['whitespace', '  Deep \t learning\n', 'deep learning'],
    ['accents', 'Étude de l\u2019apprentissage', 'etude de l apprentissage'],
    ['markup', 'Structure of <i>E. coli</i> ribosomes', 'structure of e coli ribosomes'],
    ['hyphens and dashes', 'Protein\u2013ligand co-folding', 'protein ligand co folding'],
  ])('ignores %s', (_label, title, expected) => {
    expect(normalizeTitle(title)).toBe(expected);
  });
});

describe('compareTitles', () => {
  const ALPHAFOLD = 'Highly accurate protein structure prediction with AlphaFold';

  it('returns none when either title is missing', () => {
    expect(compareTitles(undefined, 'Deep learning')).toBe('none');
    expect(compareTitles('Deep learning', undefined)).toBe('none');
  });

  it.each([
    ['casing', 'HIGHLY ACCURATE PROTEIN STRUCTURE PREDICTION WITH ALPHAFOLD'],
    ['a trailing full stop', `${ALPHAFOLD}.`],
    ['punctuation and spacing', 'Highly-accurate  protein structure prediction, with "AlphaFold"'],
  ])('is exact despite a difference in %s', (_label, resultTitle) => {
    expect(compareTitles(resultTitle, ALPHAFOLD)).toBe('exact');
  });

  it.each([
    ['a subtitle the citation left out', 'Attention Is All You Need: Transformers for Sequence Transduction', 'Attention is all you need'],
    ['a title the database truncated', 'A Study of Graph Neural Networks for Molecular Property', 'A Study of Graph Neural Networks for Molecular Property Prediction in Chemistry'],
    ['a differing ending after 30 characters', 'A Study of Graph Neural Networks for Chemistry', 'A Study of Graph Neural Networks in Social Media'],
    ['a title quoted inside an unmarked one', `Notes after ${ALPHAFOLD}`, ALPHAFOLD],
  ])('is partial for %s', (_label, resultTitle, queryTitle) => {
    expect(compareTitles(resultTitle, queryTitle)).toBe('partial');
  });

  it('is none for a different title', () => {
    expect(compareTitles('A Survey of Graph Neural Networks', 'A Study of Graph Neural Networks')).toBe('none');
  });

  it.each([
    'Faculty Opinions recommendation of %s.',
    'Recommendation of %s',
    'Comment on %s',
    'Comment on "%s"',
    'Comments on %s',
    'Commentary on %s',
    'Invited commentary: %s',
    'Editorial comment on %s',
    'Correction to: %s',
    'Correction: %s',
    'Corrections to %s',
    'Author Correction: %s',
    'Publisher\u2019s Correction: %s',
    'Erratum: %s',
    'Erratum to "%s"',
    'Errata: %s',
    'Corrigendum to "%s"',
    'Corrigenda: %s',
    'Addendum: %s',
    'Reply to %s',
    'Reply: %s',
    'A reply to %s',
    'In reply: %s',
    'Authors\u2019 reply: %s',
    'Response to %s',
    'In response to %s',
    'Author response: %s',
    'Retraction of %s',
    'Retraction: %s',
    'Retraction notice to "%s"',
    'Notice of retraction: %s',
    'Retracted: %s',
    'RETRACTED ARTICLE: %s',
    'WITHDRAWN: %s',
    'Expression of concern: %s',
    'Editorial: %s',
    'Editorial Expression of Concern: %s',
    'Review of %s',
    'Book review: %s',
    'Discussion of "%s"',
    'Discussion on %s',
    'Letter to the editor: %s',
    'Smith and Jones comment on %s',
    '%s: Erratum',
    '%s (Reply)',
    '%s. Authors\u2019 reply',
    '%s - Correction',
    '%s: a commentary',
    '%s [Retraction notice]',
    '%s: Retracted article',
    '%s. Corrigendum',
    '%s: Addendum',
    '%s: Author\u2019s response',
    '%s: Discussion',
    '%s. Editorial',
    '%s: Comment',
    '%s (Withdrawn)',
  ])('treats "%s" as a related work, not the paper', (pattern) => {
    expect(compareTitles(pattern.replace('%s', ALPHAFOLD), ALPHAFOLD)).toBe('related');
  });

  it('treats a marked title as related even when it does not contain the cited title', () => {
    expect(compareTitles('Erratum', ALPHAFOLD)).toBe('related');
  });

  it.each([
    `Erratum: ${ALPHAFOLD}`,
    `Correction to: ${ALPHAFOLD}`,
    `Comment on ${ALPHAFOLD}`,
    `Reply to ${ALPHAFOLD}`,
    `Retracted: ${ALPHAFOLD}`,
    'Editorial',
    `${ALPHAFOLD}: Erratum`,
  ])('matches "%s" exactly when that is what was cited', (title) => {
    expect(compareTitles(`${title}.`, title.toLowerCase())).toBe('exact');
  });

  it('accepts a marked title when the cited title carries the same marker', () => {
    expect(compareTitles('Response to intervention in early reading: a longitudinal study', 'Response to Intervention in Early Reading'))
      .toBe('partial');
    // Not a title match, but not ruled out as a related work either
    expect(compareTitles('Erratum to: Deep learning', 'Erratum: Deep learning')).toBe('none');
  });

  it('treats a different marker on the cited title as a related work', () => {
    expect(compareTitles(`Reply to comment on ${ALPHAFOLD}`, `Comment on ${ALPHAFOLD}`)).toBe('related');
  });

  it.each([
    'Response surface methodology for process optimization',
    'Commenting conventions in open source code',
    'Reviewing the evidence',
    'Re-evaluating the evidence',
    'Corrective feedback in classrooms',
    'Replication of a classic result',
  ])('does not mistake "%s" for a related work', (title) => {
    expect(compareTitles(title, 'Deep learning')).toBe('none');
    expect(compareTitles(`${title}: Deep learning`, 'Deep learning')).toBe('partial');
  });
});

describe('findBestMatch (exact titles and related works)', () => {
  const ALPHAFOLD = 'Highly accurate protein structure prediction with AlphaFold';
  const recommendation = {
    source: 'CrossRef',
    title: `Faculty Opinions recommendation of ${ALPHAFOLD}.`,
    year: 2021,
    doi: '10.3410/f.740477161.793587538',
  };
  const paper = { source: 'CrossRef', title: ALPHAFOLD, year: 2021, doi: '10.1038/s41586-021-03819-2' };

  it('returns the paper, not a recommendation of it listed first', () => {
    const result = findBestMatch([recommendation, paper], { title: ALPHAFOLD, year: 2021 });
    expect(result.match?.doi).toBe('10.1038/s41586-021-03819-2');
    expect(result).toMatchObject({ score: 6, highConfidence: true, ambiguous: [] });
  });

  it('matches nothing when only a related work was found', () => {
    const result = findBestMatch([recommendation], { title: ALPHAFOLD, year: 2021 });
    expect(result).toEqual({ match: null, score: 0, highConfidence: false, ambiguous: [] });
  });

  it('does not let an author match bring a related work back', () => {
    const correction = { source: 'A', title: `Author Correction: ${ALPHAFOLD}`, authors: ['John Jumper'], year: 2021, doi: '10.1/c' };
    expect(hasIdentityMatch(correction, { title: ALPHAFOLD, authors: ['Jumper'], year: 2021 })).toBe(false);
    expect(findBestMatch([correction], { title: ALPHAFOLD, authors: ['Jumper'], year: 2021 }).match).toBeNull();
  });

  it('still matches a marked record by author when no title was cited', () => {
    const correction = { source: 'A', title: `Author Correction: ${ALPHAFOLD}`, authors: ['John Jumper'], year: 2021, doi: '10.1/c' };
    expect(findBestMatch([correction], { authors: ['Jumper'], year: 2021 }).match?.doi).toBe('10.1/c');
  });

  it('returns the erratum when the erratum is what was cited', () => {
    const erratum = { source: 'A', title: `Erratum: ${ALPHAFOLD}`, year: 2021, doi: '10.1/erratum' };
    const result = findBestMatch([paper, erratum], { title: `Erratum: ${ALPHAFOLD}`, year: 2021 });
    expect(result.match?.doi).toBe('10.1/erratum');
    expect(result.highConfidence).toBe(true);
  });

  it('prefers an exact title over a partial one that scores higher', () => {
    const papers = [
      { source: 'Partial', title: 'Deep learning in neural networks: an overview', authors: ['Jane Smith'], year: 2015, doi: '10.1/p' },
      { source: 'Exact', title: 'Deep Learning.', year: 2014, doi: '10.1/e' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', authors: ['Smith'], year: 2015 });
    expect(result.match?.source).toBe('Exact');
    expect(result.score).toBe(4);
    expect(result.ambiguous).toEqual([]);
  });

  it('does not exit early on a partial title, so a later exact one still wins', () => {
    const papers = [
      { source: 'Partial', title: 'Test Paper: an extended version', authors: ['A Smith', 'B Doe'], year: 2023, doi: '10.1/p' },
      { source: 'Exact', title: 'Test Paper', year: 2023, doi: '10.1/e' },
    ];
    const result = findBestMatch(papers, { title: 'Test Paper', authors: ['Smith', 'Doe'], year: 2023 });
    expect(result.match?.source).toBe('Exact');
  });

  it('caps a partial title and a year at medium confidence', () => {
    const papers = [{ source: 'A', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' }];
    expect(findBestMatch(papers, { title: 'Deep learning', year: 2015 })).toMatchObject({ score: 5, highConfidence: false });
  });

  it('gives high confidence to a partial title backed by an author', () => {
    const papers = [{ source: 'A', title: 'Deep learning for chemistry', authors: ['Jane Smith'], year: 2015, doi: '10.1/a' }];
    expect(findBestMatch(papers, { title: 'Deep learning', authors: ['Smith'], year: 2015 }))
      .toMatchObject({ score: 7, highConfidence: true });
  });

  it('is ambiguous when no title is exact and two partial titles with different DOIs tie on the top score', () => {
    const papers = [
      { source: 'A', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' },
      { source: 'B', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/A' },
      { source: 'C', title: 'Deep learning in physics', year: 2015, doi: '10.1/c' },
      { source: 'D', title: 'Deep learning without a DOI', year: 2015 },
      { source: 'E', title: 'Deep learning in biology', year: 2014, doi: '10.1/e' },
      { source: 'F', title: 'Unrelated', authors: ['Jane Smith'], year: 2015, doi: '10.1/f' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', authors: ['Smith'], year: 2015 });
    expect(result.match).toBeNull();
    expect(result.score).toBe(0);
    expect(result.highConfidence).toBe(false);
    // One entry per DOI (compared case-insensitively), and only the ones tied at the top:
    // not the lower-scoring partial (E), nor the author-only match (F), which is no title candidate
    expect(result.ambiguous.map(p => p.source)).toEqual(['A', 'C']);
  });

  it('returns the partial title that also matches authors and year over a bare partial', () => {
    const papers = [
      { source: 'Preprint', title: 'Deep learning: a preprint', doi: '10.1/preprint' },
      { source: 'Paper', title: 'Deep learning: methods and applications', authors: ['Jane Smith'], year: 2015, doi: '10.1/paper' },
      { source: 'Other', title: 'Deep learning in physics', year: 2015, doi: '10.1/other' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', authors: ['Smith'], year: 2015 });
    expect(result.match?.source).toBe('Paper');
    expect(result).toMatchObject({ score: 7, highConfidence: true, ambiguous: [] });
  });

  it('returns the partial title with the matching year over one without, at medium confidence', () => {
    const papers = [
      { source: 'OtherYear', title: 'Deep learning in physics', year: 2010, doi: '10.1/other' },
      { source: 'Paper', title: 'Deep learning: methods and applications', year: 2015, doi: '10.1/paper' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', year: 2015 });
    expect(result.match?.source).toBe('Paper');
    expect(result).toMatchObject({ score: 5, highConfidence: false, ambiguous: [] });
  });

  it('judges a DOI by the best score any database gives it', () => {
    // 10.1/a ties with 10.1/b only through its second, fuller record
    const papers = [
      { source: 'A-bare', title: 'Deep learning for chemistry', doi: '10.1/a' },
      { source: 'B', title: 'Deep learning in physics', year: 2015, doi: '10.1/b' },
      { source: 'A-full', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' },
      { source: 'A-again', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', year: 2015 });
    expect(result.match).toBeNull();
    expect(result.ambiguous.map(p => p.source)).toEqual(['A-full', 'B']);
  });

  it('is not ambiguous when an author-only match outscores the tied partial titles', () => {
    const papers = [
      { source: 'A', title: 'Deep learning for chemistry', doi: '10.1/a' },
      { source: 'B', title: 'Deep learning in physics', doi: '10.1/b' },
      { source: 'Author', title: 'Differently worded', authors: ['Jane Smith'], year: 2015, doi: '10.1/c' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', authors: ['Smith'], year: 2015 });
    expect(result.match?.source).toBe('Author');
    expect(result.ambiguous).toEqual([]);
  });

  it('is not ambiguous when the same DOI comes back from several databases', () => {
    const papers = [
      { source: 'A', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' },
      { source: 'B', title: 'Deep learning for chemistry', year: 2015, doi: '10.1/a' },
    ];
    const result = findBestMatch(papers, { title: 'Deep learning', year: 2015 });
    expect(result.match?.source).toBe('A');
    expect(result.ambiguous).toEqual([]);
  });

  it('breaks a tie in favour of a primary record type', () => {
    const review = { source: 'Review', title: 'Test Paper', year: 2023, doi: '10.1/r', type: 'Peer-Review' };
    const article = { source: 'Article', title: 'Test Paper', year: 2023, doi: '10.1/a', type: 'journal-article' };
    const untyped = { source: 'Untyped', title: 'Test Paper', year: 2023, doi: '10.1/u' };
    const filters = { title: 'Test Paper', year: 2023 };

    expect(findBestMatch([review, article], filters).match?.source).toBe('Article');
    expect(findBestMatch([review, untyped], filters).match?.source).toBe('Untyped');
    // The earlier candidate stays when it is primary, or when both are secondary
    expect(findBestMatch([article, review], filters).match?.source).toBe('Article');
    expect(findBestMatch([review, { ...review, source: 'Second' }], filters).match?.source).toBe('Review');
  });

  it('does not let a record type outweigh a higher score', () => {
    const review = { source: 'Review', title: 'Test Paper', year: 2023, doi: '10.1/r', type: 'peer-review' };
    const article = { source: 'Article', title: 'Test Paper', year: 2020, doi: '10.1/a', type: 'journal-article' };
    expect(findBestMatch([article, review], { title: 'Test Paper', year: 2023 }).match?.source).toBe('Review');
    expect(findBestMatch([review, article], { title: 'Test Paper', year: 2023 }).match?.source).toBe('Review');
  });
});
