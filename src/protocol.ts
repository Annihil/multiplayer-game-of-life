import type { World } from "./game";
import type { Pattern } from "./patterns";

export type Action =
  | { type: "placeCell"; x: number; y: number }
  | { type: "placeCells"; indices: number[] }
  | { type: "placePattern"; name: Pattern };

export type Notice =
  | { type: "welcome"; color: number; width: number; height: number }
  | { type: "error"; message: string };

// Big-endian: two uint32s (generation, players), then uint16 index + RGB per live cell.
const HEADER = 8;
const RECORD = 5;

export function snapshotEncoder(world: World) {
  if (world.cells.length > 65536) throw new RangeError("Snapshot indices are 16-bit");
  const buffer = new ArrayBuffer(HEADER + RECORD * world.cells.length);
  const view = new DataView(buffer);

  // Publish the returned bytes before the next call reuses this buffer.
  return (players: number) => {
    view.setUint32(0, world.generation);
    view.setUint32(4, players);
    let offset = HEADER;
    for (let i = 0; i < world.cells.length; i++) {
      const rgb = world.cells[i];
      if (!rgb) continue;
      view.setUint16(offset, i);
      view.setUint8(offset + 2, rgb >> 16);
      view.setUint16(offset + 3, rgb);
      offset += RECORD;
    }
    return new Uint8Array(buffer, 0, offset);
  };
}

export function readSnapshot(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const population = (view.byteLength - HEADER) / RECORD;
  if (population < 0 || !Number.isInteger(population)) throw new Error("Invalid snapshot size");
  return {
    generation: view.getUint32(0),
    players: view.getUint32(4),
    population, view,
  };
}

export type Snapshot = ReturnType<typeof readSnapshot>;

export function forEachCell({ view }: Snapshot, visit: (index: number, rgb: number) => void) {
  for (let offset = HEADER; offset < view.byteLength; offset += RECORD) {
    const rgb = (view.getUint8(offset + 2) << 16) | view.getUint16(offset + 3);
    visit(view.getUint16(offset), rgb);
  }
}
