import { nextState, type World } from "../shared/game";

// The original traversal provides a baseline for both correctness and timing.
export function fullScan(world: World) {
  const { cells, next, width, height, changed } = world;
  changed.length = 0;
  let population = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const state = nextState(world, x, y);
      next[i] = state;
      if (state) population++;
      if (state !== cells[i]) changed.push(i);
    }
  }
  world.cells = next;
  world.next = cells;
  world.population = population;
  world.generation++;
  return cells.length;
}
