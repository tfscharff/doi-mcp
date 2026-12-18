import { describe, it, expect, vi, beforeEach } from 'vitest';
import { verifyCitation } from '../../src/tools/verifyCitation.js';
import * as cache from '../../src/cache.js';

const mockFetch = vi.fn();
global.fetch = mockFetch;

const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
const notFound = () => Promise.resolve({ ok: false, status: 404, statusText: 'Not Found' });

// CrossRef returns the given items; doi.org 404s; every other database is empty
function mockCrossRefOnly(items: any[]) {
  mockFetch.mockImplementation((url: string) => {
    if (url.startsWith('https://doi.org/')) return notFound();
    if (url.includes('crossref')) return ok({ message: { items } });
    return ok({});
  });
}

const parse = (result: { content: Array<{ text: string }> }) => JSON.parse(result.content[0].text);

describe('verifyCitation tool (scoring paths)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cache.clear();
  });

  it('normalizes DOI.org CSL-JSON metadata', async () => {
    mockFetch.mockImplementation(() => ok({
      title: ['Array Title'],
      author: [{ family: 'Solo' }],
      issued: { 'date-parts': [[2001]] },
      DOI: '10.1/x',
      'container-title': ['Journal A'],
      abstract: '<jats:p>Plain</jats:p>',
    }));

    const parsed = parse(await verifyCitation({ doi: 'https://dx.doi.org/10.1/x' }));

    expect(mockFetch.mock.calls[0][0]).toBe('https://doi.org/10.1/x');
    expect(parsed).toMatchObject({
      verified: true,
      title: 'Array Title',
      authors: ['Solo'],
      year: 2001,
      journal: 'Journal A',
      abstractFromArticle: 'Plain',
      doiUrl: 'https://doi.org/10.1/x',
    });
  });

  it('falls back to database search when DOI lookup fails', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning'], published: { 'date-parts': [[2015]] }, DOI: '10.1/dl' }]);

    const parsed = parse(await verifyCitation({ doi: '10.1/bad', title: 'Deep Learning', year: 2015 }));

    expect(parsed.verified).toBe(true);
    expect(parsed.source).toBe('CrossRef');
    expect(parsed.doi).toBe('10.1/dl');
  });

  it('reports high confidence when score reaches the high-confidence threshold', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning'], published: { 'date-parts': [[2015]] }, DOI: '10.1/dl' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep Learning', year: 2015 }));

    expect(parsed.confidence).toBe('high');
    expect(parsed.message).toContain('high confidence');
    expect(parsed.doiUrl).toBe('https://doi.org/10.1/dl');
  });

  it('reports medium confidence for a title-only match', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning'], DOI: '10.1/dl' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep Learning' }));

    expect(parsed.verified).toBe(true);
    expect(parsed.confidence).toBe('medium');
    expect(parsed.doiUrl).toBe('https://doi.org/10.1/dl');
    expect(parsed.message).toContain('verify details match');
  });

  it('reports medium confidence just below the high-confidence threshold (title + adjacent year = 4)', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning'], published: { 'date-parts': [[2016]] }, DOI: '10.1/dl' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep Learning', year: 2015 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'medium' });
  });

  it('verifies with high confidence on author and exact year alone (2 + 3 = 5)', async () => {
    mockCrossRefOnly([{
      title: ['Differently Worded Title'],
      author: [{ given: 'Yann', family: 'LeCun' }],
      published: { 'date-parts': [[2015]] },
      DOI: '10.1/lecun',
    }]);

    const parsed = parse(await verifyCitation({ title: 'Deep Learning', authors: ['LeCun'], year: 2015 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1/lecun' });
  });

  it.each(['http://doi.org/10.1/x', 'doi.org/10.1/x', 'https://doi.org/10.1/x'])(
    'strips the resolver prefix from %s before resolving',
    async (doi) => {
      mockFetch.mockImplementation(() => ok({ title: 'T', DOI: '10.1/x' }));

      await verifyCitation({ doi });

      expect(mockFetch.mock.calls[0][0]).toBe('https://doi.org/10.1/x');
    },
  );

  it('falls back to database search when doi.org returns a body that is not JSON', async () => {
    // e.g. a publisher landing page when content negotiation is not supported
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('https://doi.org/')) {
        return Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token <')) });
      }
      if (url.includes('crossref')) return ok({ message: { items: [{ title: ['Deep Learning'], DOI: '10.1/dl' }] } });
      return ok({});
    });

    const parsed = parse(await verifyCitation({ doi: '10.1/landing', title: 'Deep Learning' }));

    expect(parsed).toMatchObject({ verified: true, source: 'CrossRef', doi: '10.1/dl' });
  });

  it('CURRENT BEHAVIOUR (suspected bug): verifies a resolvable DOI even when its metadata contradicts the cited title and authors', async () => {
    // The DOI path never scores the metadata against the citation, so a fabricated title
    // attached to a real DOI comes back "verified"
    mockFetch.mockImplementation(() => ok({
      title: 'Deep learning',
      author: [{ given: 'Yann', family: 'LeCun' }],
      issued: { 'date-parts': [[2015]] },
      DOI: '10.1038/nature14539',
    }));

    const parsed = parse(await verifyCitation({
      doi: '10.1038/nature14539',
      title: 'Quantum Entanglement in Medieval Basket Weaving Guilds',
      authors: ['Zzyzx'],
      year: 1999,
    }));

    expect(parsed).toMatchObject({ verified: true, source: 'DOI.org', title: 'Deep learning' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('CURRENT BEHAVIOUR (suspected bug): an empty author name verifies an unrelated paper from the same year', async () => {
    mockCrossRefOnly([{
      title: ['Prayer Basket'],
      author: [{ given: 'Ann', family: 'Other' }],
      published: { 'date-parts': [[2019]] },
      DOI: '10.1525/x',
    }]);

    const parsed = parse(await verifyCitation({
      title: 'Quantum Entanglement in Medieval Basket Weaving Guilds',
      authors: [''],
      year: 2019,
    }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1525/x' });
  });

  it('returns possible matches when the best score is below the match threshold', async () => {
    mockCrossRefOnly([{ title: ['Something Else Entirely'], DOI: '10.1/other' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep Learning', authors: ['Nobody'] }));

    expect(parsed.verified).toBe(false);
    expect(parsed.message).toContain('Could not confidently verify');
    expect(parsed.possibleMatches).toEqual([
      expect.objectContaining({ title: 'Something Else Entirely', doiUrl: 'https://doi.org/10.1/other' }),
    ]);
    expect(parsed.errors).toBeUndefined();
  });

  it('reports failed databases when it cannot confidently verify, since one may hold the match', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('https://doi.org/')) return notFound();
      if (url.includes('crossref')) return ok({ message: { items: [{ title: ['Something Else Entirely'], DOI: '10.1/other' }] } });
      if (url.includes('openalex')) return Promise.resolve({ ok: false, status: 503, statusText: 'Service Unavailable' });
      return ok({});
    });

    const parsed = parse(await verifyCitation({ title: 'Deep Learning', authors: ['Nobody'] }));

    expect(parsed.verified).toBe(false);
    expect(parsed.errors).toEqual([{ database: 'OpenAlex', code: 'API_ERROR', message: 'HTTP 503: Service Unavailable' }]);
  });

  it('does not verify a fabricated citation whose only match is the year', async () => {
    mockCrossRefOnly([{ title: ['Prayer Basket'], published: { 'date-parts': [[2019]] }, DOI: '10.1525/x' }]);

    const parsed = parse(await verifyCitation({
      title: 'Quantum Entanglement in Medieval Basket Weaving Guilds',
      authors: ['Zzyzx'],
      year: 2019,
    }));

    expect(parsed.verified).toBe(false);
    expect(parsed.message).toContain('Could not confidently verify');
  });

  it('builds the search query from title, authors and journal', async () => {
    mockCrossRefOnly([]);

    await verifyCitation({ title: 'T', authors: ['A One', 'B Two'], journal: 'J' });

    const crossrefUrl = mockFetch.mock.calls.map(c => c[0]).find((u: string) => u.includes('crossref'));
    expect(decodeURIComponent(crossrefUrl)).toContain('query=T A One B Two J');
  });

  it('includes database errors when nothing is found', async () => {
    mockFetch.mockImplementation(notFound);

    const parsed = parse(await verifyCitation({ title: 'Anything' }));

    expect(parsed.verified).toBe(false);
    expect(parsed.errors.length).toBeGreaterThan(0);
    expect(parsed.searchedSources).toHaveLength(8);
  });

  it('does not cache unverified results', async () => {
    mockCrossRefOnly([]);

    await verifyCitation({ title: 'Missing' });

    expect(cache.size()).toBe(0);
  });
});

describe('verifyCitation tool (related works and ambiguous titles)', () => {
  const ALPHAFOLD = 'Highly accurate protein structure prediction with AlphaFold';
  const y2021 = { 'date-parts': [[2021]] };
  const recommendation = {
    title: [`Faculty Opinions recommendation of ${ALPHAFOLD}.`],
    published: y2021,
    DOI: '10.3410/f.740477161.793587538',
    type: 'peer-review',
  };
  const paper = {
    title: [ALPHAFOLD],
    author: [{ given: 'John', family: 'Jumper' }],
    published: y2021,
    DOI: '10.1038/s41586-021-03819-2',
    type: 'journal-article',
  };

  beforeEach(() => {
    vi.resetAllMocks();
    cache.clear();
  });

  it('returns the AlphaFold paper, not the recommendation of it (issue 3)', async () => {
    // Regression: the recommendation contains the title and shares the year, so it scored as
    // a high-confidence match and, listed first, was returned as the paper
    mockCrossRefOnly([recommendation, paper]);

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, year: 2021 }));

    expect(parsed).toMatchObject({
      verified: true,
      confidence: 'high',
      doi: '10.1038/s41586-021-03819-2',
      title: ALPHAFOLD,
    });
  });

  it('does not verify the AlphaFold citation against the recommendation alone', async () => {
    mockCrossRefOnly([recommendation]);

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, year: 2021 }));

    expect(parsed.verified).toBe(false);
    expect(parsed.message).toContain('Could not confidently verify');
    expect(parsed.possibleMatches).toEqual([
      expect.objectContaining({ doi: '10.3410/f.740477161.793587538' }),
    ]);
    expect(cache.size()).toBe(0);
  });

  it.each([
    'Recommendation of %s',
    'Comment on %s',
    'Correction to: %s',
    'Author Correction: %s',
    'Erratum: %s',
    'Corrigendum to "%s"',
    'Reply to %s',
    'Response to %s',
    'Retraction of %s',
    'RETRACTED: %s',
    'Editorial: %s',
    'Review of %s',
    '%s: Erratum',
    '%s (Reply)',
  ])('does not verify the paper against "%s", even with its authors and year', async (pattern) => {
    mockCrossRefOnly([{ ...paper, title: [pattern.replace('%s', ALPHAFOLD)], DOI: '10.1/related' }]);

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, authors: ['Jumper'], year: 2021 }));

    expect(parsed.verified).toBe(false);
    expect(parsed.ambiguous).toBeUndefined();
  });

  it('verifies an erratum when the erratum itself is cited', async () => {
    mockCrossRefOnly([paper, { ...paper, title: [`Erratum: ${ALPHAFOLD}`], DOI: '10.1/erratum' }]);

    const parsed = parse(await verifyCitation({ title: `Erratum: ${ALPHAFOLD}`, year: 2021 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1/erratum' });
  });

  it('verifies with high confidence despite casing, punctuation and a trailing full stop', async () => {
    mockCrossRefOnly([{ ...paper, title: ['HIGHLY ACCURATE PROTEIN-STRUCTURE PREDICTION, WITH ALPHAFOLD.'] }]);

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, year: 2021 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1038/s41586-021-03819-2' });
  });

  it('verifies a title cited without its subtitle, at medium confidence on title and year', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning: Methods and Applications'], published: y2021, DOI: '10.1/sub' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning', year: 2021 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'medium', doi: '10.1/sub' });
    expect(parsed.message).toContain('verify details match');
  });

  it('verifies a title the database truncated, with high confidence once an author matches', async () => {
    mockCrossRefOnly([{
      title: ['A Study of Graph Neural Networks for Molecular Property'],
      author: [{ given: 'Jane', family: 'Smith' }],
      published: { 'date-parts': [[2022]] },
      DOI: '10.1/trunc',
    }]);

    const parsed = parse(await verifyCitation({
      title: 'A Study of Graph Neural Networks for Molecular Property Prediction in Chemistry',
      authors: ['Smith'],
      year: 2021,
    }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1/trunc' });
  });

  it('does not verify a partial title match with nothing else to support it', async () => {
    mockCrossRefOnly([{ title: ['Deep Learning: Methods and Applications'], DOI: '10.1/sub' }]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning' }));

    expect(parsed.verified).toBe(false);
    expect(parsed.possibleMatches).toEqual([expect.objectContaining({ doi: '10.1/sub' })]);
  });

  it('prefers a primary record over a peer review with the same title and year', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('crossref')) return ok({ message: { items: [{ ...paper, DOI: '10.1/review', type: 'peer-review' }] } });
      if (url.includes('openalex')) {
        return ok({ results: [{ title: ALPHAFOLD, publication_year: 2021, doi: 'https://doi.org/10.1/article', type: 'article' }] });
      }
      return ok({});
    });

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, year: 2021 }));

    expect(parsed).toMatchObject({ verified: true, source: 'OpenAlex', doi: '10.1/article' });
  });

  it('answers ambiguous, not verified, when several DOIs contain the title and none is exact', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.includes('crossref')) {
        return ok({ message: { items: [
          { title: [`${ALPHAFOLD}: a perspective`], author: [{ given: 'Ann', family: 'Other' }], published: y2021, DOI: '10.1/perspective' },
          { title: [`Notes on ${ALPHAFOLD}`], published: y2021, DOI: '10.1/notes' },
          { title: ['Something else'], published: y2021, DOI: '10.1/else' },
        ] } });
      }
      if (url.includes('openalex')) return Promise.resolve({ ok: false, status: 503, statusText: 'Service Unavailable' });
      return ok({});
    });

    const parsed = parse(await verifyCitation({ title: ALPHAFOLD, year: 2021 }));

    expect(parsed).toEqual({
      verified: false,
      ambiguous: true,
      message: expect.stringContaining('Ambiguous: 2 different publications'),
      candidates: [
        {
          source: 'CrossRef',
          title: `${ALPHAFOLD}: a perspective`,
          authors: ['Ann Other'],
          year: 2021,
          doi: '10.1/perspective',
          doiUrl: 'https://doi.org/10.1/perspective',
        },
        {
          source: 'CrossRef',
          title: `Notes on ${ALPHAFOLD}`,
          year: 2021,
          doi: '10.1/notes',
          doiUrl: 'https://doi.org/10.1/notes',
        },
      ],
      // A database that failed may hold the exact match
      errors: [{ database: 'OpenAlex', code: 'API_ERROR', message: 'HTTP 503: Service Unavailable' }],
    });
    expect(cache.size()).toBe(0);
  });

  it('verifies the partial title that matches authors and year when a bare partial was also found', async () => {
    // A paper cited without its subtitle, found next to a preprint with another DOI
    mockCrossRefOnly([
      { title: ['Deep learning: a preprint'], DOI: '10.48550/preprint' },
      {
        title: ['Deep Learning: Methods and Applications'],
        author: [{ given: 'Jane', family: 'Smith' }],
        published: y2021,
        DOI: '10.1/paper',
      },
    ]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning', authors: ['Smith'], year: 2021 }));

    expect(parsed).toMatchObject({ verified: true, confidence: 'high', doi: '10.1/paper' });
    expect(parsed.ambiguous).toBeUndefined();
  });

  it('lists only the candidates tied at the top in an ambiguous answer', async () => {
    mockCrossRefOnly([
      { title: ['Deep learning for chemistry'], published: y2021, DOI: '10.1/a' },
      { title: ['Deep learning in physics'], published: y2021, DOI: '10.1/b' },
      { title: ['Deep learning in biology'], published: { 'date-parts': [[2010]] }, DOI: '10.1/lower' },
    ]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning', year: 2021 }));

    expect(parsed).toMatchObject({ verified: false, ambiguous: true });
    expect(parsed.candidates.map((c: any) => c.doi)).toEqual(['10.1/a', '10.1/b']);
  });

  it('omits errors from an ambiguous answer when every database responded', async () => {
    mockCrossRefOnly([
      { title: ['Deep learning for chemistry'], DOI: '10.1/a' },
      { title: ['Deep learning in physics'], DOI: '10.1/b' },
    ]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning' }));

    expect(parsed).toMatchObject({ verified: false, ambiguous: true });
    expect(parsed.candidates.map((c: any) => c.doi)).toEqual(['10.1/a', '10.1/b']);
    expect(parsed.errors).toBeUndefined();
  });

  it('is not ambiguous when one of the candidates has the cited title exactly', async () => {
    mockCrossRefOnly([
      { title: ['Deep learning for chemistry'], DOI: '10.1/a' },
      { title: ['Deep learning in physics'], DOI: '10.1/b' },
      { title: ['Deep Learning'], DOI: '10.1/exact' },
    ]);

    const parsed = parse(await verifyCitation({ title: 'Deep learning' }));

    expect(parsed).toMatchObject({ verified: true, doi: '10.1/exact' });
  });
});

describe('verifyCitation tool (DOI-only scope)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cache.clear();
  });

  it('does not verify a strong match that has no DOI', async () => {
    mockCrossRefOnly([{ title: ['Attention Is All You Need'], published: { 'date-parts': [[2017]] } }]);

    const parsed = parse(await verifyCitation({ title: 'Attention Is All You Need', year: 2017 }));

    expect(parsed.verified).toBe(false);
    expect(parsed.message).toContain('No matching publications with a DOI');
  });

  it('picks the DOI-bearing record when a no-DOI record would score higher', async () => {
    mockFetch.mockImplementation((url: string) => {
      if (url.startsWith('https://doi.org/')) return notFound();
      if (url.includes('crossref')) return ok({ message: { items: [{ title: ['Attention Is All You Need'], DOI: '10.48550/arxiv.1706.03762' }] } });
      if (url.includes('inspirehep')) {
        return ok({ hits: { hits: [{ metadata: {
          titles: [{ title: 'Attention Is All You Need' }],
          authors: [{ full_name: 'Vaswani, Ashish' }],
          publication_info: [{ year: '2017' }],
        } }] } });
      }
      return ok({});
    });

    const parsed = parse(await verifyCitation({ title: 'Attention Is All You Need', authors: ['Vaswani'], year: 2017 }));

    expect(parsed.verified).toBe(true);
    expect(parsed.source).toBe('CrossRef');
    expect(parsed.doiUrl).toBe('https://doi.org/10.48550/arxiv.1706.03762');
  });

  it('falls back to the requested DOI when DOI.org metadata omits it', async () => {
    mockFetch.mockImplementation(() => ok({ title: 'No DOI field' }));

    const parsed = parse(await verifyCitation({ doi: '10.1/requested' }));

    expect(parsed.doi).toBe('10.1/requested');
    expect(parsed.doiUrl).toBe('https://doi.org/10.1/requested');
  });
});
