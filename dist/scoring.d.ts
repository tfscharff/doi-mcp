import type { NormalizedPaper, CitationInput } from './types.js';
export type TitleMatch = 'exact' | 'partial' | 'related' | 'none';
export declare function normalizeTitle(title: string): string;
export declare function compareTitles(resultTitle?: string, queryTitle?: string): TitleMatch;
export declare function calculateMatchScore(result: NormalizedPaper, filters: CitationInput): number;
export declare function hasIdentityMatch(result: NormalizedPaper, filters: CitationInput): boolean;
export interface BestMatch<T> {
    match: T | null;
    score: number;
    highConfidence: boolean;
    ambiguous: T[];
}
export declare function findBestMatch<T extends NormalizedPaper>(papers: T[], filters: CitationInput): BestMatch<T>;
