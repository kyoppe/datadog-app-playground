import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildLeaderboard,
    buildLeaderboardWithCategorySeries,
    jstDateRangeWindow,
    jstDayWindow,
    presetDateRange,
    resolveDateRangePreference,
    rollupSecondsForRange,
    shiftDateValue,
    todayInJst,
} from '../src/leaderboard.logic.mjs';
import { advanceScrollPosition, getScrollOverflow } from '../src/score-scroll.logic.mjs';

test('scroll overflow follows the rendered content and viewport heights', () => {
    assert.equal(getScrollOverflow(203, 203), 0);
    assert.equal(getScrollOverflow(406, 203), 203);
    assert.equal(getScrollOverflow(180, 203), 0);
    assert.equal(getScrollOverflow(Number.NaN, 203), 0);
});

test('scroll position accumulates subpixel frame movement before DOM rounding', () => {
    let logicalPosition = 0;
    let renderedPosition = 0;

    for (let frame = 0; frame < 60; frame += 1) {
        logicalPosition = advanceScrollPosition(logicalPosition, 16, 26, 500);
        renderedPosition = Math.round(logicalPosition);
    }

    assert.equal(renderedPosition, 25);
});

test('daily selector uses the Tokyo calendar day', () => {
    assert.equal(todayInJst(new Date('2026-12-10T16:00:00.000Z')), '2026-12-11');
    assert.equal(todayInJst(new Date('2026-12-11T14:59:59.000Z')), '2026-12-11');
});

test('date stepping handles month and leap-day boundaries', () => {
    assert.equal(shiftDateValue('2024-02-28', 1), '2024-02-29');
    assert.equal(shiftDateValue('2024-02-29', 1), '2024-03-01');
    assert.equal(shiftDateValue('2026-12-01', -1), '2026-11-30');
    assert.equal(shiftDateValue('not-a-date', 1), 'not-a-date');
});

test('daily query window spans midnight to midnight in JST', () => {
    assert.deepEqual(jstDayWindow('2026-12-11'), {
        from: '2026-12-10T15:00:00.000Z',
        to: '2026-12-11T15:00:00.000Z',
    });
    assert.equal(jstDayWindow('2026-02-30'), null);
});

test('date-range presets and custom ranges use inclusive JST calendar days', () => {
    const now = new Date('2026-12-10T16:00:00.000Z');
    assert.deepEqual(presetDateRange('past7d', now), {
        fromDate: '2026-12-05',
        toDate: '2026-12-11',
    });
    assert.deepEqual(jstDateRangeWindow('2026-12-08', '2026-12-11', now), {
        from: '2026-12-07T15:00:00.000Z',
        to: '2026-12-10T16:00:00.000Z',
    });
    assert.equal(jstDateRangeWindow('2026-12-12', '2026-12-12', now), null);
    assert.equal(jstDateRangeWindow('2026-12-09', '2026-12-08', now), null);
});

test('saved date presets are recalculated for the current Tokyo date', () => {
    const now = new Date('2026-12-10T16:00:00.000Z');
    assert.deepEqual(resolveDateRangePreference({ preset: 'past7d' }, now), {
        preset: 'past7d',
        range: { fromDate: '2026-12-05', toDate: '2026-12-11' },
    });
});

test('saved custom date ranges are restored when they remain valid', () => {
    const now = new Date('2026-12-10T16:00:00.000Z');
    assert.deepEqual(resolveDateRangePreference({
        preset: 'custom',
        fromDate: '2026-12-08',
        toDate: '2026-12-10',
    }, now), {
        preset: 'custom',
        range: { fromDate: '2026-12-08', toDate: '2026-12-10' },
    });
});

test('invalid saved custom ranges fall back to today', () => {
    const now = new Date('2026-12-10T16:00:00.000Z');
    assert.deepEqual(resolveDateRangePreference({
        preset: 'custom',
        fromDate: '2026-12-12',
        toDate: '2026-12-12',
    }, now), {
        preset: 'today',
        range: { fromDate: '2026-12-11', toDate: '2026-12-11' },
    });
});

test('adaptive rollup stays under the Datadog epoch limit for a year-long query', () => {
    const now = new Date('2026-12-10T16:00:00.000Z');
    const window = jstDateRangeWindow('2025-12-12', '2026-12-11', now);
    assert.ok(window);

    const rollupSeconds = rollupSecondsForRange(window.from, window.to);
    assert.ok(rollupSeconds);
    assert.ok(rollupSeconds > 60);
    assert.ok(
        (Date.parse(window.to) - Date.parse(window.from)) / 1000 / rollupSeconds <= 40_000,
    );

    const oneDay = jstDayWindow('2026-12-11');
    assert.ok(oneDay);
    assert.equal(rollupSecondsForRange(oneDay.from, oneDay.to), 60);
    assert.equal(rollupSecondsForRange('invalid', oneDay.to), null);
});

test('leaderboard ranks each player round and excludes configured names', () => {
    const mainSeries = [
        {
            tags: { player: 'Aoi', session: 's1', source: 'mining' },
            points: [[100, 4], [200, 6]],
        },
        {
            tags: { player: 'Aoi', session: 's1', source: 'craft' },
            points: [[100, 3], [200, 4]],
        },
        {
            tags: { player: 'Aoi', session: 's2', source: 'mining' },
            points: [[300, 5]],
        },
        {
            tags: { player: 'Instructor', session: 's3', source: 'mining' },
            points: [[400, 90]],
        },
        {
            tags: { player: 'Aoi', session: 'idle', source: 'mining' },
            points: [[500, 999]],
        },
    ];
    const diamondSeries = [
        { tags: { player: 'Aoi', session: 's1' }, points: [[100, 1], [200, 2]] },
        { tags: { player: 'Instructor', session: 's3' }, points: [[400, 99]] },
    ];
    const obsidianSeries = [
        { tags: { player: 'Aoi', session: 's2' }, points: [[300, 3]] },
    ];

    const result = buildLeaderboard(mainSeries, diamondSeries, obsidianSeries, ['Instructor']);

    assert.deepEqual(
        result.rows.map(({ label, score, rank }) => ({ label, score, rank })),
        [
            { label: 'Aoi #1', score: 10, rank: 1 },
            { label: 'Aoi #2', score: 5, rank: 2 },
        ],
    );
    assert.equal(result.sourceLeaders.mining[0].score, 6);
    assert.equal(result.diamondLeaders[0].label, 'Aoi #1');
    assert.equal(result.diamondLeaders[0].score, 2);
    assert.equal(result.obsidianLeaders[0].label, 'Aoi #2');
});

test('leaderboard keeps ranks beyond the initial top ten for scrolling', () => {
    const mainSeries = Array.from({ length: 12 }, (_, index) => ({
        tags: {
            player: `Player${String(index + 1).padStart(2, '0')}`,
            session: 's1',
            source: 'mining',
        },
        points: [[100, 100 - index]],
    }));

    const result = buildLeaderboard(mainSeries, [], []);

    assert.equal(result.rows.length, 12);
    assert.deepEqual(
        result.rows.slice(-2).map(({ label, score, rank }) => ({ label, score, rank })),
        [
            { label: 'Player11', score: 90, rank: 11 },
            { label: 'Player12', score: 89, rank: 12 },
        ],
    );
});

test('source leader cards use their dedicated category query series', () => {
    const mainSeries = [
        { tags: { player: 'Aoi', session: 's1', source: 'mining' }, points: [[100, 8]] },
        { tags: { player: 'Aoi', session: 's1', source: 'build' }, points: [[100, 2]] },
    ];
    const sourceSeries = {
        mining: [{ tags: { player: 'Aoi', session: 's1' }, points: [[100, 8]] }],
        build: [{ tags: { player: 'Aoi', session: 's1' }, points: [[100, 2]] }],
        craft: [],
        move: [],
    };

    const result = buildLeaderboardWithCategorySeries(
        mainSeries,
        sourceSeries,
        [],
        [],
    );

    assert.equal(result.sourceLeaders.mining[0].label, 'Aoi');
    assert.equal(result.sourceLeaders.mining[0].score, 8);
    assert.equal(result.sourceLeaders.build[0].score, 2);
    assert.equal(result.sourceLeaders.craft.length, 0);
});
