import page from "../client/index.html";
import { clearGrid, tick } from "../shared/game";
import { frameEncoder, type Notice } from "../shared/protocol";
import { applyEdit, parseAction } from "./actions";
import { loadWorld } from "./config";

const encode = (notice: Notice) => JSON.stringify(notice);

export function startServer(port: number, world = loadWorld()) {
  const { width, height } = world;
  const frame = frameEncoder(world);
  let sequence = 0;
  let players = 0;

  function broadcast(forceSnapshot = false) {
    sequence = (sequence + 1) >>> 0;
    if (players) server.publish("world", frame(sequence, forceSnapshot));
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
        const action = parseAction(message, world);
        if (!action) {
          ws.send(encode({ type: "error", message: "Invalid action" }));
          return;
        }
        if (action.type === "resync") {
          ws.send(frame(sequence, true));
          return;
        }
        if (action.type === "clearGrid") {
          if (!world.population) return;
          clearGrid(world);
          // An empty snapshot replaces every cell. An empty delta would leave them intact.
          broadcast(true);
          return;
        }
        const reply = applyEdit(world, action, player.color);
        if (reply) ws.send(encode(reply));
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
  const world = loadWorld();
  const server = startServer(Number(process.env.PORT ?? 3717), world);
  console.log(`Lifegrid running at ${server.url} (${world.width} × ${world.height})`);
}
