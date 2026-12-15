import { patterns, type Pattern } from "./patterns";
import type { Action, Update } from "./protocol";
import { draw, hex, type Board } from "./render";

const canvas = document.querySelector("canvas")!;
const status = document.querySelector("#status")!;
const intro = document.querySelector<HTMLElement>("#intro")!;
const grid = document.querySelector<HTMLButtonElement>("#grid")!;
const full = document.querySelector<HTMLButtonElement>("#fullscreen")!;
const dialog = document.querySelector("dialog")!;
const board: Board = { width: 96, height: 54, cells: [], showGrid: true, color: 0 };

let socket: WebSocket;
let online = false;
let retry = 250;
let timeout: ReturnType<typeof setTimeout>;

function send(action: Action) {
  if (online && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(action));
}

function setOnline(connected: boolean) {
  online = connected;
  document.body.classList.toggle("online", online);
  for (const button of document.querySelectorAll<HTMLButtonElement>("#patterns button")) {
    button.disabled = !online;
  }
}

function receive(update: Update) {
  if (update.type === "error") {
    status.textContent = update.message;
    return;
  }
  if (update.type === "welcome") {
    board.width = update.width;
    board.height = update.height;
    board.color = update.color;
    document.body.style.setProperty("--player", hex(update.color));
    return;
  }
  if (!online) setOnline(true);
  retry = 250;
  status.textContent = `${update.players} online`;
  document.querySelector("#generation")!.textContent = String(update.generation);
  document.querySelector("#population")!.textContent = String(update.cells.length);
  board.cells = update.cells;
  if (board.cells.length) intro.hidden = true;
  draw(canvas, board);
}

function connect() {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${protocol}://${location.host}/ws`);
  timeout = setTimeout(reconnect, 8000);
  socket.onclose = reconnect;
  socket.onmessage = event => {
    clearTimeout(timeout);
    timeout = setTimeout(reconnect, 4500);
    receive(JSON.parse(event.data));
  };
}

// A silent socket can take much longer than a few missed ticks to report a close.
function reconnect() {
  clearTimeout(timeout);
  socket.onmessage = socket.onclose = null;
  socket.close();
  setOnline(false);
  status.textContent = "Reconnecting";
  pending.clear();
  pointer = undefined;
  board.cursor = undefined;
  draw(canvas, board);
  setTimeout(connect, retry);
  retry = Math.min(5000, retry * 2);
}

for (const name of Object.keys(patterns) as Pattern[]) {
  const rows = patterns[name];
  const columns = rows[0].length;
  const preview = document.createElement("span");
  preview.className = "preview";
  preview.style.gridTemplateColumns = `repeat(${columns}, auto)`;
  preview.style.setProperty("--size", `${Math.floor(26 / columns) - 1}px`);
  for (const cell of rows.join("")) {
    preview.append(document.createElement(cell === "#" ? "i" : "span"));
  }
  const button = document.createElement("button");
  button.append(preview, name);
  button.title = `Place a ${name} at random in your color`;
  button.onclick = () => send({ type: "placePattern", name });
  document.querySelector("#patterns")!.append(button);
}

const pending = new Set<number>();
let pointer: number | undefined;

function flush() {
  const indices = [...pending];
  pending.clear();
  if (indices.length === 1) {
    send({ type: "placeCell", x: indices[0] % board.width, y: Math.floor(indices[0] / board.width) });
    return;
  }
  for (let i = 0; i < indices.length; i += 512) {
    send({ type: "placeCells", indices: indices.slice(i, i + 512) });
  }
}

function point(event: PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) * board.width / rect.width);
  const y = Math.floor((event.clientY - rect.top) * board.height / rect.height);
  if (x >= 0 && x < board.width && y >= 0 && y < board.height) return { x, y };
}

// Take one step per cell along the longer axis so fast strokes leave no gaps.
function paintTo(to: { x: number; y: number }) {
  const from = board.cursor ?? to;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  if (!pending.size) setTimeout(flush, 50);
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(from.x + dx * i / steps);
    const y = Math.round(from.y + dy * i / steps);
    pending.add(y * board.width + x);
  }
}

function move(event: PointerEvent) {
  if (!online || !event.isPrimary || (pointer !== undefined && event.pointerId !== pointer)) return;
  const to = point(event);
  if (to?.x === board.cursor?.x && to?.y === board.cursor?.y) return;
  if (to && pointer === event.pointerId) paintTo(to);
  board.cursor = to;
  draw(canvas, board);
}

canvas.onpointerdown = event => {
  if (!online || !event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  pointer = event.pointerId;
  board.cursor = undefined;
  move(event);
};
canvas.onpointermove = move;
canvas.onpointerup = event => {
  if (event.pointerId !== pointer) return;
  move(event);
  pointer = undefined;
};
canvas.onpointercancel = canvas.onpointerleave = canvas.onblur = () => {
  pointer = undefined;
  board.cursor = undefined;
  draw(canvas, board);
};
canvas.onkeydown = event => {
  if (!online) return;
  const cursor = board.cursor ?? { x: Math.floor(board.width / 2), y: Math.floor(board.height / 2) };
  switch (event.key) {
    case "ArrowUp": cursor.y = Math.max(0, cursor.y - 1); break;
    case "ArrowDown": cursor.y = Math.min(board.height - 1, cursor.y + 1); break;
    case "ArrowLeft": cursor.x = Math.max(0, cursor.x - 1); break;
    case "ArrowRight": cursor.x = Math.min(board.width - 1, cursor.x + 1); break;
    case " ": case "Enter": send({ type: "placeCell", ...cursor }); break;
    default: return;
  }
  event.preventDefault();
  board.cursor = cursor;
  draw(canvas, board);
};

new ResizeObserver(() => {
  canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
  canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
  draw(canvas, board);
}).observe(canvas);

grid.onclick = () => {
  board.showGrid = !board.showGrid;
  grid.setAttribute("aria-pressed", String(board.showGrid));
  draw(canvas, board);
};
full.hidden = !document.fullscreenEnabled;
document.onfullscreenchange = () => {
  full.title = document.fullscreenElement ? "Exit full screen" : "Full screen";
  full.setAttribute("aria-label", full.title);
};
full.onclick = () => document.fullscreenElement
  ? document.exitFullscreen()
  : document.documentElement.requestFullscreen();
document.querySelector<HTMLButtonElement>("#help")!.onclick = () => dialog.showModal();

setOnline(false);
connect();
