import { forEachCell, type Snapshot } from "./protocol";

export const hex = (rgb: number) => "#" + rgb.toString(16).padStart(6, "0");

export type Board = {
  width: number;
  height: number;
  snapshot?: Snapshot;
  showGrid: boolean;
  cursor?: { x: number; y: number };
  preview?: number[];
  color: number;
};

export function draw(canvas: HTMLCanvasElement, board: Board) {
  const ctx = canvas.getContext("2d")!;
  const { width, height, snapshot, cursor, showGrid } = board;
  const dx = canvas.width / width;
  const dy = canvas.height / height;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (showGrid) {
    ctx.fillStyle = "#22252a";
    for (let x = 1; x < width; x++) ctx.fillRect(Math.floor(x * dx), 0, 1, canvas.height);
    for (let y = 1; y < height; y++) ctx.fillRect(0, Math.floor(y * dy), canvas.width, 1);
  }

  function paint(x: number, y: number, color: number) {
    const gap = showGrid ? 1 : 0;
    const left = Math.floor(x * dx) + gap;
    const top = Math.floor(y * dy) + gap;
    ctx.fillStyle = hex(color);
    ctx.fillRect(left, top, Math.floor((x + 1) * dx) - left, Math.floor((y + 1) * dy) - top);
  }

  if (snapshot) forEachCell(snapshot, (index, color) => paint(index % width, Math.floor(index / width), color));
  if (board.preview) {
    ctx.globalAlpha = 0.8;
    for (const i of board.preview) paint(i % width, Math.floor(i / width), board.color);
    ctx.globalAlpha = 1;
  } else if (cursor) {
    ctx.globalAlpha = 0.6;
    paint(cursor.x, cursor.y, board.color);
    ctx.globalAlpha = 1;
  }
}
