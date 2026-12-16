import type { Replica } from "./protocol";

export const hex = (rgb: number) => "#" + rgb.toString(16).padStart(6, "0");

export type Board = {
  width: number;
  height: number;
  state: Replica;
  showGrid: boolean;
  cursor?: { x: number; y: number };
  preview?: number[];
  overlay?: number[];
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

  function paint(index: number, color: number) {
    const x = index % width, y = Math.floor(index / width);
    const gap = showGrid ? 1 : 0;
    const left = Math.floor(x * dx) + gap;
    const top = Math.floor(y * dy) + gap;
    const w = Math.floor((x + 1) * dx) - left;
    const h = Math.floor((y + 1) * dy) - top;
    if (!color) return ctx.clearRect(left, top, w, h);
    ctx.fillStyle = hex(color & 0xffffff);
    ctx.fillRect(left, top, w, h);
  }

  if (changes === "all") {
    for (let i = 0; i < state.cells.length; i++) {
      if (state.cells[i]) paint(i, state.cells[i]);
    }
  } else {
    // Restore the cells under the previous cursor or pattern before drawing a preview.
    if (board.overlay) for (const i of board.overlay) paint(i, state.cells[i]);
    for (const i of changes) paint(i, state.cells[i]);
  }
  board.overlay = board.preview ?? (cursor && [cursor.y * width + cursor.x]);
  if (board.overlay) {
    ctx.globalAlpha = board.preview ? 0.8 : 0.6;
    for (const i of board.overlay) paint(i, board.color);
    ctx.globalAlpha = 1;
  }
}
