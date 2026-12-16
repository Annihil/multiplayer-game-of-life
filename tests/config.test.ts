import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorld } from "../server/config";

test("grid configuration accepts both limits and rejects invalid dimensions", async () => {
  const path = join(tmpdir(), `lifegrid-${crypto.randomUUID()}.json`);
  try {
    for (const [width, height] of [[5, 4], [192, 108], [256, 256]]) {
      await Bun.write(path, JSON.stringify({ width, height }));
      expect(loadWorld(path)).toMatchObject({ width, height });
    }
    for (const values of [[4, 8], [8, 3], [10.5, 8], ["96", 54], [96], [257, 256]]) {
      const [width, height] = values;
      await Bun.write(path, JSON.stringify({ width, height }));
      expect(() => loadWorld(path)).toThrow(RangeError);
    }
  } finally {
    await Bun.file(path).delete();
  }
});
