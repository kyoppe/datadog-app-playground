import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildProgressionLines,
    niceAxisMax,
    planProgressionWindows,
    rankProgressionSessions,
} from '../src/progression.logic.mjs';

const MINUTE = 60 * 1000;

test('progression rounds use leaderboard ranking, labels and exclusions', () => {
    const sessions = rankProgressionSessions(
        [
            { tags: { player: 'Aoi', session: 's2' }, points: [[10 * MINUTE, 30]] },
            { tags: { player: 'Aoi', session: 's1' }, points: [[0, 10], [MINUTE, 50]] },
            { tags: { player: 'Ren', session: 's1' }, points: [[0, 40]] },
            { tags: { player: 'Teacher', session: 's1' }, points: [[0, 999]] },
            { tags: { player: 'Aoi', session: 'idle' }, points: [[0, 999]] },
        ],
        ['Teacher'],
    );

    assert.deepEqual(
        sessions.map(({ label, score, rank }) => ({ label, score, rank })),
        [
            { label: 'Aoi #1', score: 50, rank: 1 },
            { label: 'Ren', score: 40, rank: 2 },
            { label: 'Aoi #2', score: 30, rank: 3 },
        ],
    );
});

test('rounds played close together share one 10-second query window', () => {
    const sessions = [
        { key: 'a', rank: 1, firstSeen: 0, lastSeen: 0 },
        { key: 'b', rank: 2, firstSeen: 20 * MINUTE, lastSeen: 20 * MINUTE },
        { key: 'c', rank: 3, firstSeen: 5 * 24 * 60 * MINUTE, lastSeen: 5 * 24 * 60 * MINUTE },
    ];
    const windows = planProgressionWindows(sessions, {
        coarseRollupSeconds: 60,
        durationSeconds: 180,
        rangeFromMs: -10 * MINUTE,
        rangeToMs: 10 * 24 * 60 * MINUTE,
    });

    assert.equal(windows.length, 2);
    assert.deepEqual(windows[0].keys, ['a', 'b']);
    assert.equal(windows[0].from, -MINUTE);
    assert.equal(windows[0].to, 20 * MINUTE + MINUTE + 3 * MINUTE + 2 * MINUTE);
    assert.deepEqual(windows[1].keys, ['c']);
    for (const window of windows) {
        assert.ok((window.to - window.from) / 10_000 <= 40_000);
    }
});

test('window count is capped while keeping the best-ranked rounds', () => {
    const sessions = Array.from({ length: 5 }, (_, index) => ({
        key: `s${index}`,
        rank: 5 - index,
        firstSeen: index * 24 * 60 * MINUTE,
        lastSeen: index * 24 * 60 * MINUTE,
    }));
    const windows = planProgressionWindows(sessions, {
        coarseRollupSeconds: 60,
        durationSeconds: 180,
        rangeFromMs: 0,
        rangeToMs: 10 * 24 * 60 * MINUTE,
        maxWindows: 2,
    });

    assert.deepEqual(windows.map((window) => window.keys[0]), ['s3', 's4']);
});

test('curves start at zero and are aligned to the start of each round', () => {
    const start = 1_000_000;
    const sessions = [
        { key: 'Aoi\u0000s1', player: 'Aoi', session: 's1', label: 'Aoi', rank: 1, score: 90 },
        { key: 'Ren\u0000s1', player: 'Ren', session: 's1', label: 'Ren', rank: 2, score: 20 },
    ];
    const fineSeries = [
        {
            tags: { player: 'Aoi', session: 's1' },
            points: [[start, 5], [start + 10_000, 40], [start + 20_000, 35], [start + 180_000, 90]],
        },
        { tags: { player: 'Ren', session: 's1' }, points: [[start + 30_000, 20]] },
    ];

    const lines = buildProgressionLines(sessions, fineSeries, { durationSeconds: 180 });

    assert.deepEqual(lines[0].points, [[0, 0], [10, 5], [20, 40], [30, 40], [180, 90]]);
    assert.deepEqual(lines[1].points, [[0, 0], [40, 20]]);
});

test('axis maximum rounds up to a readable step', () => {
    assert.equal(niceAxisMax(65_486), 80_000);
    assert.equal(niceAxisMax(9_000), 10_000);
    assert.equal(niceAxisMax(0), 40);
});
