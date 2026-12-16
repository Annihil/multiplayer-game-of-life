import page from "../client/index.html";
import { createWorld, placeCell, tick } from "../shared/game";
import { patterns, placePattern } from "../shared/patterns";
import { frameEncoder, type Action, type Notice } from "../shared/protocol";

const encode = (notice: Notice) => JSON.stringify(notice);

function parseAction(message: string | Buffer, width: number, height: number): Action | undefined {
  if (typeof message !== "string") return;
  let action;
  try {
    action = JSON.parse(message);
  } catch {
    return;
  }
  if (action?.type === "resync") return action;
  if (action?.type === "placeCell") {
    const { x, y } = action;
    if (Number.isInteger(x) && x >= 0 && x < width &&
        Number.isInteger(y) && y >= 0 && y < height) return action;
  }
  if (action?.type === "placeCells") {
    const { indices } = action;
    if (Array.isArray(indices) && indices.length > 0 && indices.length <= 512 &&
        indices.every(i => Number.isInteger(i) && i >= 0 && i < width * height)) return action;
  }
  if (action?.type === "placePattern" && typeof action.name === "string" &&
      Object.hasOwn(patterns, action.name)) return action;
}

export function startServer(port: number, world = createWorld()) {
  const { width, height } = world;
  const frame = frameEncoder(world);
  let sequence = 0;
  let players = 0;

  function broadcast() {
    sequence = (sequence + 1) >>> 0;
    if (players) server.publish("world", frame(sequence));
  }

  function presence() {
    server.publish("world", encode({ type: "presence", players }));
  }

  const server = Bun.serve({
    port,
    hostname: process.env.HOST ?? "127.0.0.1",
    development: process.env.NODE_ENV === "development",
    routes: {
      "/": page,
      "/health": () => new Response("ok"),
      "/ws": (req, server) => {
        const hue = Math.floor(Math.random() * 360);
        const color = Bun.color(`hsl(${hue}, 90%, 72%)`, "number")!;
        if (server.upgrade(req, { data: { color, remaining: 30, generation: world.generation } })) return;
        return new Response("Expected a WebSocket", { status: 400 });
      },
    },
    websocket: {
      data: {} as { color: number; remaining: number; generation: number },
      maxPayloadLength: 4096,
      idleTimeout: 30,
      closeOnBackpressureLimit: true,
      open(ws) {
        players++;
        ws.send(encode({ type: "welcome", color: ws.data.color, width, height }));
        ws.send(frame(sequence, true));
        ws.subscribe("world");
        presence();
      },
      message(ws, message) {
        const player = ws.data;
        if (player.generation !== world.generation) {
          player.generation = world.generation;
          player.remaining = 30;
        }
        if (player.remaining-- <= 0) return ws.close(1008, "Too many actions");
        const action = parseAction(message, width, height);
        if (!action) {
          ws.send(encode({ type: "error", message: "Invalid action" }));
          return;
        }
        if (action.type === "resync") {
          ws.send(frame(sequence, true));
          return;
        }
        world.changed.length = 0;
        if (action.type === "placeCells") {
          for (const i of action.indices) placeCell(world, i % width, Math.floor(i / width), player.color);
        } else if (action.type === "placeCell") {
          placeCell(world, action.x, action.y, player.color);
        } else {
          const indices = placePattern(world, action.name, player.color);
          ws.send(encode({ type: "placed", name: action.name, indices }));
        }
        if (world.changed.length) broadcast();
      },
      close() {
        players--;
        presence();
      },
    },
  });

  const timer = setInterval(() => {
    tick(world);
    broadcast();
  }, 1000);

  return {
    url: server.url,
    stop() {
      clearInterval(timer);
      return server.stop(true);
    },
  };
}

if (import.meta.main) {
  const server = startServer(Number(process.env.PORT ?? 3717));
  console.log(`Lifegrid running at ${server.url}`);
}
