import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { niceAxisMax } from './progression.logic.mjs';

export type ProgressionLine = {
    key: string;
    label: string;
    rank: number;
    score: number;
    points: Array<[number, number]>;
};

const HIGHLIGHT_COUNT = 10;
const LINE_COLORS = [
    '#ffd35a',
    '#dfe7f2',
    '#e3915f',
    '#5bc9ff',
    '#7ee081',
    '#ff5fd2',
    '#b48cff',
    '#4fe3c1',
    '#ffa94d',
    '#f06c8b',
];
const BACKGROUND_COLOR = '#6f6880';
const SELECTED_BACKGROUND_COLOR = '#f2eef8';

function useElementSize<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const update = () => {
            const rect = element.getBoundingClientRect();
            setSize((current) =>
                Math.abs(current.width - rect.width) < 0.5 && Math.abs(current.height - rect.height) < 0.5
                    ? current
                    : { width: rect.width, height: rect.height },
            );
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return [ref, size] as const;
}

function formatScore(value: number) {
    return Math.round(value).toLocaleString('ja-JP');
}

function formatAxisScore(value: number) {
    if (value >= 1000) {
        const thousands = value / 1000;
        return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}K`;
    }
    return String(Math.round(value));
}

function formatElapsed(seconds: number) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function colorForRank(rank: number) {
    return LINE_COLORS[rank - 1] ?? BACKGROUND_COLOR;
}

type ChartProps = {
    lines: ProgressionLine[];
    durationSeconds: number;
    selectedKey: string | null;
    hoverKey: string | null;
};

export function ProgressionChart(props: ChartProps) {
    if (props.lines.length === 0) {
        return (
            <div className="empty-board">
                <span className="empty-pickaxe">⛏</span>
                <strong>まだ記録がありません</strong>
                <span>日付またはタグ条件を変えてご確認ください。</span>
            </div>
        );
    }
    return <ChartBody {...props} />;
}

function ChartBody({ lines, durationSeconds, selectedKey, hoverKey }: ChartProps) {
    const [chartRef, size] = useElementSize<HTMLDivElement>();

    const selected = lines.find((line) => line.key === selectedKey) ?? null;
    const visible = selected ? [selected] : lines;
    const highlighted = selected
        ? [selected]
        : visible.filter((line) => line.rank <= HIGHLIGHT_COUNT);
    const background = selected ? [] : visible.filter((line) => line.rank > HIGHLIGHT_COUNT);
    const maxScore = Math.max(
        ...visible.flatMap((line) => line.points.map(([, value]) => value)),
        ...visible.map((line) => line.score),
    );
    const yMax = niceAxisMax(maxScore);
    const yTicks = [0, 1, 2, 3, 4].map((index) => (yMax / 4) * index);
    const xStep = durationSeconds <= 180 ? 30 : 60;
    const xTicks = Array.from(
        { length: Math.floor(durationSeconds / xStep) + 1 },
        (_, index) => index * xStep,
    );

    const fontSize = Math.max(11, Math.min(24, size.width / 56));
    const pad = {
        top: fontSize * 1.3,
        right: fontSize * 2.6,
        bottom: fontSize * 2.8,
        left: fontSize * 4.4,
    };
    const plotWidth = Math.max(0, size.width - pad.left - pad.right);
    const plotHeight = Math.max(0, size.height - pad.top - pad.bottom);
    const x = (seconds: number) => pad.left + (seconds / durationSeconds) * plotWidth;
    const y = (score: number) => pad.top + plotHeight - (score / yMax) * plotHeight;
    const pathFor = (line: ProgressionLine) =>
        line.points
            .map(([seconds, score], index) =>
                `${index === 0 ? 'M' : 'L'}${x(seconds).toFixed(1)},${y(score).toFixed(1)}`,
            )
            .join(' ');
    const strokeBase = Math.max(2, Math.min(5, size.width / 320));
    const focusKey = selected ? null : hoverKey;

    return (
        <div className="progression-board">
            <div className="progression-chart" ref={chartRef}>
                {size.width > 0 && size.height > 0 && (
                    <svg
                        width={size.width}
                        height={size.height}
                        role="img"
                        aria-label={`スコア推移。横軸は試合開始からの経過時間 0分から${durationSeconds / 60}分、縦軸は累積スコア`}
                        style={{ '--axis-font-size': `${fontSize}px` } as CSSProperties}
                    >
                        <g className="progression-grid">
                            {yTicks.map((tick) => (
                                <g key={`y-${tick}`}>
                                    <line x1={pad.left} x2={pad.left + plotWidth} y1={y(tick)} y2={y(tick)} />
                                    <text
                                        className="progression-axis-label"
                                        x={pad.left - fontSize * 0.6}
                                        y={y(tick)}
                                        textAnchor="end"
                                        dominantBaseline="middle"
                                    >
                                        {formatAxisScore(tick)}
                                    </text>
                                </g>
                            ))}
                            {xTicks.map((tick) => (
                                <g key={`x-${tick}`}>
                                    <line x1={x(tick)} x2={x(tick)} y1={pad.top} y2={pad.top + plotHeight} />
                                    <text
                                        className="progression-axis-label"
                                        x={x(tick)}
                                        y={pad.top + plotHeight + fontSize * 1.5}
                                        textAnchor="middle"
                                    >
                                        {formatElapsed(tick)}
                                    </text>
                                </g>
                            ))}
                        </g>
                        <line
                            className="progression-axis"
                            x1={pad.left}
                            x2={pad.left + plotWidth}
                            y1={pad.top + plotHeight}
                            y2={pad.top + plotHeight}
                        />
                        <line
                            className="progression-axis"
                            x1={pad.left}
                            x2={pad.left}
                            y1={pad.top}
                            y2={pad.top + plotHeight}
                        />
                        <g className="progression-background-lines">
                            {background.map((line) => (
                                <path
                                    key={line.key}
                                    className={focusKey === line.key ? 'focused' : ''}
                                    d={pathFor(line)}
                                    pathLength={1}
                                >
                                    <title>{`${line.rank}. ${line.label} ${formatScore(line.score)}`}</title>
                                </path>
                            ))}
                        </g>
                        <g className={`progression-lines ${focusKey ? 'has-focus' : ''}`}>
                            {[...highlighted].reverse().map((line) => {
                                const last = line.points[line.points.length - 1];
                                const color =
                                    line.rank <= HIGHLIGHT_COUNT
                                        ? colorForRank(line.rank)
                                        : SELECTED_BACKGROUND_COLOR;
                                const markerSize = strokeBase * (selected ? 3.4 : 2.6);
                                return (
                                    <g
                                        key={line.key}
                                        className={focusKey === line.key ? 'focused' : ''}
                                        style={{ '--line-color': color } as CSSProperties}
                                    >
                                        <path
                                            d={pathFor(line)}
                                            pathLength={1}
                                            strokeWidth={
                                                selected ? strokeBase * 1.8 : line.rank === 1 ? strokeBase * 1.5 : strokeBase
                                            }
                                        >
                                            <title>{`${line.rank}. ${line.label} ${formatScore(line.score)}`}</title>
                                        </path>
                                        {last && (
                                            <rect
                                                className="progression-marker"
                                                x={x(last[0]) - markerSize / 2}
                                                y={y(last[1]) - markerSize / 2}
                                                width={markerSize}
                                                height={markerSize}
                                            />
                                        )}
                                    </g>
                                );
                            })}
                        </g>
                    </svg>
                )}
                {selected && (
                    <div
                        className="progression-selected-label"
                        style={{ '--line-color': selected.rank <= HIGHLIGHT_COUNT ? colorForRank(selected.rank) : SELECTED_BACKGROUND_COLOR } as CSSProperties}
                    >
                        <span>{String(selected.rank).padStart(2, '0')}</span>
                        <strong>{selected.label}</strong>
                        <b>{formatScore(selected.score)}</b>
                    </div>
                )}
            </div>
        </div>
    );
}

export function ProgressionPlayerList({
    lines,
    omittedRounds,
    selectedKey,
    loading,
    onSelect,
    onHover,
}: {
    lines: ProgressionLine[];
    omittedRounds: number;
    selectedKey: string | null;
    loading: boolean;
    onSelect: (key: string | null) => void;
    onHover: (key: string | null) => void;
}) {
    const selected = lines.some((line) => line.key === selectedKey) ? selectedKey : null;

    return (
        <section className="player-section">
            <div className="section-title player-section-title">
                <span>PLAYERS</span>
                <h2>プレイヤー一覧</h2>
                {selected ? (
                    <button type="button" className="player-show-all" onClick={() => onSelect(null)}>
                        全員を表示
                    </button>
                ) : (
                    <small className="player-hint">クリックで1人だけ表示</small>
                )}
            </div>
            {loading ? (
                <p className="player-empty">読み込み中...</p>
            ) : lines.length === 0 ? (
                <p className="player-empty">記録なし</p>
            ) : (
                <ol className="player-list" aria-label="スコア推移のプレイヤー一覧">
                    {lines.map((line) => {
                        const color = colorForRank(line.rank);
                        const isSelected = selected === line.key;
                        return (
                            <li key={line.key}>
                                <button
                                    type="button"
                                    className={`player-row ${isSelected ? 'selected' : ''} ${selected && !isSelected ? 'dimmed' : ''}`}
                                    style={{ '--line-color': color } as CSSProperties}
                                    aria-pressed={isSelected}
                                    onClick={() => onSelect(isSelected ? null : line.key)}
                                    onMouseEnter={() => onHover(line.key)}
                                    onMouseLeave={() => onHover(null)}
                                    onFocus={() => onHover(line.key)}
                                    onBlur={() => onHover(null)}
                                >
                                    <span className="progression-swatch" aria-hidden="true" />
                                    <span className="progression-rank">{String(line.rank).padStart(2, '0')}</span>
                                    <span className="progression-player">{line.label}</span>
                                    <strong className="progression-score">{formatScore(line.score)}</strong>
                                </button>
                            </li>
                        );
                    })}
                    {omittedRounds > 0 && (
                        <li className="progression-note">ほか{omittedRounds}ラウンドは省略</li>
                    )}
                </ol>
            )}
        </section>
    );
}
