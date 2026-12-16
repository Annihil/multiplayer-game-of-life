import { expect, test } from "bun:test";
import { createWorld, placeCell, tick } from "../shared/game";
import { applyFrame, createReplica, frameEncoder } from "../shared/protocol";
import { placePattern } from "../shared/patterns";

test("snapshots preserve black, the highest index and 32-bit counters", () => {
  const world = createWorld(256, 256);
  const state = createReplica(world.cells.length);
  const encode = frameEncoder(world);
  world.generation = 70000;
  placeCell(world, 0, 0, 0);
  placeCell(world, 1, 2, 0x123456);
  placeCell(world, 255, 255, 0xffffff);
  const bytes = encode(0xffffffff, true);
  expect(bytes.length).toBe(9 + 3 * 5);
  expect(applyFrame(state, bytes.slice().buffer)).toBe("all");
  expect(state).toMatchObject({ generation: 70000, population: 3, sequence: 0xffffffff });
  expect(state.cells).toEqual(world.cells);
  tick(world);
  expect(encode(0).length).toBe(9);
  expect(applyFrame(state, encode(0).slice().buffer)).toBe("all");
  expect(state.cells).toEqual(world.cells);
  expect(state.population).toBe(0);
});

test("deltas reproduce every tick, including births, deaths, recolors and sequence wrap", () => {
  const world = createWorld(12, 12);
  const state = createReplica(world.cells.length);
  const encode = frameEncoder(world);
  placePattern(world, "Block", 7, () => 0);
  placePattern(world, "Blinker", 8, () => 0.5);
  applyFrame(state, encode(0xfffffffe, true).slice().buffer);
  world.changed.length = 0;
  placeCell(world, 0, 0, 0);
  placeCell(world, 0, 0, 0);
  expect(encode(0xffffffff).length).toBe(15);
  expect(applyFrame(state, encode(0xffffffff).slice().buffer)).toEqual([0]);
  expect(state.population).toBe(7);
  for (let i = 0; i < 20; i++) {
    tick(world);
    const frame = encode(i).slice();
    expect(frame.byteLength).toBe(9 + 4 * 6);
    expect(applyFrame(state, frame.buffer)).toEqual(world.changed);
    expect(state.cells).toEqual(world.cells);
    expect(state.generation).toBe(world.generation);
    expect(state.population).toBe(7);
  }
});

test("stable ticks are header-only, gaps and malformed updates leave the board untouched", () => {
  const world = createWorld(6, 6);
  const encode = frameEncoder(world);
  const state = createReplica(world.cells.length);
  placePattern(world, "Block", 7, () => 0);
  applyFrame(state, encode(1, true).slice().buffer);
  tick(world);
  expect(encode(2).length).toBe(9);
  expect(applyFrame(state, encode(2).slice().buffer)).toEqual([]);
  const before = state.cells.slice();
  placeCell(world, 0, 0, 1);
  placeCell(world, 1, 0, 2);
  expect(applyFrame(state, encode(4).slice().buffer)).toBeUndefined();
  const invalid = encode(3).slice();
  invalid[15] = 255;
  expect(applyFrame(state, invalid.buffer)).toBeUndefined();
  expect(applyFrame(state, invalid.buffer.slice(0, -1))).toBeUndefined();
  expect(applyFrame(state, new ArrayBuffer(2))).toBeUndefined();
  expect(state.sequence).toBe(2);
  expect(state.cells).toEqual(before);
  expect(applyFrame(state, encode(4, true).slice().buffer)).toBe("all");
  expect(state.cells).toEqual(world.cells);
});

test("a dense edit falls back to the cheaper snapshot", () => {
  const world = createWorld(8, 8);
  for (let i = 0; i < 64; i++) placeCell(world, i % 8, Math.floor(i / 8), i);
  const bytes = frameEncoder(world)(1);
  expect(bytes.length).toBe(9 + 5 * 64);
  expect(applyFrame(createReplica(64), bytes.slice().buffer)).toBe("all");
  expect(() => frameEncoder(createWorld(257, 256))).toThrow();
});
