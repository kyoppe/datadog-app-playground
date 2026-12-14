export const FINE_ROLLUP_SECONDS = 10;
export const MAX_PROGRESSION_LINES = 200;
export const MAX_PROGRESSION_WINDOWS = 6;

const MAX_FINE_EPOCHS = 40_000;
const WINDOW_LEAD_MS = 60 * 1000;
const WINDOW_TAIL_MS = 2 * 60 * 1000;
const WINDOW_MERGE_GAP_MS = 60 * 60 * 1000;

function sessionKey(player, session) {
    return `${player}\u0000${session}`;
}

function validPoints(points) {
    return (points ?? [])
        .filter(
            (point) =>
                Array.isArray(point) &&
                typeof point[0] === 'number' &&
                Number.isFinite(point[0]) &&
                typeof point[1] === 'number' &&
                Number.isFinite(point[1]),
        )
        .sort((left, right) => left[0] - right[0]);
}

/**
 * Turns the coarse `by {player,session}` series into ranked rounds. Labels follow the
 * leaderboard rule: a player with several rounds gets "#1", "#2", ... in play order.
 */
export function rankProgressionSessions(coarseSeries, excludedPlayers = []) {
    const excluded = new Set(excludedPlayers);
    const sessions = new Map();

    for (const item of coarseSeries ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        if (!player || !session || session === 'idle' || excluded.has(player)) continue;

        const points = validPoints(item.points);
        if (points.length === 0) continue;

        const key = sessionKey(player, session);
        const score = Math.max(...points.map(([, value]) => value));
        const firstSeen = points[0][0];
        const lastSeen = points[points.length - 1][0];
        const current = sessions.get(key);
        if (current) {
            current.score += score;
            current.firstSeen = Math.min(current.firstSeen, firstSeen);
            current.lastSeen = Math.max(current.lastSeen, lastSeen);
        } else {
            sessions.set(key, { key, player, session, score, firstSeen, lastSeen });
        }
    }

    const byPlayer = new Map();
    for (const entry of sessions.values()) {
        const rounds = byPlayer.get(entry.player) ?? [];
        rounds.push(entry);
        byPlayer.set(entry.player, rounds);
    }
    for (const [player, rounds] of byPlayer) {
        rounds.sort(
            (left, right) =>
                left.firstSeen - right.firstSeen || left.session.localeCompare(right.session),
        );
        rounds.forEach((entry, index) => {
            entry.label = rounds.length > 1 ? `${player} #${index + 1}` : player;
        });
    }

    return [...sessions.values()]
        .sort(
            (left, right) =>
                right.score - left.score ||
                left.player.localeCompare(right.player) ||
                left.session.localeCompare(right.session),
        )
        .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/**
 * Groups rounds into a few query windows that can use 10-second points without
 * exceeding the Datadog epoch limit. Rounds played close together share a window.
 */
export function planProgressionWindows(
    sessions,
    {
        coarseRollupSeconds,
        durationSeconds,
        rangeFromMs,
        rangeToMs,
        fineRollupSeconds = FINE_ROLLUP_SECONDS,
        maxWindows = MAX_PROGRESSION_WINDOWS,
    },
) {
    const coarseMs = Math.max(0, coarseRollupSeconds) * 1000;
    const durationMs = Math.max(0, durationSeconds) * 1000;
    const maxWindowMs = MAX_FINE_EPOCHS * fineRollupSeconds * 1000;

    const spans = sessions
        .map((session) => {
            const from = Math.max(rangeFromMs, session.firstSeen - WINDOW_LEAD_MS);
            const end = Math.max(
                session.firstSeen + coarseMs + durationMs,
                session.lastSeen + coarseMs,
            );
            const to = Math.min(rangeToMs, end + WINDOW_TAIL_MS);
            return { from, to, keys: [session.key], bestRank: session.rank };
        })
        .filter((span) => span.to > span.from)
        .sort((left, right) => left.from - right.from);

    const windows = [];
    for (const span of spans) {
        const current = windows[windows.length - 1];
        if (
            current &&
            span.from - current.to <= WINDOW_MERGE_GAP_MS &&
            Math.max(current.to, span.to) - current.from <= maxWindowMs
        ) {
            current.to = Math.max(current.to, span.to);
            current.keys.push(...span.keys);
            current.bestRank = Math.min(current.bestRank, span.bestRank);
        } else {
            windows.push({ ...span, keys: [...span.keys] });
        }
    }

    return windows
        .sort((left, right) => left.bestRank - right.bestRank)
        .slice(0, maxWindows)
        .sort((left, right) => left.from - right.from);
}

/**
 * Aligns every round to its own start: x is seconds since the round began (0 to the
 * game length), y is the cumulative score. The start is the first 10-second bucket in
 * which anyone in that round scored.
 */
export function buildProgressionLines(
    sessions,
    fineSeries,
    { durationSeconds, fineRollupSeconds = FINE_ROLLUP_SECONDS },
) {
    const seriesByKey = new Map();
    const roundStart = new Map();

    for (const item of fineSeries ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        if (!player || !session) continue;

        const points = validPoints(item.points);
        if (points.length === 0) continue;

        const key = sessionKey(player, session);
        seriesByKey.set(key, [...(seriesByKey.get(key) ?? []), ...points]);
        roundStart.set(session, Math.min(roundStart.get(session) ?? Infinity, points[0][0]));
    }

    const lines = [];
    for (const session of sessions) {
        const points = seriesByKey.get(session.key);
        const start = roundStart.get(session.session);
        if (!points || start === undefined) continue;

        const byElapsed = new Map([[0, 0]]);
        let runningMax = 0;
        for (const [timestamp, value] of points.sort((left, right) => left[0] - right[0])) {
            const elapsed = Math.min(
                durationSeconds,
                Math.max(0, Math.round((timestamp - start) / 1000) + fineRollupSeconds),
            );
            runningMax = Math.max(runningMax, value);
            byElapsed.set(elapsed, Math.max(byElapsed.get(elapsed) ?? 0, runningMax));
        }

        lines.push({
            key: session.key,
            player: session.player,
            session: session.session,
            label: session.label,
            rank: session.rank,
            score: session.score,
            points: [...byElapsed.entries()].sort((left, right) => left[0] - right[0]),
        });
    }

    return lines.sort((left, right) => left.rank - right.rank);
}

/** Rounds a chart maximum up to a readable 1, 2, 2.5 or 5 step. */
export function niceAxisMax(value, tickCount = 4) {
    if (!Number.isFinite(value) || value <= 0) return tickCount * 10;
    const rawStep = value / tickCount;
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const step = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= rawStep) * magnitude;
    return step * tickCount;
}
