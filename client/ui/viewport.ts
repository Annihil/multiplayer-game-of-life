import { draw, type Board } from "./render";

// Only the camera moves. Pointer coordinates stay relative to the entire canvas.
export function setupViewport(canvas: HTMLCanvasElement, board: Board) {
  const viewport = document.querySelector<HTMLElement>("#viewport")!;
  const surface = document.querySelector<HTMLElement>("#surface")!;
  const locator = document.querySelector<HTMLElement>("#locator")!;
  const pan = document.querySelector<HTMLButtonElement>("#pan")!;
  const fit = document.querySelector<HTMLButtonElement>("#fit")!;
  const plus = document.querySelector<HTMLButtonElement>("#in")!;
  const minus = document.querySelector<HTMLButtonElement>("#out")!;
  let zoom = 1;
  let target: { x: number; y: number } | undefined;
  const focus = { x: 0.5, y: 0.5 };

  function center(x: number, y: number) {
    viewport.scrollLeft = x * surface.clientWidth - viewport.clientWidth / 2;
    viewport.scrollTop = y * surface.clientHeight - viewport.clientHeight / 2;
    rememberCenter();
  }

  function rememberCenter() {
    focus.x = (viewport.scrollLeft + viewport.clientWidth / 2) / surface.clientWidth;
    focus.y = (viewport.scrollTop + viewport.clientHeight / 2) / surface.clientHeight;
  }

  function setZoom(level: number) {
    const anchor = level > zoom && target ? target : focus;
    zoom = level;
    fit.textContent = zoom * 100 + "%";
    surface.style.width = surface.style.height = fit.textContent;
    minus.disabled = pan.disabled = zoom === 1;
    pan.title = pan.disabled ? "Zoom in to pan" : "Drag to pan";
    plus.disabled = zoom === 4;
    if (pan.disabled) setPan(false);
    center(anchor.x, anchor.y);
  }

  function setPan(active: boolean) {
    viewport.classList.toggle("panning", active);
    pan.setAttribute("aria-pressed", String(active));
  }

  fit.onclick = () => setZoom(1);
  plus.onclick = () => setZoom(zoom + 1);
  minus.onclick = () => setZoom(zoom - 1);
  pan.onclick = () => setPan(!viewport.classList.contains("panning"));
  viewport.onpointerdown = event => {
    if (!viewport.classList.contains("panning") || !event.isPrimary) return;
    target = undefined;
    viewport.setPointerCapture(event.pointerId);
    const x = viewport.scrollLeft + event.clientX;
    const y = viewport.scrollTop + event.clientY;
    viewport.onpointermove = move => {
      if (event.pointerId !== move.pointerId) return;
      viewport.scrollTo(x - move.clientX, y - move.clientY);
      rememberCenter();
    };
  };
  viewport.onlostpointercapture = () => { viewport.onpointermove = null; };

  new ResizeObserver(() => {
    center(focus.x, focus.y);
    // Cap backing-store size on high-DPI phones and large displays.
    const ratio = Math.min(devicePixelRatio, 4096 / canvas.clientWidth, 4096 / canvas.clientHeight);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    draw(canvas, board, "all");
  }).observe(canvas);

  function reveal(x: number, y: number) {
    const left = x * surface.clientWidth - viewport.scrollLeft;
    const top = y * surface.clientHeight - viewport.scrollTop;
    const margin = Math.max(40, surface.clientWidth * .04);
    if (left < margin || left > viewport.clientWidth - margin || top < margin || top > viewport.clientHeight - margin) {
      center(x, y);
    }
  }

  function locate(indices: number[]) {
    const cols = indices.map(i => i % board.width);
    const rows = indices.map(i => Math.floor(i / board.width));
    const x = (Math.min(...cols) + Math.max(...cols) + 1) / (2 * board.width);
    const y = (Math.min(...rows) + Math.max(...rows) + 1) / (2 * board.height);
    target = { x, y };
    reveal(x, y);
    locator.style.left = x * 100 + "%";
    locator.style.top = y * 100 + "%";
    locator.hidden = false;
    for (const animation of locator.getAnimations()) {
      animation.currentTime = 0;
      animation.play();
    }
  }

  function point(event: PointerEvent) {
    const bounds = viewport.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX >= bounds.right ||
        event.clientY < bounds.top || event.clientY >= bounds.bottom) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) * board.width / rect.width);
    const y = Math.floor((event.clientY - rect.top) * board.height / rect.height);
    if (x >= 0 && x < board.width && y >= 0 && y < board.height) return { x, y };
  }

  function centerCell() {
    return { x: Math.floor(focus.x * board.width), y: Math.floor(focus.y * board.height) };
  }

  return { locate, reveal, setPan, point, centerCell };
}
