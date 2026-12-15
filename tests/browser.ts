import { test, expect, type WebSocketRoute } from "@playwright/test";
import type { Action } from "../src/protocol";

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
  const { width, height } = (await canvas.boundingBox())!;
  const sent = socket.waitForEvent("framesent");
  await canvas.click({ position: { x: width * 24.5 / 96, y: height * 12.5 / 54 } });
  expect(JSON.parse(String((await sent).payload))).toEqual({ type: "placeCell", x: 24, y: 12 });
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

  await link!.close();
  await expect(peer.locator("#status")).toHaveText("Reconnecting");
  await expect(peer.getByRole("button", { name: "Block" })).toBeDisabled();
  await expect(page.locator("#status")).toHaveText("1 online");
  const generation = Number(await page.locator("#generation").textContent());
  await block.click();
  await expect.poll(async () => Number(await page.locator("#generation").textContent())).toBeGreaterThan(generation);
  network.resolve();

  await expect(peer.locator("#status")).toHaveText("2 online");
  await expect(peer.getByRole("button", { name: "Block" })).toBeEnabled();
  await expect(peer.locator("#population")).toHaveText(await page.locator("#population").innerText());
  await expect.poll(async () => Number(await peer.locator("#generation").textContent())).toBeGreaterThan(generation);
});

test("dragging a pattern previews locally, cancels outside and drops only once", async ({ page }) => {
  const connection = page.waitForEvent("websocket");
  await page.goto("/");
  const actions: Action[] = [];
  (await connection).on("framesent", ({ payload }) => actions.push(JSON.parse(String(payload))));
  const glider = page.getByRole("button", { name: "Glider" });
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
  const connection = page.waitForEvent("websocket");
  await page.goto("/");
  const painted: number[] = [];
  (await connection).on("framesent", ({ payload }) => {
    const action: Action = JSON.parse(String(payload));
    if (action.type === "placeCells") painted.push(...action.indices);
    if (action.type === "placeCell") painted.push(action.y * 96 + action.x);
  });
  await expect(page.locator("#status")).toHaveText("1 online");
  const rect = (await page.locator("canvas").boundingBox())!;
  const move = (x: number, y: number, steps = 1) => page.mouse.move(
    rect.x + (x + 0.5) * rect.width / 96, rect.y + (y + 0.5) * rect.height / 54, { steps },
  );
  await move(5, 5);
  await page.mouse.down();
  await move(15, 15);
  await move(80, 15, 45);
  await expect.poll(() => painted.length).toBe(76);
  await page.mouse.up();
  await move(90, 25);
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await expect.poll(() => painted.length).toBe(77);
  expect(painted.slice(0, 76)).toEqual(Array.from({ length: 76 }, (_, i) => 5 + i + 96 * Math.min(5 + i, 15)));
  await expect(page.locator("#status")).toHaveText("1 online");
});
