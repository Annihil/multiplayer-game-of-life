import { placeCell, type World } from "./game";

export const patterns = {
  Block: ["##", "##"],
  Blinker: ["###"],
  Glider: [".#.", "..#", "###"],
  Spaceship: [".#..#", "#....", "#...#", "####."],
};

export type Pattern = keyof typeof patterns;

export function placePattern(world: World, name: Pattern, rgb: number, random = Math.random) {
  const rows = patterns[name];
  const left = Math.floor(random() * (world.width - rows[0].length + 1));
  const top = Math.floor(random() * (world.height - rows.length + 1));

  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === "#") placeCell(world, left + x, top + y, rgb);
    }
  });
}
