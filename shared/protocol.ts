import { ALIVE, type World } from "./game";
import type { Pattern } from "./patterns";

export type Action =
  | { type: "resync" }
  | { type: "clearGrid" }
  | { type: "placeCell"; x: number; y: number }
  | { type: "placeCells"; indices: number[] }
  | { type: "placePattern"; name: Pattern };

export type Notice =
  | { type: "placed"; name: Pattern; indices: number[] }
  | { type: "presence"; players: number }
  | { type: "welcome"; color: number; width: number; height: number }
  | { type: "error"; message: string };

// Big-endian: kind (u8), sequence (u32), generation (u32).
const HEADER = 9;
const SNAPSHOT = 1, DELTA = 2;
const LIVE_BYTES = 5;   // u16 index + RGB
const CHANGE_BYTES = 6; // u16 index + packed state (zero means death)

export function frameEncoder(world: World) {
  if (world.cells.length > 65536) throw new RangeError("Snapshot indices are 16-bit");
  const buffer = new ArrayBuffer(HEADER + LIVE_BYTES * world.cells.length);
  const view = new DataView(buffer);

  // Publish the returned bytes before the next call reuses this buffer.
  return (sequence: number, forceSnapshot = false) => {
    const { changed, cells, population } = world;
    const full = forceSnapshot || changed.length * CHANGE_BYTES > population * LIVE_BYTES;
    view.setUint8(0, full ? SNAPSHOT : DELTA);
    view.setUint32(1, sequence);
    view.setUint32(5, world.generation);
    let offset = HEADER;
    if (!population) return new Uint8Array(buffer, 0, HEADER);
    if (full) {
      for (let i = 0; i < cells.length; i++) {
        if (!cells[i]) continue;
        view.setUint16(offset, i);
        view.setUint8(offset + 2, cells[i] >> 16);
        view.setUint16(offset + 3, cells[i]);
        offset += LIVE_BYTES;
      }
    } else {
      for (const i of changed) {
        view.setUint16(offset, i);
        view.setUint32(offset + 2, cells[i]);
        offset += CHANGE_BYTES;
      }
    }
    return new Uint8Array(buffer, 0, offset);
  };
}

export function createReplica(size: number) {
  return {
    cells: new Uint32Array(size), population: 0, generation: 0,
    sequence: undefined as number | undefined,
  };
}

export type Replica = ReturnType<typeof createReplica>;

// Return the cells to repaint. An invalid or missing frame requires a new snapshot.
export function applyFrame(state: Replica, buffer: ArrayBuffer): "all" | number[] | undefined {
  if (buffer.byteLength < HEADER) return;
  const view = new DataView(buffer);
  const kind = view.getUint8(0);
  const sequence = view.getUint32(1);
  const full = kind === SNAPSHOT;
  if (!full && kind !== DELTA) return;
  if (!full && (state.sequence === undefined || sequence !== ((state.sequence + 1) >>> 0))) return;

  const stride = full ? LIVE_BYTES : CHANGE_BYTES;
  const count = (buffer.byteLength - HEADER) / stride;
  if (!Number.isInteger(count) || count > state.cells.length) return;
  // Validate the entire frame before touching the last consistent board.
  for (let offset = HEADER; offset < buffer.byteLength; offset += stride) {
    if (view.getUint16(offset) >= state.cells.length) return;
    if (!full) {
      const value = view.getUint32(offset + 2);
      if (value && value >>> 24 !== 1) return;
    }
  }

  if (full) {
    state.cells.fill(0);
    state.population = 0;
  }
  const changed: number[] = [];
  for (let offset = HEADER; offset < buffer.byteLength; offset += stride) {
    const index = view.getUint16(offset);
    const value = full
      ? ALIVE | (view.getUint8(offset + 2) << 16) | view.getUint16(offset + 3)
      : view.getUint32(offset + 2);
    if (state.cells[index]) state.population--;
    if (value) state.population++;
    state.cells[index] = value;
    if (!full) changed.push(index);
  }
  state.sequence = sequence;
  state.generation = view.getUint32(5);
  return full ? "all" : changed;
}
