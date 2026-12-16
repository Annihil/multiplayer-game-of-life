import { placeCell, type World } from "../shared/game";
import { patterns, placePattern } from "../shared/patterns";
import type { Action, Notice } from "../shared/protocol";

export function parseAction(message: unknown, { width, height }: World): Action | undefined {
  if (typeof message !== "string") return;
  let action;
  try {
    action = JSON.parse(message);
  } catch {
    return;
  }
  if (action?.type === "resync" || action?.type === "clearGrid") return action;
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

type Edit = Exclude<Action, { type: "resync" | "clearGrid" }>;

export function applyEdit(world: World, action: Edit, color: number): Notice | undefined {
  world.changed.length = 0;
  switch (action.type) {
    case "placeCell":
      placeCell(world, action.x, action.y, color);
      break;
    case "placeCells":
      for (const i of action.indices) placeCell(world, i % world.width, Math.floor(i / world.width), color);
      break;
    case "placePattern":
      const indices = placePattern(world, action.name, color);
      return { type: "placed", name: action.name, indices };
  }
}
