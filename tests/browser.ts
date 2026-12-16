import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import config from "../config.json" with { type: "json" };
import { clearGrid, createWorld, placeCell, tick } from "../shared/game";
import { frameEncoder, type Action } from "../shared/protocol";

async function openBoard(page: Page, world = createWorld(96, 54)) {
  const frame = frameEncoder(world);
  const actions: Action[] = [];
  let link: WebSocketRoute;
  await page.routeWebSocket("**/ws", route => {
    link = route;
    route.onMessage(data => actions.push(JSON.parse(String(data))));
    route.send(JSON.stringify({ type: "welcome", width: world.width, height: world.height, color: 0xff0000 }));
    route.send(JSON.stringify({ type: "presence", players: 1 }));
    route.send(Buffer.from(frame(0, true)));
  });
  await page.goto("/");
  await expect(page.locator("#status")).toHaveText("1 online");
  return { actions, link: link!, frame };
}

test("invalid notices are ignored without interrupting the connection", async ({ page }) => {
  const { link } = await openBoard(page);
  link.send("{");
  link.send("null");
  link.send(JSON.stringify({ type: "presence", players: 2 }));
  await expect(page.locator("#status")).toHaveText("2 online");
  expect(await page.pageErrors()).toEqual([]);
});

test("incremental drawing clears deaths and waits for a snapshot after a gap", async ({ page }) => {
  const world = createWorld(8, 8);
  for (const x of [0, 1]) for (const y of [0, 1]) placeCell(world, x, y, 0xff0000);
  const { link, actions, frame } = await openBoard(page, world);
  const population = page.locator("#population");
  const block = page.getByRole("button", { name: "Block" });
  const pixel = (x: number, y: number) => page.evaluate(([x, y]) => {
    const canvas = document.querySelector("canvas")!;
    const ctx = canvas.getContext("2d")!;
    return [...ctx.getImageData((x + 0.5) * canvas.width / 8, (y + 0.5) * canvas.height / 8, 1, 1).data];
  }, [x, y]);
  await expect(population).toHaveText("4");
  world.changed.length = 0;
  placeCell(world, 5, 5, 0x00ff00);
  link!.send(Buffer.from(frame(1)));
  await expect(population).toHaveText("5");
  expect(await pixel(5, 5)).toEqual([0, 255, 0, 255]);
  tick(world);
  link!.send(Buffer.from(frame(2)));
  await expect(population).toHaveText("4");
  expect(await pixel(5, 5)).toEqual([0, 0, 0, 0]);

  // Lose update 3, then deliver two more deltas while the server is answering.
  world.changed.length = 0;
  placeCell(world, 0, 0, 0);
  tick(world);
  link!.send(Buffer.from(frame(4)));
  await expect(block).toBeDisabled();
  tick(world);
  link!.send(Buffer.from(frame(5)));
  await expect.poll(() => actions).toEqual([{ type: "resync" }]);
  expect(await pixel(0, 0)).toEqual([255, 0, 0, 255]);
  link!.send(Buffer.from(frame(5, true)));
  await expect(block).toBeEnabled();
  expect(await pixel(0, 0)).toEqual([0, 0, 0, 255]);
  world.changed.length = 0;
  placeCell(world, 0, 0, 0x123456);
  link!.send(Buffer.from(frame(6)));
  await expect.poll(() => pixel(0, 0)).toEqual([18, 52, 86, 255]);
  expect(actions).toHaveLength(1);
});

test("first move launches a Glider and the chart samples once per generation", async ({ page }) => {
  const world = createWorld(96, 54);
  const { actions, link, frame } = await openBoard(page, world);
  await page.locator("#launch").click();
  await expect.poll(() => actions.length).toBe(1);
  const action = actions[0];
  if (action.type !== "placeCells") throw new Error("Expected a pattern");
  expect(action.indices).toHaveLength(5);
  for (const i of action.indices) placeCell(world, i % 96, Math.floor(i / 96), 0xff0000);
  link.send(Buffer.from(frame(1)));
  await expect(page.locator("#intro")).toBeHidden();
  await expect(page.locator("#locator")).toBeVisible();
  await expect(page.locator("#history")).toBeHidden();
  tick(world);
  link.send(Buffer.from(frame(2)));
  await expect(page.locator("#history")).toHaveAccessibleName("Last 2 generations · Low 5 · High 5");
});

test("clear grid requires confirmation and preserves an unplaced sketch", async ({ page }) => {
  const world = createWorld(96, 54);
  placeCell(world, 0, 0, 1);
  const { actions, link, frame } = await openBoard(page, world);
  const clear = page.getByRole("button", { name: "Clear grid" });
  const dialog = page.getByRole("dialog", { name: "Clear the shared grid?" });
  await page.locator("#sketch").click();
  await page.locator("canvas").press("Space");
  await clear.click();
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await cancel.click();
  await clear.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(actions).toHaveLength(0);
  await clear.click();
  await dialog.getByRole("button", { name: "Clear for everyone" }).click();
  await expect.poll(() => actions).toEqual([{ type: "clearGrid" }]);
  await expect(page.locator("#population")).toHaveText("1");
  clearGrid(world);
  link.send(Buffer.from(frame(1, true)));
  await expect(page.locator("#population")).toHaveText("0");
  await expect(clear).toBeDisabled();
  await expect(page.locator("#place")).toHaveText("Place 1 cell");
});

test("a private sketch survives missed frames and commits only on request", async ({ page }) => {
  const { actions, link, frame } = await openBoard(page);
  await page.locator("#sketch").click();
  await expect(page.locator("#patterns")).toBeHidden();
  const canvas = page.locator("canvas");
  for (const key of ["Space", "ArrowRight", "Space", "ArrowRight", "Space", "Space"]) await canvas.press(key);
  const place = page.locator("#place");
  await expect(place).toHaveText("Place 2 cells");
  expect(actions).toHaveLength(0);
  link.send(Buffer.from(frame(2)));
  await expect(place).toBeDisabled();
  await expect.poll(() => actions).toEqual([{ type: "resync" }]);
  link.send(Buffer.from(frame(2, true)));
  await expect(place).toBeEnabled();
  await place.click();
  await expect.poll(() => actions[1]).toEqual({ type: "placeCells", indices: [2640, 2641] });
  await expect(page.locator("#draft")).toBeHidden();
  await page.locator("#sketch").click();
  await canvas.press("Space");
  await canvas.press("Escape");
  await expect(page.locator("#patterns")).toBeVisible();
  expect(actions).toHaveLength(2);
});

test("zoom and pan keep pointer placement aligned and panning never paints", async ({ page }) => {
  const { actions } = await openBoard(page);
  await page.locator("#in").click();
  await expect(page.locator("#fit")).toHaveText("200%");
  const viewport = page.locator("#viewport");
  const rect = (await viewport.boundingBox())!;
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.locator("#pan").click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + rect.width / 4, y, { steps: 3 });
  await page.mouse.up();
  expect(actions).toHaveLength(0);
  await page.locator("#pan").click();
  await page.mouse.click(x + rect.width / 96, y + rect.height / 54);
  await expect.poll(() => actions).toEqual([{ type: "placeCell", x: 36, y: 27 }]);
  await page.locator("#fit").click();
  await expect(page.locator("#pan")).toBeDisabled();
  await expect(page.locator("#fit")).toHaveText("100%");
});

test("controls and grid coordinates work after resizing", async ({ page }) => {
  const connection = page.waitForEvent("websocket");
  await page.goto("/");
  const socket = await connection;
  await expect(page.locator("#status")).toHaveText("1 online");
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByText("Got it").click();
  const grid = page.getByRole("button", { name: "Show grid lines" });
  await grid.click();
  await expect(grid).toHaveAttribute("aria-pressed", "false");

  await page.setViewportSize({ width: 390, height: 844 });
  const canvas = page.locator("canvas");
  const rect = (await canvas.boundingBox())!;
  const x = Math.floor(rect.x + rect.width / 4);
  const y = Math.floor(rect.y + rect.height / 4);
  const sent = socket.waitForEvent("framesent");
  await page.mouse.click(x, y);
  expect(JSON.parse(String((await sent).payload))).toEqual({
    type: "placeCell",
    x: Math.floor((x - rect.x) * config.width / rect.width),
    y: Math.floor((y - rect.y) * config.height / rect.height),
  });
  await expect(page.locator("#intro")).toBeHidden();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
});

test("two tabs synchronize and recover after losing a connection", async ({ page, context }) => {
  const peer = await context.newPage();
  let link: WebSocketRoute | undefined;
  const network = Promise.withResolvers<void>();
  await peer.routeWebSocket("**/ws", async route => {
    if (link) await network.promise;
    link = route;
    route.connectToServer();
  });
  await page.goto("/");
  await peer.goto("/");
  await expect(peer.locator("#status")).toHaveText("2 online");
  const block = page.getByRole("button", { name: "Block" });
  await block.click();
  await expect(peer.locator("#population")).not.toHaveText("0");
  await expect(peer.locator("#intro")).toBeHidden();

  await peer.locator("#sketch").click();
  await peer.locator("canvas").press("Space");
  const place = peer.getByRole("button", { name: "Place 1 cell" });
  await expect(place).toBeEnabled();
  await link!.close();
  await expect(peer.locator("#status")).toHaveText("Reconnecting");
  await expect(place).toBeDisabled();
  await expect(page.locator("#status")).toHaveText("1 online");
  const generation = Number(await page.locator("#generation").textContent());
  await block.click();
  await expect.poll(async () => Number(await page.locator("#generation").textContent())).toBeGreaterThan(generation);
  network.resolve();

  await expect(peer.locator("#status")).toHaveText("2 online");
  await expect(place).toBeEnabled();
  await peer.locator("#cancel").click();
  await expect(peer.getByRole("button", { name: "Block" })).toBeEnabled();
  await expect(peer.locator("#population")).toHaveText(await page.locator("#population").innerText());
  await expect.poll(async () => Number(await peer.locator("#generation").textContent())).toBeGreaterThan(generation);
});

test("dragging a pattern previews locally, cancels outside and drops only once", async ({ page }) => {
  const { actions } = await openBoard(page);
  const glider = page.getByRole("button", { name: "Glider", exact: true });
  await expect(glider).toBeEnabled();
  const canvas = page.locator("canvas");
  const rect = (await canvas.boundingBox())!;
  const drag = async () => {
    await glider.hover();
    await page.mouse.down();
    await page.mouse.move(rect.x + 2, rect.y + 2, { steps: 4 });
  };
  await drag();
  await expect(glider).toHaveClass(/dragging/);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await drag();
  await page.mouse.move(rect.x, rect.y - 10);
  await page.mouse.up();
  await drag();
  expect(actions).toHaveLength(0);
  await page.mouse.up();
  await glider.click();
  await glider.press("Enter");
  await expect.poll(() => actions).toEqual([
    { type: "placeCells", indices: [1, 98, 192, 193, 194] },
    { type: "placePattern", name: "Glider" },
    { type: "placePattern", name: "Glider" },
  ]);
});

test("a fast diagonal and a continuous drag paint every cell until release", async ({ page }) => {
  const { actions } = await openBoard(page);
  const painted = () => actions.flatMap(action => {
    if (action.type === "placeCells") return action.indices;
    if (action.type === "placeCell") return [action.y * 96 + action.x];
    return [];
  });
  const rect = (await page.locator("canvas").boundingBox())!;
  const move = (x: number, y: number, steps = 1) => page.mouse.move(
    rect.x + (x + 0.5) * rect.width / 96, rect.y + (y + 0.5) * rect.height / 54, { steps },
  );
  await move(5, 5);
  await page.mouse.down();
  await move(15, 15);
  await move(80, 15, 45);
  await expect.poll(painted).toHaveLength(76);
  await page.mouse.up();
  await move(90, 25);
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect.poll(painted).toHaveLength(77);
  expect(painted().slice(0, 76)).toEqual(Array.from({ length: 76 }, (_, i) => 5 + i + 96 * Math.min(5 + i, 15)));
  await expect(page.locator("#status")).toHaveText("1 online");
});
