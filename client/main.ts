import { patternCells, patterns, type Pattern } from "../shared/patterns";
import { applyFrame, createReplica, type Action, type Notice } from "../shared/protocol";
import { draw, hex, type Board } from "./ui/render";
import { setupViewport } from "./ui/viewport";
import { updateStats } from "./ui/stats";
import { patternButton } from "./ui/pattern-button";

const canvas = document.querySelector("canvas")!;
const status = document.querySelector("#status")!;
const intro = document.querySelector<HTMLElement>("#intro")!;
const grid = document.querySelector<HTMLButtonElement>("#grid")!;
const full = document.querySelector<HTMLButtonElement>("#fullscreen")!;
const dialog = document.querySelector("dialog")!;
const board: Board = { width: 0, height: 0, state: createReplica(0), showGrid: true, color: 0 };
const view = setupViewport(canvas, board);
const launch = document.querySelector<HTMLButtonElement>("#launch")!;
const hint = document.querySelector<HTMLElement>("#hint")!;
const sketch = document.querySelector<HTMLButtonElement>("#sketch")!;
const place = document.querySelector<HTMLButtonElement>("#place")!;
const tray = document.querySelector<HTMLElement>("#patterns")!;
const draft = document.querySelector<HTMLElement>("#draft")!;
const sketchTip = document.querySelector<HTMLElement>("#sketch-tip")!;
const sketchInstructions = sketchTip.textContent;

let socket: WebSocket;
let online = false;
let players = 0;
let retry = 250;
let timeout: ReturnType<typeof setTimeout>;

function send(action: Action) {
  if (!online || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(action));
  return true;
}

function setOnline(connected: boolean) {
  online = connected;
  document.body.classList.toggle("online", online);
  launch.disabled = sketch.disabled = !online;
  place.disabled = !online || !board.sketch?.size;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#patterns button")) {
    button.disabled = !online;
  }
}

function receive(data: string | ArrayBuffer) {
  if (typeof data === "string") {
    const notice: Notice = JSON.parse(data);
    if (notice.type === "error") {
      status.textContent = notice.message;
      return;
    }
    if (notice.type === "presence") {
      players = notice.players;
      if (online) status.textContent = `${players} online`;
      return;
    }
    if (notice.type === "placed") {
      view.locate(notice.indices);
      return;
    }
    if (board.sketch && (notice.width !== board.width || notice.height !== board.height)) {
      endSketch();
    }
    board.width = notice.width;
    board.height = notice.height;
    board.state = createReplica(board.width * board.height);
    board.color = notice.color;
    document.body.style.setProperty("--player", hex(notice.color));
    return;
  }
  const previous = board.state.population;
  const changes = applyFrame(board.state, data);
  if (changes === undefined) {
    if (online) {
      send({ type: "resync" });
      pauseInput("Syncing");
    }
    return;
  }
  clearTimeout(timeout);
  timeout = setTimeout(reconnect, 4500);
  if (!online) setOnline(true);
  retry = 250;
  const presence = `${players} online`;
  if (status.textContent !== presence) status.textContent = presence;
  updateStats(board.state.generation, board.state.population);
  if (board.state.population) {
    intro.hidden = hint.hidden = true;
  } else if (previous) {
    hint.textContent = previous === 1 ? "A lone cell dies. Try drawing three in a row." : "Grid empty. Try a Glider or sketch a new pattern.";
    hint.hidden = false;
  }
  if (changes === "all" || changes.length) draw(canvas, board, changes);
}

function connect() {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${protocol}://${location.host}/ws`);
  socket.binaryType = "arraybuffer";
  timeout = setTimeout(reconnect, 8000);
  socket.onclose = reconnect;
  socket.onmessage = event => receive(event.data);
}

function pauseInput(message: string) {
  cancelDrag();
  setOnline(false);
  status.textContent = message;
  board.state.sequence = undefined;
  pending.clear();
  pointer = undefined;
  board.cursor = undefined;
  draw(canvas, board);
}

// A silent socket can take much longer than a few missed ticks to report a close.
function reconnect() {
  clearTimeout(timeout);
  socket.onmessage = socket.onclose = null;
  socket.close();
  pauseInput("Reconnecting");
  setTimeout(connect, retry);
  retry = Math.min(5000, retry * 2);
}

type Drag = {
  button: HTMLButtonElement;
  start: PointerEvent;
  name: Pattern;
  moved: boolean;
  center?: { x: number; y: number };
};
let drag: Drag | undefined;

function cancelDrag() {
  if (!drag) return;
  const id = drag.start.pointerId;
  if (drag.button.hasPointerCapture(id)) drag.button.releasePointerCapture(id);
  drag.button.classList.remove("dragging");
  drag = undefined;
  board.preview = undefined;
  intro.style.visibility = "";
  draw(canvas, board);
}

function previewDrop(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.start.pointerId) return;
  const { start, name } = drag;
  if (!drag.moved) {
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5) return;
    drag.moved = true;
    drag.button.classList.add("dragging");
    intro.style.visibility = "hidden";
  }
  const center = view.point(event);
  if (center?.x === drag.center?.x && center?.y === drag.center?.y) return;
  drag.center = center;
  board.preview = center && patternCells(board, name, center);
  draw(canvas, board);
}

window.addEventListener("blur", cancelDrag);
window.addEventListener("keydown", event => {
  if (event.key !== "Escape" || dialog.open) return;
  if (drag) cancelDrag();
  else if (board.sketch) endSketch();
  else view.setPan(false);
});

launch.onclick = () => {
  const indices = patternCells(board, "Glider", { x: Math.floor(board.width / 3), y: Math.floor(board.height / 3) });
  send({ type: "placeCells", indices });
  view.locate(indices);
};

for (const name of Object.keys(patterns) as Pattern[]) {
  const button = patternButton(name);
  button.onpointerdown = event => {
    if (!online || !event.isPrimary || event.button !== 0 || drag || pointer !== undefined) return;
    button.setPointerCapture(event.pointerId);
    drag = { button, start: event, name, moved: false };
  };
  button.onpointermove = previewDrop;
  button.onpointerup = event => {
    if (event.pointerId !== drag?.start.pointerId) return;
    previewDrop(event);
    if (board.preview) {
      send({ type: "placeCells", indices: board.preview });
      view.locate(board.preview);
    } else if (!drag.moved) send({ type: "placePattern", name });
    cancelDrag();
  };
  button.onlostpointercapture = cancelDrag;
  // Keyboard activation has no pointerup.
  button.onclick = event => {
    if (event.detail === 0) send({ type: "placePattern", name });
  };
  tray.append(button);
}

const pending = new Set<number>();
let pointer: number | undefined;
let nextSend = 0;
let erasing = false;

function endSketch() {
  pointer = undefined;
  board.sketch = undefined;
  document.body.classList.remove("sketching");
  sketch.setAttribute("aria-pressed", "false");
  tray.hidden = false;
  draft.hidden = true;
  draw(canvas, board, "all");
  sketch.focus({ preventScroll: true });
}

function mark(indices: number[], erase: boolean) {
  const marks = board.sketch!;
  for (const index of indices) {
    if (erase) marks.delete(index);
    else if (marks.size < 512) marks.add(index);
  }
  place.disabled = !marks.size;
  place.textContent = marks.size ? `Place ${marks.size} ${marks.size === 1 ? "cell" : "cells"}` : "Place sketch";
  sketchTip.textContent = marks.size === 512 ? "512-cell limit reached. Place the sketch or erase some cells." : sketchInstructions;
}

sketch.onclick = () => {
  if (board.sketch) return endSketch();
  view.setPan(false);
  board.sketch = new Set();
  sketch.setAttribute("aria-pressed", "true");
  document.body.classList.add("sketching");
  tray.hidden = true;
  draft.hidden = false;
  mark([], false);
  draw(canvas, board, "all");
  canvas.focus({ preventScroll: true });
};
place.onclick = () => {
  if (!online || !board.sketch?.size) return;
  if (send({ type: "placeCells", indices: [...board.sketch] })) endSketch();
};
document.querySelector<HTMLButtonElement>("#cancel")!.onclick = endSketch;

function flush() {
  if (!pending.size) return;
  nextSend = performance.now() + 50;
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

// Take one step per cell along the longer axis so fast strokes leave no gaps.
function paintTo(to: { x: number; y: number }) {
  const from = board.cursor ?? to;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  const first = pending.size === 0;
  const stroke: number[] | undefined = board.sketch ? [] : undefined;
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(from.x + dx * i / steps);
    const y = Math.round(from.y + dy * i / steps);
    const index = y * board.width + x;
    if (stroke) stroke.push(index);
    else pending.add(index);
  }
  if (stroke) {
    mark(stroke, erasing);
    return stroke;
  }
  // Send the first point immediately, then batch the rest of a continuous stroke.
  if (!first) return;
  const wait = nextSend - performance.now();
  if (wait > 0) setTimeout(flush, wait);
  else flush();
}

function move(event: PointerEvent) {
  if (!online || !event.isPrimary || (pointer !== undefined && event.pointerId !== pointer)) return;
  const to = view.point(event);
  if (to?.x === board.cursor?.x && to?.y === board.cursor?.y) return;
  const changes = to && pointer === event.pointerId ? paintTo(to) : undefined;
  board.cursor = to;
  draw(canvas, board, changes);
}

canvas.onpointerdown = event => {
  if (!online || !event.isPrimary || event.button !== 0 || drag) return;
  const start = view.point(event);
  if (!start) return;
  erasing = !!board.sketch?.has(start.y * board.width + start.x);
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
  const cursor = board.cursor ?? view.centerCell();
  switch (event.key) {
    case "ArrowUp": cursor.y = Math.max(0, cursor.y - 1); break;
    case "ArrowDown": cursor.y = Math.min(board.height - 1, cursor.y + 1); break;
    case "ArrowLeft": cursor.x = Math.max(0, cursor.x - 1); break;
    case "ArrowRight": cursor.x = Math.min(board.width - 1, cursor.x + 1); break;
    case " ": case "Enter": {
      const i = cursor.y * board.width + cursor.x;
      if (board.sketch) {
        mark([i], board.sketch.has(i));
        draw(canvas, board, [i]);
      } else send({ type: "placeCell", ...cursor });
      break;
    }
    default: return;
  }
  event.preventDefault();
  view.reveal((cursor.x + .5) / board.width, (cursor.y + .5) / board.height);
  board.cursor = cursor;
  draw(canvas, board);
};

grid.onclick = () => {
  board.showGrid = !board.showGrid;
  grid.setAttribute("aria-pressed", String(board.showGrid));
  draw(canvas, board, "all");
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
