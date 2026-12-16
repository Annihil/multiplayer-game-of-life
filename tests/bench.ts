import { createWorld, liveCells, placeCell, tick } from "../src/game";
import { frameEncoder } from "../src/protocol";

const world = createWorld();
for (let x = 0; x + 1 < world.width; x += 4) {
  for (let y = 0; y + 1 < world.height; y += 4) {
    for (const dx of [0, 1]) {
      for (const dy of [0, 1]) placeCell(world, x + dx, y + dy, 0xb6fc79);
    }
  }
}

function measure(name: string, run: () => number) {
  for (let i = 0; i < 1000; i++) run();
  const times = new Float64Array(5000);
  let bytes = 0;
  for (let i = 0; i < times.length; i++) {
    const start = Bun.nanoseconds();
    bytes += run();
    times[i] = (Bun.nanoseconds() - start) / 1000;
  }
  times.sort();
  const percentile = (p: number) => times[Math.ceil(p * times.length) - 1];
  const size = bytes ? `, ${bytes / times.length} bytes` : "";
  console.log(`${name}: p50 ${percentile(0.5)} µs, p99 ${percentile(0.99)} µs${size}`);
}

const encode = frameEncoder(world);
console.log(`${world.width}×${world.height}, ${liveCells(world).length} live cells`);
measure("JSON", () => JSON.stringify({
  type: "snapshot", generation: world.generation, players: 2, cells: liveCells(world),
}).length);
measure("Full snapshot", () => encode(2, true).byteLength);
world.changed.length = 0;
measure("Stable generation header", () => encode(2).byteLength);
placeCell(world, 0, 0, 0xff0000);
measure("One changed cell", () => encode(2).byteLength);
for (let y = 0; y < 2; y++) {
  for (let x = 0; x < world.width; x++) {
    if (x % 4 < 2) placeCell(world, x, y, 0xff0000);
  }
}
measure("96 changed cells", () => encode(2).byteLength);
measure("Tick", () => {
  tick(world);
  return 0;
});
