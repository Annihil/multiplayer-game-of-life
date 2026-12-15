import { expect, test } from "bun:test";
import { createWorld, liveCells, placeCell, tick } from "../src/game";
import { forEachCell, readSnapshot, snapshotEncoder } from "../src/protocol";

test("snapshots preserve indices, RGB and counters across buffer swaps", () => {
  const world = createWorld(256, 256);
  const encode = snapshotEncoder(world);
  world.generation = 70000;
  placeCell(world, 0, 0, 0);
  placeCell(world, 1, 2, 0x123456);
  placeCell(world, 255, 255, 0xffffff);
  const bytes = encode(257);
  expect(bytes.length).toBe(8 + 3 * 5);
  const snapshot = readSnapshot(bytes.slice().buffer);
  expect(snapshot).toMatchObject({ generation: 70000, players: 257, population: 3 });
  const cells: [number, number][] = [];
  forEachCell(snapshot, (index, rgb) => cells.push([index, rgb]));
  expect(cells).toEqual(liveCells(world));
  tick(world);
  expect(encode(1).length).toBe(8);
});

test("a full board fits in the scratch buffer and malformed frames fail", () => {
  const world = createWorld();
  world.cells.fill(0x1123456);
  expect(snapshotEncoder(world)(1).length).toBe(8 + 5 * world.cells.length);
  expect(() => snapshotEncoder(createWorld(257, 256))).toThrow();
  expect(() => readSnapshot(new ArrayBuffer(7))).toThrow();
  expect(() => readSnapshot(new ArrayBuffer(12))).toThrow();
});
