import { createWorld, liveCells, placeCell, tick } from "../src/game";

const world = createWorld();
for (let x = 0; x + 1 < world.width; x += 4) {
  for (let y = 0; y + 1 < world.height; y += 4) {
    for (const dx of [0, 1]) {
      for (const dy of [0, 1]) placeCell(world, x + dx, y + dy, 0xb6fc79);
    }
  }
}

const cells = liveCells(world);
const snapshot = JSON.stringify({ type: "snapshot", generation: 0, players: 2, cells });
for (let i = 0; i < 100; i++) tick(world);
const start = performance.now();
for (let i = 0; i < 1000; i++) tick(world);
const elapsed = performance.now() - start;
console.log(`${world.width}×${world.height}, ${cells.length} live cells, ${snapshot.length} bytes per snapshot`);
console.log(`${(elapsed / 1000).toFixed(3)} ms per tick (mean of 1,000 ticks)`);
