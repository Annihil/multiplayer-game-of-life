import { expect, test } from "bun:test";
import { clearGrid, createWorld, liveCells, placeCell, tick } from "../shared/game";
import { patternCells, placePattern } from "../shared/patterns";
import { fullScan } from "./full-scan";

test("clearing a large grid resets both buffers and the frontier without resetting time", () => {
  const world = createWorld(256, 256);
  placePattern(world, "Block", 1, () => 0.99999);
  tick(world);
  placeCell(world, 0, 0, 2);
  clearGrid(world);
  expect(world.generation).toBe(1);
  expect(world.population).toBe(0);
  expect(world.changed).toEqual([]);
  expect(tick(world)).toBe(0);
  expect(liveCells(world)).toEqual([]);
  placePattern(world, "Block", 3, () => 0);
  expect(tick(world)).toBe(9);
  expect(liveCells(world)).toEqual([[0, 3], [1, 3], [256, 3], [257, 3]]);
});

test("drops center the live cells and keep the full shape inside the board", () => {
  const board = { width: 8, height: 6 };
  expect(patternCells(board, "Glider", { x: 3, y: 3 })).toEqual([19, 28, 34, 35, 36]);
  expect(patternCells(board, "Block", { x: 0, y: 0 })).toEqual([0, 1, 8, 9]);
  expect(patternCells(board, "Blinker", { x: 7, y: 0 })).toEqual([5, 6, 7]);
  expect(patternCells(board, "Spaceship", { x: 7, y: 5 })).toEqual([20, 23, 27, 35, 39, 43, 44, 45, 46]);
});

test("isolated and overcrowded cells die, without wrapping at the edges", () => {
  const world = createWorld(5, 5);
  for (const x of [0, 4]) for (const y of [0, 4]) placeCell(world, x, y, 1);
  tick(world);
  expect(liveCells(world)).toEqual([]);

  for (let x = 0; x < 5; x++) placeCell(world, x, 2, 1);
  placeCell(world, 2, 1, 1);
  placeCell(world, 2, 3, 1);
  tick(world);
  expect(world.cells[12]).toBe(0);
});

test("births average RGB from the previous generation and survivors keep their colors", () => {
  const world = createWorld(3, 3);
  placeCell(world, 0, 0, 0xff0000);
  placeCell(world, 1, 0, 0x00ff00);
  placeCell(world, 2, 0, 0x0000ff);
  tick(world);
  expect(liveCells(world)).toEqual([[1, 0x00ff00], [4, 0x555555]]);
});

test("black is alive and fractional channel averages round to nearest", () => {
  const world = createWorld(2, 2);
  placeCell(world, 0, 0, 0);
  placeCell(world, 1, 0, 0x020101);
  placeCell(world, 0, 1, 0x000001);
  tick(world);
  expect(liveCells(world)).toEqual([[0, 0], [1, 0x020101], [2, 1], [3, 0x010001]]);
});

test("blocks fit at the far corner, overwrite their footprint, and stay still", () => {
  const world = createWorld(8, 6);
  placeCell(world, 7, 5, 123);
  placePattern(world, "Block", 7, () => 0.9999);
  tick(world);
  expect(liveCells(world)).toEqual([[38, 7], [39, 7], [46, 7], [47, 7]]);
});

test("blinker rotates and returns after two generations", () => {
  const world = createWorld(5, 5);
  placePattern(world, "Blinker", 1, () => 0.5);
  const start = liveCells(world);
  tick(world);
  expect(liveCells(world)).toEqual([[7, 1], [12, 1], [17, 1]]);
  tick(world);
  expect(liveCells(world)).toEqual(start);
  expect(world.generation).toBe(2);
});

test("glider and lightweight spaceship move predictably after four generations", () => {
  for (const name of ["Glider", "Spaceship"] as const) {
    const world = createWorld(16, 16);
    placePattern(world, name, 3, () => 0.5);
    const offset = name === "Glider" ? 17 : -2;
    const moved = liveCells(world).map<[number, number]>(([i, color]) => [i + offset, color]);
    for (let i = 0; i < 4; i++) tick(world);
    expect(liveCells(world)).toEqual(moved);
  }
});

test("a settled world sleeps until a real edit wakes its neighborhood", () => {
  const world = createWorld(96, 54);
  expect(tick(world)).toBe(0);
  placePattern(world, "Block", 7, () => 0);
  expect(tick(world)).toBe(9);
  expect(tick(world)).toBe(0);
  expect(world.generation).toBe(3);
  expect(world.changed).toEqual([]);
  placeCell(world, 0, 0, 7);
  expect(tick(world)).toBe(0);
  placeCell(world, 0, 0, 0);
  expect(tick(world)).toBe(4);
  expect(tick(world)).toBe(0);
  expect(world.population).toBe(4);
  expect(liveCells(world)[0]).toEqual([0, 0]);
});

test("clearing network deltas between edits preserves every pending neighborhood", () => {
  const world = createWorld(96, 54);
  for (const x of [14, 15, 16]) {
    world.changed.length = 0;
    placeCell(world, x, 10, 1);
  }
  expect(tick(world)).toBe(15);
  expect(tick(world)).toBe(21);
  expect(liveCells(world)).toEqual([[974, 1], [975, 1], [976, 1]]);
});

test("dense activity falls back to a scan and returns to sleep", () => {
  const world = createWorld(8, 8);
  for (let i = 0; i < 64; i++) placeCell(world, i % 8, Math.floor(i / 8), 1);
  expect(tick(world)).toBe(64);
  expect(world.population).toBe(4);
  expect(tick(world)).toBe(64);
  expect(world.population).toBe(0);
  expect(tick(world)).toBe(16);
  expect(tick(world)).toBe(0);
});

test("frontier and full scans agree through seeded edits, recolors and buffer swaps", () => {
  let seed = 42;
  function random(bound: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * bound / 2 ** 32);
  }
  for (const [width, height] of [[1, 9], [5, 5], [32, 19], [96, 54]]) {
    const world = createWorld(width, height);
    const reference = createWorld(width, height);
    for (let t = 0; t < 200; t++) {
      const edits = t % 50 === 0 ? width * height : random(7);
      for (let n = 0; n < edits; n++) {
        placeCell(world, random(width), random(height), random(0x1000000));
      }
      reference.cells.set(world.cells);
      fullScan(reference);
      tick(world);
      expect(world.cells).toEqual(reference.cells);
      expect(world.population).toBe(reference.population);
      expect(world.changed.toSorted((a, b) => a - b)).toEqual(reference.changed);
    }
  }
});
