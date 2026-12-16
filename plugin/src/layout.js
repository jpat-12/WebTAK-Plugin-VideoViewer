// Grid layout maths for the video windows (pure, no DOM, so it is unit-tested in node).
//
// Grid mode tiles the open windows edge to edge: 1 feed fills the area, 2 sit side by
// side, 3-4 form a 2x2 wall, and more keep adding rows/columns (3x3 for 5-9, ...).

export const GRID_GAP = 6;
export const GRID_MARGIN = 8;

/** Columns x rows for n tiles: 1 -> 1x1, 2 -> 2x1, 3-4 -> 2x2, 5-6 -> 3x2, 7-9 -> 3x3. */
export function gridShape(n) {
  if (n <= 1) return { cols: 1, rows: 1 };
  const cols = Math.ceil(Math.sqrt(n));
  return { cols, rows: Math.ceil(n / cols) };
}

/**
 * Rectangles (viewport px) for n tiles inside area {left, top, width, height}.
 * Tiles fill row by row; every tile in the grid has the same size.
 */
export function gridRects(n, area, gap = GRID_GAP) {
  if (n <= 0) return [];
  const { cols, rows } = gridShape(n);
  const w = Math.floor((area.width - gap * (cols - 1)) / cols);
  const h = Math.floor((area.height - gap * (rows - 1)) / rows);
  const rects = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    rects.push({ left: area.left + c * (w + gap), top: area.top + r * (h + gap), width: w, height: h });
  }
  return rects;
}

/** The area the grid fills: the viewport inset by a margin. */
export function viewportArea(vw, vh, margin = GRID_MARGIN) {
  return { left: margin, top: margin, width: Math.max(0, vw - 2 * margin), height: Math.max(0, vh - 2 * margin) };
}
