import { afterEach, beforeEach, expect, test } from "bun:test";
import { createWorld, liveCells } from "../shared/game";
import { applyFrame, createReplica, type Action, type Notice } from "../shared/protocol";
import { startServer } from "../server/index";

let server: ReturnType<typeof startServer>;
beforeEach(() => { server = startServer(0, createWorld(96, 54)); });
afterEach(() => server.stop());

function connect() {
  const url = new URL("/ws", server.url);
  url.protocol = "ws:";
  const socket = new WebSocket(url);
  const state = createReplica(96 * 54);
  const client = {
    socket, state, color: 0, players: 0, errors: 0,
    placements: [] as number[][],
    frames: [] as { full: boolean; sequence: number; cells: [number, number][] }[],
    send: (action: Action) => socket.send(JSON.stringify(action)),
  };
  socket.binaryType = "arraybuffer";
  socket.onmessage = ({ data }) => {
    if (typeof data === "string") {
      const notice: Notice = JSON.parse(data);
      if (notice.type === "welcome") client.color = notice.color;
      if (notice.type === "presence") client.players = notice.players;
      if (notice.type === "placed") client.placements.push(notice.indices);
      if (notice.type === "error") client.errors++;
      return;
    }
    const changes = applyFrame(state, data);
    if (changes === undefined) throw new Error("Invalid board update");
    client.frames.push({ full: changes === "all", sequence: state.sequence!, cells: liveCells(state) });
  };
  return client;
}

async function waitFor(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for server update");
    await Bun.sleep(10);
  }
}

test("bad input leaves the board untouched and the connection usable", async () => {
  const a = connect();
  await waitFor(() => a.frames.length > 0);
  const invalid = [
    "{", "null", '{"type":"placeCell","x":96,"y":0}',
    '{"type":"placeCell","x":0,"y":0.5}', '{"type":"placePattern","name":"constructor"}',
    '{"type":"placeCells","indices":[0,5184]}', '{"type":"placeCells","indices":[]}',
    '{"type":"placeCells","indices":[-1]}', '{"type":"placeCells","indices":[1.5]}',
  ];
  for (const message of invalid) a.socket.send(message);
  await waitFor(() => a.errors === invalid.length);
  expect(a.state.population).toBe(0);
  a.send({ type: "placePattern", name: "Block" });
  await waitFor(() => a.state.population === 4);
});

test("a long stroke reaches both players as one update in the sender's color", async () => {
  const a = connect(), b = connect();
  await waitFor(() => a.players === 2 && b.players === 2);
  const indices = Array.from({ length: 96 }, (_, i) => i + 96);
  a.send({ type: "placeCells", indices });
  const stroke = (client: typeof a) => client.frames.find(f => f.cells.length === 96);
  await waitFor(() => !!stroke(a) && !!stroke(b));
  expect(stroke(b)?.cells).toEqual(indices.map(i => [i, a.color] as [number, number]));
  expect(stroke(a)).toEqual(stroke(b));
});

test("only the player who clicked a random pattern gets its location", async () => {
  const a = connect(), b = connect();
  await waitFor(() => a.players === 2 && b.players === 2);
  a.send({ type: "placePattern", name: "Block" });
  await waitFor(() => b.state.population === 4 && a.placements.length === 1);
  expect(a.placements[0]).toEqual(liveCells(b.state).map(([i]) => i));
  expect(b.placements).toHaveLength(0);
});

test("clearing sends both players an empty snapshot and accepts the next edit", async () => {
  const a = connect(), b = connect();
  await waitFor(() => a.players === 2 && b.players === 2);
  a.send({ type: "placeCells", indices: [0, 1, 96, 97] });
  b.send({ type: "placeCells", indices: [6, 7, 102, 103] });
  await waitFor(() => a.state.population === 8 && b.state.population === 8);
  const previous = a.state.sequence!;
  a.send({ type: "clearGrid" });
  await waitFor(() => !a.state.population && !b.state.population);
  const clears = (client: typeof a) => client.frames.filter(f => f.full && f.sequence > previous && !f.cells.length);
  expect(clears(a)).toHaveLength(1);
  expect(clears(a)).toEqual(clears(b));
  const late = connect();
  await waitFor(() => late.frames.length > 0);
  expect(late.frames[0].cells).toEqual([]);
  b.send({ type: "clearGrid" });
  b.send({ type: "placeCells", indices: [0, 1, 96, 97] });
  await waitFor(() => a.state.population === 4 && late.state.population === 4);
  expect(clears(a)).toHaveLength(1);
  expect(liveCells(a.state)).toEqual(liveCells(late.state));
});

test("both players observe simultaneous edits in server order", async () => {
  const a = connect(), b = connect();
  await waitFor(() => a.players === 2 && b.players === 2);
  a.send({ type: "placeCells", indices: [0, 1, 96, 97] });
  b.send({ type: "placeCells", indices: [6, 7, 102, 103] });
  await waitFor(() => a.state.population === 8 && b.state.population === 8);
  expect(a.frames.slice(-2)).toEqual(b.frames.slice(-2));
  expect(a.frames.at(-1)?.full).toBe(false);
});

test("joining and resync send private snapshots without advancing the shared sequence", async () => {
  const a = connect();
  await waitFor(() => a.players === 1);
  a.send({ type: "placeCells", indices: [0, 1, 96, 97] });
  await waitFor(() => a.state.population === 4);
  const b = connect();
  await waitFor(() => b.state.population === 4 && a.players === 2);
  expect(b.frames[0].full).toBe(true);
  b.send({ type: "resync" });
  await waitFor(() => b.frames.filter(f => f.full).length === 2);
  expect(a.frames.filter(f => f.full)).toHaveLength(2);
  a.send({ type: "placeCell", x: 5, y: 5 });
  await waitFor(() => b.frames.some(f => f.cells.length === 5));
  expect(b.frames.find(f => f.cells.length === 5)).toMatchObject({ full: false });
  b.socket.close();
  await waitFor(() => a.players === 1 && a.state.generation > 0 && a.state.population === 4);
  const rejoined = connect();
  await waitFor(() => rejoined.frames.length > 0 && a.players === 2);
  expect(rejoined.frames[0].cells).toEqual(liveCells(a.state));
  expect(rejoined.state.sequence).toBe(a.state.sequence);
});
