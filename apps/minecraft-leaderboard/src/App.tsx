import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { getLeaderboardRangeData } from './leaderboard.backend';
import { presetDateRange, shiftDateValue, todayInJst } from './leaderboard.logic.mjs';
import { advanceScrollPosition, getScrollOverflow } from './score-scroll.logic.mjs';
import datadogLogo from './assets/datadog-logo-horizontal-white.svg';
import './app.css';
import './leaderboard.css';

type TagFilter = { key: string; value: string };
type Settings = { filters: TagFilter[]; excludedPlayerNames: string[] };
type DateRange = { fromDate: string; toDate: string };

const SETTINGS_KEY = 'minecraft-leaderboard:settings:v1';
const DURATION_KEY = 'minecraft-leaderboard:game-duration:v1';
const MINECRAFT_LOGO_URL =
    'https://raw.githubusercontent.com/Mojang/web-theme-bootstrap/92d9913110cf79db5813e6335f97c6dc689854ee/assets/svg/logos/minecraft.svg';
const DEFAULT_SETTINGS: Settings = {
    filters: [],
    excludedPlayerNames: [],
};
const SOURCES = [
    { key: 'mining', label: '採掘', color: '#b76c3e' },
    { key: 'build', label: '設置', color: '#668348' },
    { key: 'craft', label: 'クラフト', color: '#d3a43e' },
    { key: 'move', label: '移動', color: '#587e9b' },
    { key: 'smelt', label: '精錬', color: '#8170a0' },
] as const;

const CATEGORY_CARDS = [
    { key: 'mining', title: '採掘王', icon: '⛏', subtitle: 'MINING' },
    { key: 'build', title: '設置王', icon: '▰', subtitle: 'BUILD' },
    { key: 'craft', title: 'クラフト王', icon: '⚒', subtitle: 'CRAFT' },
    { key: 'move', title: '移動王', icon: '➜', subtitle: 'MOVE' },
] as const;

function readSettings(): Settings {
    try {
        const saved = window.localStorage.getItem(SETTINGS_KEY);
        if (!saved) return DEFAULT_SETTINGS;
        const parsed = JSON.parse(saved) as Partial<Settings>;
        return {
            filters: Array.isArray(parsed.filters)
                ? parsed.filters.filter(
                      (filter): filter is TagFilter =>
                          Boolean(filter) &&
                          typeof filter.key === 'string' &&
                          typeof filter.value === 'string' &&
                          filter.key !== 'game_duration',
                  )
                : DEFAULT_SETTINGS.filters,
            excludedPlayerNames: Array.isArray(parsed.excludedPlayerNames)
                ? parsed.excludedPlayerNames.filter(
                      (player): player is string => typeof player === 'string',
                  )
                : [],
        };
    } catch {
        return DEFAULT_SETTINGS;
    }
}

function saveSettings(settings: Settings) {
    try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        return true;
    } catch {
        return false;
    }
}

function formatDay(value: string) {
    const date = new Date(`${value}T12:00:00+09:00`);
    return new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'short',
    }).format(date);
}

function formatRange(range: DateRange) {
    if (range.fromDate === range.toDate) return formatDay(range.fromDate);
    return `${formatDay(range.fromDate)} - ${formatDay(range.toDate)}`;
}

function formatScore(value: number) {
    return Math.round(value).toLocaleString('ja-JP');
}

function ScoreBreakdown({
    sources,
    score,
    variant,
}: {
    sources?: Record<string, number>;
    score: number;
    variant: 'podium' | 'row';
}) {
    const segments: Array<{ key: string; label: string; color: string; value: number }> =
        SOURCES.map(({ key, label, color }) => {
            const rawValue = sources?.[key] ?? 0;
            return {
                key,
                label,
                color,
                value: Number.isFinite(rawValue) ? Math.max(0, rawValue) : 0,
            };
        }).filter(({ value }) => value > 0);
    const knownTotal = segments.reduce((total, segment) => total + segment.value, 0);
    const otherValue = Math.max(0, score - knownTotal);
    if (otherValue > 0.01) {
        segments.push({ key: 'other', label: 'その他', color: '#81798e', value: otherValue });
    }
    const total = segments.reduce((sum, segment) => sum + segment.value, 0);
    const description = segments.length > 0
        ? segments.map(({ label, value }) => `${label} ${formatScore(value)}`).join('、')
        : '内訳なし';

    return (
        <div
            className={`source-stack source-stack--${variant}`}
            role="img"
            aria-label={`スコア内訳: ${description}`}
        >
            {segments.map((segment) => (
                <span
                    key={segment.key}
                    title={`${segment.label}: ${formatScore(segment.value)}`}
                    style={{
                        width: `${(segment.value / total) * 100}%`,
                        backgroundColor: segment.color,
                    }}
                />
            ))}
        </div>
    );
}

function GearIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M19.4 13a7.7 7.7 0 0 0 0-2l2-1.5-2-3.4-2.4 1a7.3 7.3 0 0 0-1.7-1L15 3.5h-4l-.4 2.6a7.3 7.3 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.5a7.7 7.7 0 0 0 0 2l-2 1.5 2 3.4 2.4-1a7.3 7.3 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.3 7.3 0 0 0 1.7-1l2.4 1 2-3.4-2-1.5ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" />
        </svg>
    );
}

function PlayerRows({
    rows,
}: {
    rows: Array<{
        rank: number;
        label: string;
        player: string;
        session: string;
        score: number;
        sources?: Record<string, number>;
    }>;
}) {
    const scoreListRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const scoreList = scoreListRef.current;
        if (!scoreList) return;
        const scoreContent = scoreList.querySelector<HTMLOListElement>('.score-list');

        const topPauseMs = 6000;
        const bottomPauseMs = 5000;
        const pixelsPerSecond = 26;
        let timeoutId: number | undefined;
        let animationFrameId: number | undefined;
        let lastFrameTime: number | undefined;
        let logicalScrollTop = 0;
        let cycleId = 0;

        const scrollStep = (frameTime: number, activeCycleId: number) => {
            if (activeCycleId !== cycleId) return;
            const maxScroll = getScrollOverflow(scoreList.scrollHeight, scoreList.clientHeight);
            if (maxScroll < 2) {
                animationFrameId = undefined;
                return;
            }

            if (lastFrameTime === undefined) lastFrameTime = frameTime;
            const elapsedMs = Math.min(frameTime - lastFrameTime, 50);
            lastFrameTime = frameTime;
            logicalScrollTop = advanceScrollPosition(
                logicalScrollTop,
                elapsedMs,
                pixelsPerSecond,
                maxScroll,
            );
            scoreList.scrollTop = logicalScrollTop;

            if (logicalScrollTop >= maxScroll - 1) {
                animationFrameId = undefined;
                timeoutId = window.setTimeout(() => {
                    if (activeCycleId !== cycleId) return;
                    logicalScrollTop = 0;
                    scoreList.scrollTop = 0;
                    scheduleScroll(activeCycleId);
                }, bottomPauseMs);
                return;
            }

            animationFrameId = window.requestAnimationFrame((nextFrameTime) =>
                scrollStep(nextFrameTime, activeCycleId),
            );
        };

        const scheduleScroll = (activeCycleId: number) => {
            timeoutId = window.setTimeout(() => {
                if (activeCycleId !== cycleId) return;
                lastFrameTime = undefined;
                animationFrameId = window.requestAnimationFrame((frameTime) =>
                    scrollStep(frameTime, activeCycleId),
                );
            }, topPauseMs);
        };

        const restartCycle = () => {
            cycleId += 1;
            if (timeoutId !== undefined) window.clearTimeout(timeoutId);
            if (animationFrameId !== undefined) window.cancelAnimationFrame(animationFrameId);
            animationFrameId = undefined;
            lastFrameTime = undefined;
            logicalScrollTop = 0;
            scoreList.scrollTop = 0;

            if (getScrollOverflow(scoreList.scrollHeight, scoreList.clientHeight) < 2) return;
            scheduleScroll(cycleId);
        };

        const resizeObserver = new ResizeObserver(restartCycle);
        resizeObserver.observe(scoreList);
        if (scoreContent) resizeObserver.observe(scoreContent);
        window.addEventListener('resize', restartCycle);
        restartCycle();

        return () => {
            cycleId += 1;
            resizeObserver.disconnect();
            window.removeEventListener('resize', restartCycle);
            if (timeoutId !== undefined) window.clearTimeout(timeoutId);
            if (animationFrameId !== undefined) window.cancelAnimationFrame(animationFrameId);
        };
    }, [rows]);

    if (rows.length === 0) {
        return (
            <div className="empty-board">
                <span className="empty-pickaxe">⛏</span>
                <strong>まだ記録がありません</strong>
                <span>日付またはタグ条件を変えてご確認ください。</span>
            </div>
        );
    }

    return (
        <>
            <ol className="podium">
                {[rows[1], rows[0], rows[2]].filter(Boolean).map((row) => (
                    <li className={`podium-card podium-rank-${row.rank}`} key={`${row.player}:${row.session}`}>
                        <span className="podium-medal" aria-label={`順位 ${row.rank}`}>
                            {row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : '🥉'}
                        </span>
                        <strong className="podium-player">{row.label}</strong>
                        <span className="podium-score">{formatScore(row.score)}</span>
                        <ScoreBreakdown sources={row.sources} score={row.score} variant="podium" />
                        <span className="podium-base">{row.rank}</span>
                    </li>
                ))}
            </ol>
            {rows.length > 3 && (
                <div
                    ref={scoreListRef}
                    className="score-list-viewport"
                    aria-label="4位以下のランキング。先頭で6秒静止した後、約26px毎秒で連続スクロールします"
                    role="region"
                    tabIndex={0}
                >
                    <ol className="score-list" start={4}>
                        {rows.slice(3).map((row) => (
                            <li className="score-row" key={`${row.player}:${row.session}`}>
                                <span className="lower-rank">{row.rank}.</span>
                                <span className="lower-player">{row.label}</span>
                                <strong className="lower-score">{formatScore(row.score)}</strong>
                                <ScoreBreakdown sources={row.sources} score={row.score} variant="row" />
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </>
    );
}

function LeaderCard({
    title,
    subtitle,
    icon,
    rows,
    accent,
}: {
    title: string;
    subtitle: string;
    icon: string;
    rows: Array<{ rank: number; label: string; score: number }>;
    accent: string;
}) {
    return (
        <section className="mini-card" style={{ '--accent': accent } as CSSProperties}>
            <div className="mini-card-heading">
                <span className="mini-icon" aria-hidden="true">{icon}</span>
                <div>
                    <small>{subtitle}</small>
                    <h3>{title}</h3>
                </div>
            </div>
            {rows.length === 0 ? (
                <p className="mini-empty">記録なし</p>
            ) : (
                <ol className="mini-list">
                    {rows.slice(0, 3).map((row) => (
                        <li key={`${row.label}:${row.rank}`}>
                            <span className="mini-rank">{String(row.rank).padStart(2, '0')}</span>
                            <span className="mini-player">{row.label}</span>
                            <strong>{formatScore(row.score)}</strong>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}

function SettingsDialog({
    settings,
    range,
    rangePreset,
    gameDuration,
    today,
    onClose,
    onSave,
}: {
    settings: Settings;
    range: DateRange;
    rangePreset: string;
    gameDuration: string;
    today: string;
    onClose: () => void;
    onSave: (settings: Settings, range: DateRange, rangePreset: string, gameDuration: string) => void;
}) {
    const [filters, setFilters] = useState(() => settings.filters.map((filter) => ({ ...filter })));
    const [excludedText, setExcludedText] = useState(settings.excludedPlayerNames.join('\n'));
    const [draftRange, setDraftRange] = useState(range);
    const [draftRangePreset, setDraftRangePreset] = useState(rangePreset);
    const [draftDuration, setDraftDuration] = useState(gameDuration);

    const applyPreset = (preset: string) => {
        setDraftRange(presetDateRange(preset));
        setDraftRangePreset(preset);
    };

    const updateFromDate = (fromDate: string) => {
        if (!fromDate) return;
        setDraftRange((current) => ({
            fromDate,
            toDate: current.toDate < fromDate ? fromDate : current.toDate,
        }));
        setDraftRangePreset('custom');
    };

    const updateToDate = (toDate: string) => {
        if (!toDate) return;
        setDraftRange((current) => ({
            fromDate: current.fromDate > toDate ? toDate : current.fromDate,
            toDate,
        }));
        setDraftRangePreset('custom');
    };

    const updateFilter = (index: number, part: keyof TagFilter, value: string) => {
        setFilters((current) =>
            current.map((filter, filterIndex) =>
                filterIndex === index ? { ...filter, [part]: value } : filter,
            ),
        );
    };

    const save = () => {
        onSave({
            filters: filters
                .map(({ key, value }) => ({ key: key.trim(), value: value.trim() }))
                .filter(({ key, value }) => key !== '' && value !== ''),
            excludedPlayerNames: excludedText
                .split(/[\n,]/)
                .map((player) => player.trim())
                .filter(Boolean),
        }, draftRange, draftRangePreset, draftDuration);
    };

    return (
        <div className="dialog-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
            <section className="settings-dialog controls-popover" role="dialog" aria-modal="false" aria-labelledby="settings-title">
                <div className="dialog-heading">
                    <div>
                        <small>ARCADE CONTROL PANEL</small>
                        <h2 id="settings-title">表示条件</h2>
                    </div>
                    <button className="icon-button close-button" type="button" onClick={onClose} aria-label="閉じる">
                        ×
                    </button>
                </div>

                <label className="field-label">試合時間</label>
                <div className="segmented-control control-duration" role="group" aria-label="試合時間">
                    {['3', '5'].map((duration) => (
                        <button
                            type="button"
                            key={duration}
                            className={draftDuration === duration ? 'selected' : ''}
                            aria-pressed={draftDuration === duration}
                            onClick={() => setDraftDuration(duration)}
                        >
                            {duration}分戦
                        </button>
                    ))}
                </div>

                <label className="field-label">集計期間</label>
                <div className="period-presets control-presets" aria-label="期間プリセット">
                    {[
                        ['today', '今日'],
                        ['yesterday', '昨日'],
                        ['past7d', '7日'],
                        ['past30d', '30日'],
                        ['past365d', '365日'],
                    ].map(([preset, label]) => (
                        <button
                            type="button"
                            key={preset}
                            className={draftRangePreset === preset ? 'selected' : ''}
                            aria-pressed={draftRangePreset === preset}
                            onClick={() => applyPreset(preset)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <div className="control-date-range">
                    <label>
                        <span>開始日</span>
                        <input
                            aria-label="開始日"
                            type="date"
                            value={draftRange.fromDate}
                            min={shiftDateValue(draftRange.toDate, -364)}
                            max={draftRange.toDate}
                            onChange={(event) => updateFromDate(event.target.value)}
                        />
                    </label>
                    <span className="range-separator">TO</span>
                    <label>
                        <span>終了日</span>
                        <input
                            aria-label="終了日"
                            type="date"
                            value={draftRange.toDate}
                            min={draftRange.fromDate}
                            max={today}
                            onChange={(event) => updateToDate(event.target.value)}
                        />
                    </label>
                </div>
                <p className="selected-period">{formatRange(draftRange)}</p>

                <div className="settings-divider" />
                <label className="field-label">メトリクスタグ</label>
                <p className="field-help">メトリクス名は固定です。必要なタグ条件を追加します。</p>
                <div className="filter-list">
                    {filters.map((filter, index) => (
                        <div className="filter-row" key={`filter-${index}`}>
                            <input
                                aria-label={`タグキー ${index + 1}`}
                                value={filter.key}
                                placeholder="event_id"
                                onChange={(event) => updateFilter(index, 'key', event.target.value)}
                            />
                            <span>:</span>
                            <input
                                aria-label={`タグ値 ${index + 1}`}
                                value={filter.value}
                                placeholder="3"
                                onChange={(event) => updateFilter(index, 'value', event.target.value)}
                            />
                            <button
                                type="button"
                                className="remove-filter"
                                aria-label={`タグ条件 ${index + 1} を削除`}
                                onClick={() => setFilters((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                            >
                                −
                            </button>
                        </div>
                    ))}
                </div>
                <button
                    type="button"
                    className="text-button add-filter"
                    onClick={() => setFilters((current) => [...current, { key: '', value: '' }])}
                >
                    + タグ条件を追加
                </button>

                <label className="field-label excluded-label" htmlFor="excluded-players">
                    ランキングから除外するプレイヤー
                </label>
                <p className="field-help">講師などの名前を1行ずつ入力します。メトリクス自体は保持されます。</p>
                <textarea
                    id="excluded-players"
                    value={excludedText}
                    rows={3}
                    placeholder="InstructorName"
                    onChange={(event) => setExcludedText(event.target.value)}
                />

                <div className="dialog-actions">
                    <button type="button" className="secondary-button" onClick={onClose}>キャンセル</button>
                    <button type="button" className="primary-button" onClick={save}>保存して適用</button>
                </div>
            </section>
        </div>
    );
}

function App() {
    const [range, setRange] = useState<DateRange>(() => presetDateRange('today'));
    const [rangePreset, setRangePreset] = useState('today');
    const [gameDuration, setGameDuration] = useState(() => {
        try {
            const saved = window.localStorage.getItem(DURATION_KEY);
            return saved === '5' ? '5' : '3';
        } catch {
            return '3';
        }
    });
    const [settings, setSettings] = useState(readSettings);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [minecraftLogoFailed, setMinecraftLogoFailed] = useState(false);
    const [notice, setNotice] = useState('');
    const today = todayInJst();
    const dateLabel = useMemo(() => formatRange(range), [range]);

    const leaderboard = useQuery({
        queryKey: ['minecraft-leaderboard', range, gameDuration, settings],
        queryFn: () =>
            getLeaderboardRangeData(
                range.fromDate,
                range.toDate,
                gameDuration,
                settings.filters,
                settings.excludedPlayerNames,
            ),
        refetchInterval: range.toDate === today ? 30_000 : false,
        retry: false,
    });

    const data = leaderboard.data;
    const categories = data?.sourceLeaders ?? {};
    const hasOtherSource = data?.rows.some((row) => {
        const knownTotal = SOURCES.reduce(
            (total, source) => total + Math.max(0, row.sources?.[source.key] ?? 0),
            0,
        );
        return row.score - knownTotal > 0.01;
    }) ?? false;

    const applySettings = (
        next: Settings,
        nextRange: DateRange,
        nextRangePreset: string,
        nextDuration: string,
    ) => {
        const cleaned = {
            ...next,
            filters: next.filters.filter((filter) => filter.key !== 'game_duration'),
        };
        setSettings(cleaned);
        setRange(nextRange);
        setRangePreset(nextRangePreset);
        setGameDuration(nextDuration);
        setSettingsOpen(false);
        const settingsSaved = saveSettings(cleaned);
        let durationSaved = true;
        try {
            window.localStorage.setItem(DURATION_KEY, nextDuration);
        } catch {
            durationSaved = false;
        }
        setNotice(settingsSaved && durationSaved
            ? '表示条件を適用しました。'
            : '表示条件を適用しました (一部はこのページを開いている間だけ有効です)。');
        window.setTimeout(() => setNotice(''), 3500);
    };

    return (
        <main className="arcade">
            <div className="arcade-border">
                <header className="topbar">
                    <div className="brand-group">
                        <span className="brand-unofficial">UNOFFICIAL</span>
                        <div className="brand-lockup" aria-label="Unofficial Datadog x Minecraft">
                            <img className="datadog-logo" src={datadogLogo} alt="Datadog" />
                            <span className="brand-x">×</span>
                            {minecraftLogoFailed ? (
                                <span className="brand-minecraft">Minecraft</span>
                            ) : (
                                <img
                                    className="minecraft-logo"
                                    src={MINECRAFT_LOGO_URL}
                                    alt="Minecraft"
                                    onError={() => setMinecraftLogoFailed(true)}
                                />
                            )}
                        </div>
                    </div>
                    <section className="poster-heading" aria-label="High score">
                        <div className="poster-kicker">
                            <span className="kicker-line" />
                            <span>FAMILY DAY · BLOCK CHALLENGE</span>
                            <span className="kicker-line" />
                        </div>
                        <h1>HIGH SCORE</h1>
                    </section>
                    <div className="topbar-controls">
                        <button
                            type="button"
                            className={`icon-button settings-button ${settingsOpen ? 'active' : ''}`}
                            aria-label="表示条件を設定"
                            aria-expanded={settingsOpen}
                            aria-haspopup="dialog"
                            title="表示条件"
                            onClick={() => setSettingsOpen(true)}
                        >
                            <GearIcon />
                        </button>
                    </div>
                </header>

                <section className="scoreboard panel">
                    <div className="panel-heading">
                        <div>
                            <span className="panel-eyebrow">BEST ROUND · {gameDuration} MIN · {dateLabel}</span>
                            <h2>OVERALL HIGH SCORES</h2>
                        </div>
                        <div className="live-indicator">
                            <span className={range.toDate === today ? 'live-dot' : 'archive-dot'} />
                            {range.toDate === today ? 'LIVE' : 'ARCHIVE'}
                        </div>
                    </div>

                    {leaderboard.isLoading ? (
                        <div className="loading-board">
                            <span className="loading-block" />
                            <span>メトリクスを読み込み中...</span>
                        </div>
                    ) : data?.error ? (
                        <div className="error-board">
                            <strong>ランキングを読み込めませんでした</strong>
                            <span>{data.error}</span>
                            <button type="button" className="text-button" onClick={() => void leaderboard.refetch()}>
                                再読み込み
                            </button>
                        </div>
                    ) : (
                        <PlayerRows rows={data?.rows ?? []} />
                    )}

                    {data?.rows.length ? (
                        <div className="score-legend">
                            {SOURCES.map(({ key, label, color }) => (
                                <span key={key}>
                                    <i style={{ backgroundColor: color }} />
                                    {label}
                                </span>
                            ))}
                            {hasOtherSource && (
                                <span>
                                    <i style={{ backgroundColor: '#81798e' }} />
                                    その他
                                </span>
                            )}
                            {leaderboard.isFetching && !leaderboard.isLoading && <small>更新中</small>}
                        </div>
                    ) : null}
                </section>

                <section className="category-section">
                    <div className="section-title">
                        <span>THE SPECIALISTS</span>
                        <h2>カテゴリ別ハイスコア</h2>
                    </div>
                    <div className="category-grid">
                        {CATEGORY_CARDS.map((category, index) => (
                            <LeaderCard
                                key={category.key}
                                title={category.title}
                                subtitle={category.subtitle}
                                icon={category.icon}
                                rows={categories[category.key] ?? []}
                                accent={['#b76c3e', '#668348', '#c39835', '#587e9b'][index]}
                            />
                        ))}
                        <LeaderCard
                            title="ダイヤモンドハンター"
                            subtitle="DIAMOND ORE"
                            icon="◆"
                            rows={data?.diamondLeaders ?? []}
                            accent="#47a6ad"
                        />
                        <LeaderCard
                            title="黒曜石ハンター"
                            subtitle="OBSIDIAN"
                            icon="⬟"
                            rows={data?.obsidianLeaders ?? []}
                            accent="#8170a0"
                        />
                    </div>
                </section>

            </div>

            {notice && <div className="notice" role="status">{notice}</div>}
            {settingsOpen && (
                <SettingsDialog
                    settings={settings}
                    range={range}
                    rangePreset={rangePreset}
                    gameDuration={gameDuration}
                    today={today}
                    onClose={() => setSettingsOpen(false)}
                    onSave={applySettings}
                />
            )}
        </main>
    );
}

export default App;
