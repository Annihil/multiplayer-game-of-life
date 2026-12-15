import { test, expect, type WebSocketRoute } from "@playwright/test";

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
