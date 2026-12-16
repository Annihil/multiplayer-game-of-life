import type { Replica } from "../../shared/protocol";

export const hex = (rgb: number) => "#" + rgb.toString(16).padStart(6, "0");

export type Board = {
  width: number;
  height: number;
  state: Replica;
  showGrid: boolean;
  cursor?: { x: number; y: number };
  preview?: number[];
  overlay?: number[];
  sketch?: Set<number>;
  color: number;
};

export function draw(canvas: HTMLCanvasElement, board: Board, changes: "all" | number[] = []) {
  const ctx = canvas.getContext("2d")!;
  const { width, height, state, cursor, showGrid } = board;
  if (!width || !height) return;
  const dx = canvas.width / width;
  const dy = canvas.height / height;

  if (changes === "all") ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (changes === "all" && showGrid) {
    ctx.fillStyle = "#22252a";
    for (let x = 1; x < width; x++) ctx.fillRect(Math.floor(x * dx), 0, 1, canvas.height);
    for (let y = 1; y < height; y++) ctx.fillRect(0, Math.floor(y * dy), canvas.width, 1);
  }

  function paint(index: number, preview = false) {
    const x = index % width, y = Math.floor(index / width);
    const gap = showGrid ? 1 : 0;
    const left = Math.floor(x * dx) + gap;
    const top = Math.floor(y * dy) + gap;
    const w = Math.floor((x + 1) * dx) - left;
    const h = Math.floor((y + 1) * dy) - top;
    const marked = board.sketch?.has(index);
    const cell = state.cells[index];
    if (marked || preview || cell) {
      const liveColor = board.sketch ? (cell >> 1) & 0x7f7f7f : cell & 0xffffff;
      ctx.fillStyle = hex(marked || preview ? board.color : liveColor);
      ctx.fillRect(left, top, w, h);
    } else ctx.clearRect(left, top, w, h);
    if (marked || (preview && !board.preview)) {
      ctx.strokeStyle = marked ? "#fff" : hex(board.color);
      ctx.strokeRect(left + .5, top + .5, w - 1, h - 1);
    }
  }

  if (changes === "all") {
    for (let i = 0; i < state.cells.length; i++) {
      if (state.cells[i] || board.sketch?.has(i)) paint(i);
    }
  } else {
    // Restore the cells under the previous cursor or pattern before drawing a preview.
    board.overlay?.forEach(i => paint(i));
    for (const i of changes) paint(i);
  }
  board.overlay = board.preview ?? (cursor && [cursor.y * width + cursor.x]);
  if (board.overlay) {
    ctx.globalAlpha = board.preview ? 0.8 : 0.35;
    for (const i of board.overlay) paint(i, true);
    ctx.globalAlpha = 1;
  }
}
