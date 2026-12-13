/**
 * Size of the React key pool for virtualized rows keyed by `index % poolSize`.
 *
 * The pool must be at least as large as the rendered window so consecutive
 * indices never share a key, and no larger, so a scroll jump wraps onto the
 * slots that just left the window and React updates those rows in place
 * instead of unmounting and recreating them. The bound depends only on the
 * viewport height, so it stays constant while scrolling.
 */
export function getRecyclePoolSize(
  viewportPx: number | undefined,
  minRowPx: number,
  overscan: number,
  renderedCount: number,
): number {
  const visible = Math.ceil(Math.max(viewportPx ?? 0, 0) / Math.max(minRowPx, 1));
  return Math.max(visible + 2 + overscan * 2, renderedCount, 1);
}
