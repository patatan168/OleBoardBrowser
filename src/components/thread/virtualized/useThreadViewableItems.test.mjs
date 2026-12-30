import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../../scripts/helpers/loadProjectModule.mjs";

test("同じ可視帯は一度だけ通知し、データ変更時は新しい列を渡す", () => {
  const fixture = componentFixture();
  const { useThreadViewableItems } = loadProjectModule(new URL("./useThreadViewableItems.ts", import.meta.url), {
    react: fixture.react,
  });
  const calls = [];
  let checks = 0;
  const receive = (start, end, items) => calls.push([start, end, items]);
  const hasMedia = (item) => {
    checks++;
    return item === "b";
  };
  const render = (items) => useThreadViewableItems(items, receive, hasMedia);
  const data = ["a", "b", "c"];
  const range = { start: 0, end: 2 };
  const first = fixture.render(render, data);
  first.emitViewableItems(range);
  first.emitViewableItems({ ...range });
  const visible = { start: 0, end: 1 };
  assert.equal(first.getMediaRange(range).start, 1);
  assert.equal(first.getMediaRange(visible).end, 1);
  const before = checks;
  first.getMediaRange({ ...range });
  first.getMediaRange({ ...visible });
  assert.equal(checks, before);
  const next = ["b", "a", "c"];
  const second = fixture.render(render, next);
  second.emitViewableItems(range);
  assert.equal(second.getMediaRange(range).start, 0);
  second.emitViewableItems({ start: 0, end: -1 });
  assert.deepEqual(calls, [
    [0, 2, data],
    [0, 2, next],
    [0, -1, next],
  ]);
});
