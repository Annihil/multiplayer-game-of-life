import { afterEach, beforeEach, expect, test } from "bun:test";
import { forEachCell, readSnapshot, type Notice } from "../src/protocol";
import { startServer } from "../src/server";

type Update = Notice | { type: "snapshot"; players: number; generation: number; cells: [number, number][] };

let server: ReturnType<typeof startServer>;
beforeEach(() => { server = startServer(0); });
afterEach(() => server.stop());

function connect() {
  const url = new URL("/ws", server.url);
  url.protocol = "ws:";
  const socket = new WebSocket(url);
  const messages: Update[] = [];
  socket.binaryType = "arraybuffer";
  socket.onmessage = ({ data }) => {
    if (typeof data === "string") return messages.push(JSON.parse(data));
    const snapshot = readSnapshot(data);
    const cells: [number, number][] = [];
    forEachCell(snapshot, (index, color) => cells.push([index, color]));
    messages.push({ type: "snapshot", generation: snapshot.generation, players: snapshot.players, cells });
  };
  return { socket, messages };
}

const waitFor = async (condition: () => boolean) => {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for server update");
    await Bun.sleep(10);
  }
};

test("bad input leaves the board untouched and the connection usable", async () => {
  const { socket, messages } = connect();
  await waitFor(() => messages.length >= 2);
  const invalid = [
    "{", "null", '{"type":"placeCell","x":96,"y":0}',
    '{"type":"placeCell","x":0,"y":0.5}', '{"type":"placePattern","name":"constructor"}',
    '{"type":"placeCells","indices":[0,5184]}', '{"type":"placeCells","indices":[]}',
    '{"type":"placeCells","indices":[-1]}', '{"type":"placeCells","indices":[1.5]}',
  ];
  for (const message of invalid) socket.send(message);
  await waitFor(() => messages.filter(m => m.type === "error").length === invalid.length);
  socket.send(JSON.stringify({ type: "placePattern", name: "Block" }));
  await waitFor(() => messages.some(m => m.type === "snapshot" && m.cells.length === 4));
});

test("a long stroke reaches both players as one update in the sender's color", async () => {
  const a = connect();
  const b = connect();
  await waitFor(() => a.messages.length >= 2 && b.messages.length >= 2);
  const welcome = a.messages[0];
  if (welcome.type !== "welcome") throw new Error("Missing welcome");
  const indices = Array.from({ length: 96 }, (_, i) => i + 96);
  a.socket.send(JSON.stringify({ type: "placeCells", indices }));
  const stroke = (m: Update) => m.type === "snapshot" && m.cells.length === 96;
  await waitFor(() => a.messages.some(stroke) && b.messages.some(stroke));
  expect(b.messages.find(stroke)).toMatchObject({ cells: indices.map(i => [i, welcome.color]) });
  expect(a.messages.find(stroke)).toEqual(b.messages.find(stroke));
});

test("both players observe competing edits in the same order", async () => {
  const a = connect();
  const b = connect();
  await waitFor(() => a.messages.length >= 2 && b.messages.length >= 2);
  const action = JSON.stringify({ type: "placeCell", x: 0, y: 0 });
  a.socket.send(action);
  b.socket.send(action);
  const edits = (messages: Update[]) => messages.filter(m => m.type === "snapshot" && m.cells.length === 1);
  await waitFor(() => edits(a.messages).length === 2 && edits(b.messages).length === 2);
  expect(edits(a.messages)).toEqual(edits(b.messages));
});

test("edits reach both clients and a reconnect receives the latest generation", async () => {
  const a = connect();
  const b = connect();
  await waitFor(() => b.messages.length >= 2 && a.messages.length >= 2);
  const welcome = a.messages[0];
  if (welcome.type !== "welcome") throw new Error("Missing welcome");
  a.socket.send(JSON.stringify({ type: "placeCell", x: 1, y: 1, color: 0 }));
  const placed = (m: Update) => m.type === "snapshot" && m.cells.length === 1;
  await waitFor(() => a.messages.some(placed) && b.messages.some(placed));
  expect(b.messages.find(placed)).toEqual(a.messages.find(placed));
  expect(a.messages.find(placed)).toMatchObject({ cells: [[97, welcome.color]], players: 2 });

  b.socket.close();
  await waitFor(() => a.messages.some(m => m.type === "snapshot" && m.players === 1 && m.generation > 0));
  a.socket.send(JSON.stringify({ type: "placePattern", name: "Block" }));
  await waitFor(() => a.messages.some(m => m.type === "snapshot" && m.cells.length === 4));
  const rejoined = connect();
  await waitFor(() => rejoined.messages.length >= 2 && a.messages.some(m =>
    m.type === "snapshot" && m.players === 2 && m.cells.length === 4));
  expect(a.messages).toContainEqual(rejoined.messages[1]);
  expect(rejoined.messages[1]).toMatchObject({ players: 2, type: "snapshot" });
});
