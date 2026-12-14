import type { MetricSeries } from './leaderboard.logic.mjs';

export const FINE_ROLLUP_SECONDS: number;
export const MAX_PROGRESSION_LINES: number;
export const MAX_PROGRESSION_WINDOWS: number;

export type ProgressionSession = {
    key: string;
    player: string;
    session: string;
    label: string;
    rank: number;
    score: number;
    firstSeen: number;
    lastSeen: number;
};

export type ProgressionWindow = {
    from: number;
    to: number;
    keys: string[];
    bestRank: number;
};

export type ProgressionLine = {
    key: string;
    player: string;
    session: string;
    label: string;
    rank: number;
    score: number;
    points: Array<[number, number]>;
};

export function rankProgressionSessions(
    coarseSeries: MetricSeries[],
    excludedPlayers?: string[],
): ProgressionSession[];
export function planProgressionWindows(
    sessions: ProgressionSession[],
    options: {
        coarseRollupSeconds: number;
        durationSeconds: number;
        rangeFromMs: number;
        rangeToMs: number;
        fineRollupSeconds?: number;
        maxWindows?: number;
    },
): ProgressionWindow[];
export function buildProgressionLines(
    sessions: ProgressionSession[],
    fineSeries: MetricSeries[],
    options: { durationSeconds: number; fineRollupSeconds?: number },
): ProgressionLine[];
export function niceAxisMax(value: number, tickCount?: number): number;
