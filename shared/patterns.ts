import { placeCell, type World } from "./game";

export const patterns = {
  Block: ["##", "##"],
  Blinker: ["###"],
  Glider: [".#.", "..#", "###"],
  Spaceship: [".#..#", "#....", "#...#", "####."],
};

export type Pattern = keyof typeof patterns;

export function patternCells(
  { width, height }: Pick<World, "width" | "height">,
  name: Pattern,
  center?: { x: number; y: number },
  random = Math.random,
) {
  const rows = patterns[name];
  function origin(size: number, span: number, at?: number) {
    if (at === undefined) return Math.floor(random() * (size - span + 1));
    return Math.max(0, Math.min(size - span, at - Math.floor(span / 2)));
  }

  const left = origin(width, rows[0].length, center?.x);
  const top = origin(height, rows.length, center?.y);
  const indices: number[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === "#") indices.push((top + y) * width + left + x);
    }
  });
  return indices;
}

export function placePattern(world: World, name: Pattern, rgb: number, random = Math.random) {
  const indices = patternCells(world, name, undefined, random);
  for (const i of indices) {
    placeCell(world, i % world.width, Math.floor(i / world.width), rgb);
  }
  return indices;
}
