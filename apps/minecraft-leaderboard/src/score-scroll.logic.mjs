export function getScrollOverflow(contentHeight, viewportHeight) {
    if (!Number.isFinite(contentHeight) || !Number.isFinite(viewportHeight)) return 0;
    return Math.max(0, contentHeight - viewportHeight);
}
