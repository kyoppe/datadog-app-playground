import { queryMetrics } from '@datadog/action-catalog/dd/metrics';
import {
    buildLeaderboardWithCategorySeries,
    jstDateRangeWindow,
    rollupSecondsForRange,
    type LeaderboardData,
    type MetricSeries,
} from './leaderboard.logic.mjs';
import {
    buildProgressionLines,
    FINE_ROLLUP_SECONDS,
    MAX_PROGRESSION_LINES,
    planProgressionWindows,
    rankProgressionSessions,
    type ProgressionLine,
} from './progression.logic.mjs';

type TagFilter = {
    key: string;
    value: string;
};

const METRIC = 'test.minecraftdog.points';

type LeaderboardResult = LeaderboardData & {
    date: string;
    fromDate: string;
    toDate: string;
    gameDuration: string;
    error: string | null;
};

const SOURCES = ['mining', 'build', 'craft', 'move'] as const;

function emptyResult(
    fromDate: string,
    toDate: string,
    gameDuration: string,
    error: string,
): LeaderboardResult {
    return {
        date: fromDate,
        fromDate,
        toDate,
        gameDuration,
        rows: [],
        sourceLeaders: {},
        diamondLeaders: [],
        obsidianLeaders: [],
        error,
    };
}

function cleanTagPart(value: unknown, kind: 'key' | 'value'): string | null {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!text) return null;

    if (kind === 'key') {
        return /^[a-zA-Z][a-zA-Z0-9_.-]{0,62}$/.test(text) ? text : null;
    }

    return /^[\p{L}\p{N}_.:/-]{1,120}$/u.test(text) ? text : null;
}

function normalizeFilters(filters: unknown): TagFilter[] {
    if (!Array.isArray(filters)) return [];

    const byKey = new Map<string, string>();
    for (const filter of filters) {
        if (!filter || typeof filter !== 'object') continue;
        const candidate = filter as Record<string, unknown>;
        const key = cleanTagPart(candidate.key, 'key');
        const value = cleanTagPart(candidate.value, 'value');
        if (key && value) byKey.set(key, value);
    }

    return [...byKey].map(([key, value]) => ({ key, value }));
}

function normalizeExcludedPlayers(players: unknown): string[] {
    if (!Array.isArray(players)) return [];
    return [...new Set(players
        .filter((player): player is string => typeof player === 'string')
        .map((player) => cleanTagPart(player, 'value'))
        .filter((player): player is string => player !== null))];
}

function makeFilterText(
    filters: TagFilter[],
    excludedPlayers: string[],
    gameDuration: string,
    extraFilter?: TagFilter,
    omitKeys: string[] = [],
): string {
    const omitted = new Set([...omitKeys, 'game_duration']);
    const parts = filters
        .filter((filter) => !omitted.has(filter.key))
        .map(({ key, value }) => `${key}:${value}`);
    parts.push(`game_duration:${gameDuration}`);
    if (extraFilter) parts.push(`${extraFilter.key}:${extraFilter.value}`);
    parts.push(...excludedPlayers.map((player) => `!player:${player}`));
    return parts.join(',');
}

function makeQuery(
    filters: TagFilter[],
    excludedPlayers: string[],
    gameDuration: string,
    groupBy: string,
    rollupSeconds: number,
    extraFilter?: TagFilter,
    omitKeys: string[] = [],
): string {
    const filterText = makeFilterText(
        filters,
        excludedPlayers,
        gameDuration,
        extraFilter,
        omitKeys,
    );
    return `sum:${METRIC}{${filterText}} by {${groupBy}}.rollup(max, ${rollupSeconds})`;
}

function normalizeSeries(response: Awaited<ReturnType<typeof queryMetrics>>): MetricSeries[] {
    return (response.series ?? []).map((series) => {
        const tags: Record<string, string> = {};
        for (const tag of series.tag_set ?? []) {
            const separator = tag.indexOf(':');
            if (separator > 0) tags[tag.slice(0, separator)] = tag.slice(separator + 1);
        }

        return {
            tags,
            points: (series.pointlist ?? [])
                .filter(
                    (point): point is [number, number] =>
                        Array.isArray(point) &&
                        typeof point[0] === 'number' &&
                        typeof point[1] === 'number',
                )
                .map(([timestamp, value]) => [timestamp, value] as const),
        };
    });
}

async function runMetricQuery(query: string, from: string, to: string): Promise<MetricSeries[]> {
    const response = await queryMetrics({
        inputs: {
            query,
            time: { from, to },
        },
    });

    if (response.error || response.status === 'error') {
        throw new Error(String(response.error ?? response.message ?? 'Metric query failed.'));
    }
    return normalizeSeries(response);
}

export async function getLeaderboardRangeData(
    fromDate: string,
    toDate: string,
    gameDuration: string,
    filters: unknown,
    excludedPlayerNames: unknown,
): Promise<LeaderboardResult> {
    const window = jstDateRangeWindow(fromDate, toDate);
    if (!window) {
        return emptyResult(
            fromDate,
            toDate,
            gameDuration,
            '期間はJSTの日付で指定してください。未来日や365日を超える範囲は選べません。',
        );
    }
    if (gameDuration !== '3' && gameDuration !== '5') {
        return emptyResult(
            fromDate,
            toDate,
            gameDuration,
            '試合時間は3分または5分を指定してください。',
        );
    }

    const rollupSeconds = rollupSecondsForRange(window.from, window.to);
    if (!rollupSeconds) {
        return emptyResult(
            fromDate,
            toDate,
            gameDuration,
            'メトリクスを取得する期間が無効です。',
        );
    }

    const safeFilters = normalizeFilters(filters).filter((filter) => filter.key !== 'game_duration');
    const excluded = normalizeExcludedPlayers(excludedPlayerNames);
    const mainQuery = makeQuery(
        safeFilters,
        excluded,
        gameDuration,
        'player,source,session',
        rollupSeconds,
    );
    const sourceQueries = Object.fromEntries(
        SOURCES.map((source) => [
            source,
            makeQuery(
                safeFilters,
                excluded,
                gameDuration,
                'player,session',
                rollupSeconds,
                { key: 'source', value: source },
                ['source', 'block_type'],
            ),
        ]),
    );
    const diamondQuery = makeQuery(
        safeFilters,
        excluded,
        gameDuration,
        'player,session',
        rollupSeconds,
        { key: 'block_type', value: 'diamond_ore' },
        ['block_type'],
    );
    const obsidianQuery = makeQuery(
        safeFilters,
        excluded,
        gameDuration,
        'player,session',
        rollupSeconds,
        { key: 'block_type', value: 'obsidian' },
        ['block_type'],
    );

    try {
        const [mainSeries, diamondSeries, obsidianSeries, sourceResults] = await Promise.all([
            runMetricQuery(mainQuery, window.from, window.to),
            runMetricQuery(diamondQuery, window.from, window.to),
            runMetricQuery(obsidianQuery, window.from, window.to),
            Promise.all(
                SOURCES.map(async (source) => [
                    source,
                    await runMetricQuery(sourceQueries[source], window.from, window.to),
                ] as const),
            ),
        ]);
        const sourceSeries = Object.fromEntries(sourceResults);

        return {
            date: fromDate,
            fromDate,
            toDate,
            gameDuration,
            ...buildLeaderboardWithCategorySeries(
                mainSeries,
                sourceSeries,
                diamondSeries,
                obsidianSeries,
                excluded,
            ),
            error: null,
        };
    } catch (error) {
        return emptyResult(
            fromDate,
            toDate,
            gameDuration,
            error instanceof Error ? error.message : 'Datadogメトリクスを取得できませんでした。',
        );
    }
}

type ProgressionResult = {
    fromDate: string;
    toDate: string;
    gameDuration: string;
    durationSeconds: number;
    lines: ProgressionLine[];
    totalRounds: number;
    omittedRounds: number;
    error: string | null;
};

function emptyProgression(
    fromDate: string,
    toDate: string,
    gameDuration: string,
    error: string | null,
): ProgressionResult {
    return {
        fromDate,
        toDate,
        gameDuration,
        durationSeconds: gameDuration === '5' ? 300 : 180,
        lines: [],
        totalRounds: 0,
        omittedRounds: 0,
        error,
    };
}

/**
 * Score progression for the same period, game length and tag conditions as the
 * leaderboard. Each round is aligned to its own start (0 to 3 or 5 minutes).
 */
export async function getScoreProgressionRangeData(
    fromDate: string,
    toDate: string,
    gameDuration: string,
    filters: unknown,
    excludedPlayerNames: unknown,
): Promise<ProgressionResult> {
    const window = jstDateRangeWindow(fromDate, toDate);
    if (!window) {
        return emptyProgression(
            fromDate,
            toDate,
            gameDuration,
            '期間はJSTの日付で指定してください。未来日や365日を超える範囲は選べません。',
        );
    }
    if (gameDuration !== '3' && gameDuration !== '5') {
        return emptyProgression(fromDate, toDate, gameDuration, '試合時間は3分または5分を指定してください。');
    }

    const coarseRollupSeconds = rollupSecondsForRange(window.from, window.to);
    if (!coarseRollupSeconds) {
        return emptyProgression(fromDate, toDate, gameDuration, 'メトリクスを取得する期間が無効です。');
    }

    const safeFilters = normalizeFilters(filters).filter((filter) => filter.key !== 'game_duration');
    const excluded = normalizeExcludedPlayers(excludedPlayerNames);
    const durationSeconds = Number(gameDuration) * 60;

    try {
        const coarseSeries = await runMetricQuery(
            makeQuery(safeFilters, excluded, gameDuration, 'player,session', coarseRollupSeconds),
            window.from,
            window.to,
        );
        const ranked = rankProgressionSessions(coarseSeries, excluded);
        const candidates = ranked.slice(0, MAX_PROGRESSION_LINES);
        const windows = planProgressionWindows(candidates, {
            coarseRollupSeconds,
            durationSeconds,
            rangeFromMs: Date.parse(window.from),
            rangeToMs: Date.parse(window.to),
        });
        const windowKeys = new Set(windows.flatMap((item) => item.keys));
        const plotted = candidates.filter((session) => windowKeys.has(session.key));

        const fineSeries = (
            await Promise.all(
                windows.map((item) =>
                    runMetricQuery(
                        makeQuery(
                            safeFilters,
                            excluded,
                            gameDuration,
                            'player,session',
                            FINE_ROLLUP_SECONDS,
                        ),
                        new Date(item.from).toISOString(),
                        new Date(item.to).toISOString(),
                    ),
                ),
            )
        ).flat();

        const lines = buildProgressionLines(plotted, fineSeries, { durationSeconds });
        return {
            ...emptyProgression(fromDate, toDate, gameDuration, null),
            lines,
            totalRounds: ranked.length,
            omittedRounds: Math.max(0, ranked.length - lines.length),
        };
    } catch (error) {
        return emptyProgression(
            fromDate,
            toDate,
            gameDuration,
            error instanceof Error ? error.message : 'Datadogメトリクスを取得できませんでした。',
        );
    }
}

export async function getLeaderboardData(
    date: string,
    filters: unknown,
    excludedPlayerNames: unknown,
): Promise<LeaderboardResult> {
    return getLeaderboardRangeData(date, date, '3', filters, excludedPlayerNames);
}
