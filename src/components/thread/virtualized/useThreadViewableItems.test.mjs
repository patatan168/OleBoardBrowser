import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../../scripts/helpers/loadProjectModule.mjs";

test("範囲が同じ間は二重通知を省き、キーの生成規則が変われば現在のキーを通知する", () => {
  const fixture = componentFixture();
  const { useThreadViewableItems } = loadProjectModule(new URL("./useThreadViewableItems.ts", import.meta.url), {
    react: fixture.react,
  });
  const keys = [];
  const data = ["a", "b", "c"];
  const receive = ({ viewableItems }) => keys.push(Array.from(viewableItems, (item) => item.key));
  const hasMedia = (item) => item === "b";
  const render = (keyFor) => useThreadViewableItems(data, keyFor, receive, hasMedia);
  const range = { start: 0, end: 2 };
  const first = fixture.render(render, (item) => item);
  first.emitViewableItems(range);
  first.emitViewableItems({ ...range });
  assert.equal(first.getMediaRange(range).start, 1);
  assert.equal(first.getMediaRange(range).end, 1);
  fixture.render(render, (item) => item.toUpperCase()).emitViewableItems(range);
  assert.deepEqual(keys, [
    ["a", "b", "c"],
    ["A", "B", "C"],
  ]);
});
