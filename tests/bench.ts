import { createWorld, liveCells, placeCell, tick, type World } from "../shared/game";
import { frameEncoder } from "../shared/protocol";
import { fullScan } from "./full-scan";

const world = createWorld(96, 54);
for (let x = 0; x + 1 < world.width; x += 4) {
  for (let y = 0; y + 1 < world.height; y += 4) {
    for (const dx of [0, 1]) {
      for (const dy of [0, 1]) placeCell(world, x + dx, y + dy, 0xb6fc79);
    }
  }
}

function measure(name: string, run: () => number, unit = "bytes") {
  for (let i = 0; i < 1000; i++) run();
  const times = new Float64Array(5000);
  let total = 0;
  for (let i = 0; i < times.length; i++) {
    const start = Bun.nanoseconds();
    total += run();
    times[i] = (Bun.nanoseconds() - start) / 1000;
  }
  times.sort();
  const percentile = (p: number) => times[Math.ceil(p * times.length) - 1];
  console.log(`${name}: p50 ${percentile(0.5)} µs, p99 ${percentile(0.99)} µs, ${total / times.length} ${unit}`);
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

function compare(name: string, board: World) {
  const baseline = createWorld(board.width, board.height);
  baseline.cells.set(board.cells);
  measure(`${name} / full scan`, () => fullScan(baseline), "cells evaluated");
  measure(`${name} / frontier`, () => tick(board), "cells evaluated");
}

compare("Stable blocks", world);
// Spacing keeps the oscillators independent so the workload stays constant.
for (const spacing of [100, 10, 4]) {
  const board = createWorld(96, 54);
  for (let y = 2; y < board.height - 1; y += spacing) {
    for (let x = 2; x < board.width - 1; x += spacing) {
      for (let dx = -1; dx <= 1; dx++) placeCell(board, x + dx, y, 0xb6fc79);
    }
  }
  const count = board.population / 3;
  compare(`${count} ${count === 1 ? "blinker" : "blinkers"}`, board);
}
