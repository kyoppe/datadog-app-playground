export type MetricPoint = readonly [number, number | null];

export type MetricSeries = {
    tags: Record<string, string>;
    points: MetricPoint[];
};

export type SourceMetricSeries = Partial<Record<string, MetricSeries[]>>;

export type LeaderboardEntry = {
    player: string;
    session: string;
    label: string;
    score: number;
    rank: number;
    firstSeen: number;
    sources: Record<string, number>;
};

export type LeaderboardData = {
    rows: LeaderboardEntry[];
    sourceLeaders: Record<string, LeaderboardEntry[]>;
    diamondLeaders: LeaderboardEntry[];
    obsidianLeaders: LeaderboardEntry[];
};

export type DateRangePreference = {
    preset: string;
    range: { fromDate: string; toDate: string };
};

export function todayInJst(now?: Date): string;
export function shiftDateValue(value: string, days: number): string;
export function jstDayWindow(value: string): { from: string; to: string } | null;
export function jstDateRangeWindow(
    fromDate: string,
    toDate: string,
    now?: Date,
): { from: string; to: string } | null;
export function rollupSecondsForRange(from: string, to: string): number | null;
export function presetDateRange(
    preset: string,
    now?: Date,
): { fromDate: string; toDate: string };
export function resolveDateRangePreference(
    preference: unknown,
    now?: Date,
): DateRangePreference;
export function buildLeaderboard(
    mainSeries: MetricSeries[],
    diamondSeries: MetricSeries[],
    obsidianSeries: MetricSeries[],
    excludedPlayers?: string[],
): LeaderboardData;
export function buildLeaderboardWithCategorySeries(
    mainSeries: MetricSeries[],
    sourceSeries: SourceMetricSeries,
    diamondSeries: MetricSeries[],
    obsidianSeries: MetricSeries[],
    excludedPlayers?: string[],
): LeaderboardData;
