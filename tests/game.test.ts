import { expect, test } from "bun:test";
import { createWorld, liveCells, placeCell, tick } from "../src/game";
import { patternCells, placePattern } from "../src/patterns";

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
