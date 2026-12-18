export interface NormalizedPaper {
    source: string;
    title?: string;
    authors?: string[];
    year?: number;
    doi?: string;
    journal?: string;
    abstract?: string;
    type?: string;
}
export type DoiPaper = NormalizedPaper & {
    doi: string;
};
export interface DatabaseError {
    database: string;
    code: 'TIMEOUT' | 'PARSE_ERROR' | 'API_ERROR' | 'NETWORK' | 'ABORTED' | 'RATE_LIMITED';
    message: string;
}
export interface SearchResults {
    results: DoiPaper[];
    errors: DatabaseError[];
    sources: string[];
}
export interface VerificationResult {
    verified: boolean;
    confidence: 'high' | 'medium' | 'low' | 'none';
    score: number;
    match: NormalizedPaper | null;
    alternatives: NormalizedPaper[];
    errors: DatabaseError[];
    sourcesQueried: string[];
}
export interface DatabaseConfig {
    name: string;
    displayName: string;
    baseUrl: string;
    coverage: string;
}
export interface CitationInput {
    title?: string;
    authors?: string[];
    year?: number;
    doi?: string;
    journal?: string;
}
export interface BatchCitationInput {
    id?: string;
    title?: string;
    authors?: string[];
    year?: number;
    doi?: string;
    journal?: string;
}
export interface SearchInput {
    query: string;
    limit?: number;
    yearFrom?: number;
    yearTo?: number;
    source?: string;
}
export declare const EXACT_TITLE_POINTS = 3;
export declare const PARTIAL_TITLE_POINTS = 2;
export declare const MATCH_THRESHOLD = 3;
export declare const HIGH_CONFIDENCE_THRESHOLD = 5;
export declare const EARLY_EXIT_THRESHOLD = 8;
