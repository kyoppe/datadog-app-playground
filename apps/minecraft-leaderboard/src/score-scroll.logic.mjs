export function getScrollOverflow(contentHeight, viewportHeight) {
    if (!Number.isFinite(contentHeight) || !Number.isFinite(viewportHeight)) return 0;
    return Math.max(0, contentHeight - viewportHeight);
}

export function advanceScrollPosition(position, elapsedMs, pixelsPerSecond, maxScroll) {
    const distance = Math.max(0, elapsedMs) * Math.max(0, pixelsPerSecond) / 1000;
    return Math.min(Math.max(0, maxScroll), Math.max(0, position) + distance);
}
