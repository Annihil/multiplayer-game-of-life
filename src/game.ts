const ALIVE = 1 << 24;

export function createWorld(width = 96, height = 54) {
  return {
    width, height, generation: 0,
    cells: new Uint32Array(width * height),
    next: new Uint32Array(width * height),
  };
}

export type World = ReturnType<typeof createWorld>;

export function placeCell(world: World, x: number, y: number, rgb: number) {
  world.cells[y * world.width + x] = ALIVE | rgb;
}

function evolve({ width, height, cells }: World, x: number, y: number) {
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
  const { cells, next, width, height } = world;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      next[y * width + x] = evolve(world, x, y);
    }
  }
  world.cells = next;
  world.next = cells;
  world.generation++;
}

export function liveCells({ cells }: World) {
  const live: [index: number, rgb: number][] = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) live.push([i, cells[i] & 0xffffff]);
  }
  return live;
}
