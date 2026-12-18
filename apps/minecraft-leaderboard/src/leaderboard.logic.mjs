const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_QUERY_EPOCHS = 40_000;

function parseDateValue(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const timestamp = Date.UTC(year, month - 1, day);
    const date = new Date(timestamp);
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return { year, month, day, timestamp };
}

function dateValueFromUtc(timestamp) {
    const date = new Date(timestamp);
    return [
        String(date.getUTCFullYear()).padStart(4, '0'),
        String(date.getUTCMonth() + 1).padStart(2, '0'),
        String(date.getUTCDate()).padStart(2, '0'),
    ].join('-');
}

function maxPoint(points) {
    let score = -Infinity;
    let firstSeen = Infinity;
    for (const point of points ?? []) {
        if (!Array.isArray(point)) continue;
        const [timestamp, value] = point;
        if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
            firstSeen = Math.min(firstSeen, timestamp);
        }
        if (typeof value === 'number' && Number.isFinite(value)) {
            score = Math.max(score, value);
        }
    }
    return Number.isFinite(score) ? { score, firstSeen } : null;
}

function entryKey(player, session) {
    return `${player}\u0000${session}`;
}

function sortEntries(entries) {
    return [...entries].sort(
        (left, right) =>
            right.score - left.score ||
            left.player.localeCompare(right.player) ||
            left.session.localeCompare(right.session),
    );
}

function rankedEntries(entries) {
    return sortEntries(entries).map((entry, index) => ({ ...entry, rank: index + 1 }));
}

function specialLeaders(series, excluded, labels) {
    const totals = new Map();
    for (const item of series ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        if (!player || !session || session === 'idle' || excluded.has(player)) continue;

        const point = maxPoint(item.points);
        if (!point) continue;

        const key = entryKey(player, session);
        const current = totals.get(key);
        if (current) {
            current.score += point.score;
            current.firstSeen = Math.min(current.firstSeen, point.firstSeen);
        } else {
            totals.set(key, { player, session, score: point.score, firstSeen: point.firstSeen });
        }
    }

    return rankedEntries(
        [...totals.entries()].map(([key, entry]) => ({
            ...entry,
            label: labels.get(key) ?? entry.player,
        })),
    ).slice(0, 5);
}

export function todayInJst(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(now);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
}

export function shiftDateValue(value, days) {
    const parsed = parseDateValue(value);
    if (!parsed || !Number.isInteger(days)) return value;
    return dateValueFromUtc(parsed.timestamp + days * DAY_MS);
}

export function jstDayWindow(value) {
    const parsed = parseDateValue(value);
    if (!parsed) return null;

    const from = parsed.timestamp - JST_OFFSET_MS;
    const to = from + DAY_MS;
    return {
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
    };
}

export function jstDateRangeWindow(fromDate, toDate, now = new Date()) {
    const from = parseDateValue(fromDate);
    const to = parseDateValue(toDate);
    const today = todayInJst(now);
    if (!from || !to || from.timestamp > to.timestamp || toDate > today) return null;

    const days = Math.floor((to.timestamp - from.timestamp) / DAY_MS) + 1;
    if (days > 365) return null;

    const fromMs = from.timestamp - JST_OFFSET_MS;
    const endOfRangeMs = to.timestamp + DAY_MS - JST_OFFSET_MS;
    const toMs = toDate === today ? Math.min(endOfRangeMs, now.getTime()) : endOfRangeMs;
    if (toMs <= fromMs) return null;

    return {
        from: new Date(fromMs).toISOString(),
        to: new Date(toMs).toISOString(),
    };
}

export function rollupSecondsForRange(from, to) {
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return null;

    const durationSeconds = (toMs - fromMs) / 1000;
    const minutesPerEpoch = Math.ceil(durationSeconds / MAX_QUERY_EPOCHS / 60);
    return Math.max(1, minutesPerEpoch) * 60;
}

export function presetDateRange(preset, now = new Date()) {
    const today = todayInJst(now);
    if (preset === 'yesterday') {
        const yesterday = shiftDateValue(today, -1);
        return { fromDate: yesterday, toDate: yesterday };
    }

    const days =
        preset === 'past7d' ? 7 :
        preset === 'past30d' ? 30 :
        preset === 'past365d' ? 365 : 1;
    return {
        fromDate: shiftDateValue(today, -(days - 1)),
        toDate: today,
    };
}

export function resolveDateRangePreference(preference, now = new Date()) {
    const defaultPreference = () => ({
        preset: 'today',
        range: presetDateRange('today', now),
    });
    if (!preference || typeof preference !== 'object') return defaultPreference();

    const { preset, fromDate, toDate } = preference;
    if (preset === 'custom') {
        if (
            typeof fromDate !== 'string' ||
            typeof toDate !== 'string' ||
            !jstDateRangeWindow(fromDate, toDate, now)
        ) {
            return defaultPreference();
        }
        return { preset, range: { fromDate, toDate } };
    }

    if (['today', 'yesterday', 'past7d', 'past30d', 'past365d'].includes(preset)) {
        return { preset, range: presetDateRange(preset, now) };
    }

    return defaultPreference();
}

export function buildLeaderboard(mainSeries, diamondSeries, obsidianSeries, excludedPlayers = []) {
    const excluded = new Set(excludedPlayers);
    const grouped = new Map();

    for (const item of mainSeries ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        const source = item.tags?.source || 'other';
        if (!player || !session || session === 'idle' || excluded.has(player)) continue;

        const point = maxPoint(item.points);
        if (!point) continue;

        const key = entryKey(player, session);
        let entry = grouped.get(key);
        if (!entry) {
            entry = {
                player,
                session,
                firstSeen: point.firstSeen,
                sources: {},
            };
            grouped.set(key, entry);
        }
        entry.firstSeen = Math.min(entry.firstSeen, point.firstSeen);
        entry.sources[source] = (entry.sources[source] ?? 0) + point.score;
    }

    const byPlayer = new Map();
    for (const entry of grouped.values()) {
        const sessions = byPlayer.get(entry.player) ?? [];
        sessions.push(entry);
        byPlayer.set(entry.player, sessions);
    }

    const labels = new Map();
    for (const [player, sessions] of byPlayer) {
        sessions.sort(
            (left, right) =>
                left.firstSeen - right.firstSeen || left.session.localeCompare(right.session),
        );
        sessions.forEach((entry, index) => {
            entry.label = sessions.length > 1 ? `${player} #${index + 1}` : player;
            entry.score = Object.values(entry.sources).reduce((sum, score) => sum + score, 0);
            labels.set(entryKey(player, entry.session), entry.label);
        });
    }

    const allRows = rankedEntries(grouped.values());
    const sourceLeaders = {};
    for (const source of ['mining', 'build', 'craft', 'move', 'smelt']) {
        sourceLeaders[source] = rankedEntries(
            [...grouped.values()]
                .filter((entry) => (entry.sources[source] ?? 0) > 0)
                .map((entry) => ({
                    ...entry,
                    score: entry.sources[source],
                })),
        ).slice(0, 3);
    }

    return {
        rows: allRows,
        sourceLeaders,
        diamondLeaders: specialLeaders(diamondSeries, excluded, labels),
        obsidianLeaders: specialLeaders(obsidianSeries, excluded, labels),
    };
}

function labelsForSessions(mainSeries) {
    const byPlayer = new Map();
    for (const item of mainSeries ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        if (!player || !session || session === 'idle') continue;

        const key = entryKey(player, session);
        const point = maxPoint(item.points);
        const sessions = byPlayer.get(player) ?? new Map();
        const previous = sessions.get(key);
        sessions.set(
            key,
            Math.min(previous ?? Infinity, point?.firstSeen ?? Infinity),
        );
        byPlayer.set(player, sessions);
    }

    const labels = new Map();
    for (const [player, sessions] of byPlayer) {
        const ordered = [...sessions.entries()].sort(
            (left, right) => left[1] - right[1] || left[0].localeCompare(right[0]),
        );
        ordered.forEach(([key], index) => {
            labels.set(key, ordered.length > 1 ? `${player} #${index + 1}` : player);
        });
    }
    return labels;
}

function leadersForSeries(series, labels, excluded) {
    const grouped = new Map();
    for (const item of series ?? []) {
        const player = item.tags?.player;
        const session = item.tags?.session;
        if (!player || !session || session === 'idle' || excluded.has(player)) continue;

        const point = maxPoint(item.points);
        if (!point) continue;

        const key = entryKey(player, session);
        const current = grouped.get(key);
        if (current) {
            current.score += point.score;
            current.firstSeen = Math.min(current.firstSeen, point.firstSeen);
        } else {
            grouped.set(key, {
                player,
                session,
                label: labels.get(key) ?? player,
                score: point.score,
                firstSeen: point.firstSeen,
            });
        }
    }
    return rankedEntries(grouped.values()).slice(0, 3);
}

export function buildLeaderboardWithCategorySeries(
    mainSeries,
    sourceSeries,
    diamondSeries,
    obsidianSeries,
    excludedPlayers = [],
) {
    const leaderboard = buildLeaderboard(mainSeries, diamondSeries, obsidianSeries, excludedPlayers);
    const excluded = new Set(excludedPlayers);
    const labels = labelsForSessions(mainSeries);
    const sourceLeaders = {};
    for (const source of ['mining', 'build', 'craft', 'move']) {
        sourceLeaders[source] = leadersForSeries(sourceSeries?.[source], labels, excluded);
    }

    return { ...leaderboard, sourceLeaders };
}
