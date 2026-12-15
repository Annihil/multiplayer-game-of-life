import type { Pattern } from "./patterns";

export type Action =
  | { type: "placeCell"; x: number; y: number }
  | { type: "placeCells"; indices: number[] }
  | { type: "placePattern"; name: Pattern };

export type Update =
  | { type: "welcome"; color: number; width: number; height: number }
  | { type: "snapshot"; generation: number; players: number; cells: [number, number][] }
  | { type: "error"; message: string };
