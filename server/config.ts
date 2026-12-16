import { readFileSync } from "node:fs";
import { createWorld } from "../shared/game";

export function loadWorld(path = "config.json") {
  const { width, height } = JSON.parse(readFileSync(path, "utf8")) ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 5 || height < 4) {
    throw new RangeError(`${path} needs integer dimensions of at least 5 columns and 4 rows.`);
  }
  if (width * height > 65536) {
    throw new RangeError(`${path} exceeds the 65,536-cell limit (${width} × ${height}).`);
  }
  return createWorld(width, height);
}
