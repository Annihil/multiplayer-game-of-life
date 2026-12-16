export const ALIVE = 1 << 24;

export function createWorld(width: number, height: number) {
  return {
    width, height, generation: 0, population: 0,
    changed: [] as number[],
    frontier: new Uint32Array(width * height),
    activeCount: 0,
    queued: new Uint8Array(width * height),
    cells: new Uint32Array(width * height),
    next: new Uint32Array(width * height),
  };
}

export type World = ReturnType<typeof createWorld>;

export function clearGrid(world: World) {
  world.cells.fill(0);
  world.next.fill(0);
  world.queued.fill(0);
  world.activeCount = 0;
  world.population = 0;
  world.changed.length = 0;
}

// Overlapping neighborhoods must schedule each cell at most once per generation.
function activate(world: World, x: number, y: number) {
  const { width, height, frontier, queued } = world;
  if (world.activeCount === frontier.length) return;
  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
    for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
      const i = row * width + col;
      if (queued[i]) continue;
      queued[i] = 1;
      frontier[world.activeCount++] = i;
    }
  }
}

export function placeCell(world: World, x: number, y: number, rgb: number) {
  const index = y * world.width + x;
  const state = ALIVE | rgb;
  if (world.cells[index] === state) return;
  if (!world.cells[index]) world.population++;
  world.cells[index] = state;
  world.changed.push(index);
  activate(world, x, y);
}

export function nextState({ width, height, cells }: World, x: number, y: number) {
  let count = 0, red = 0, green = 0, blue = 0;

  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
    for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
      if (col === x && row === y) continue;
      const neighbor = cells[row * width + col];
      if (!neighbor) continue;
      if (++count > 3) return 0;
      red += (neighbor >> 16) & 255;
      green += (neighbor >> 8) & 255;
      blue += neighbor & 255;
    }
  }

  const current = cells[y * width + x];
  if (count === 2) return current;
  if (count !== 3) return 0;
  if (current) return current;
  return ALIVE | (Math.round(red / 3) << 16) | (Math.round(green / 3) << 8) | Math.round(blue / 3);
}

export function tick(world: World) {
  const { cells, next, width, height, changed, frontier, queued, activeCount } = world;
  changed.length = 0;
  world.generation++;
  if (!activeCount) return 0;

  // The buffers already agree outside the frontier. Refresh every queued slot before swapping.
  if (activeCount === cells.length) {
    queued.fill(0);
    let population = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        const state = nextState(world, x, y);
        next[index] = state;
        if (state) population++;
        if (state !== cells[index]) changed.push(index);
      }
    }
    world.population = population;
  } else {
    for (let j = 0; j < activeCount; j++) {
      const i = frontier[j];
      queued[i] = 0;
      const state = nextState(world, i % width, Math.floor(i / width));
      next[i] = state;
      if (state === cells[i]) continue;
      changed.push(i);
      world.population += state ? 1 : -1;
    }
  }
  world.cells = next;
  world.next = cells;

  // A sequential pass wins when changes are both widespread and frequent.
  if (activeCount >= cells.length * (2 / 3) && changed.length >= cells.length / 8) {
    world.activeCount = cells.length;
  } else {
    world.activeCount = 0;
    for (const i of changed) activate(world, i % width, Math.floor(i / width));
  }
  return activeCount;
}

export function liveCells({ cells }: Pick<World, "cells">) {
  const live: [index: number, rgb: number][] = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) live.push([i, cells[i] & 0xffffff]);
  }
  return live;
}
