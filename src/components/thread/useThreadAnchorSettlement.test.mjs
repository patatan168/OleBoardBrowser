/** アンカーの再適用と中断通知を、実際のフレーム予約と同じ順に検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as anchorSettlement from "../../functions/thread/scrollAnchorSettlement.ts";

function fixture() {
  const { react, render } = componentFixture();
  const frames = new Map();
  const settled = [];
  const interrupted = [];
  const applied = [];
  let sequence = 0;
  const { useThreadAnchorSettlement } = loadTypeScriptModule(
    new URL("./useThreadAnchorSettlement.ts", import.meta.url),
    {
      react: { ...react, useLayoutEffect: react.useEffect },
      "@/functions/thread/scrollAnchorSettlement": anchorSettlement,
    },
    {
      requestAnimationFrame: (check) => {
        frames.set(++sequence, check);
        return sequence;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  );
  const observation = {
    actualOffset: 40,
    correctionPending: false,
    expectedOffset: 200,
    nativeObservationFresh: true,
    nativeScrollRevision: 1,
    targetLayoutReady: true,
    viewportReady: true,
  };
  const anchorRequestRef = { current: { id: 1, canSettle: true, canExpire: true, suspendOnUserScroll: true } };
  const runtime = render(useThreadAnchorSettlement, {
    anchorRequestRef,
    applyOffset: (offset) => applied.push(offset),
    observe: () => ({ targetOffset: 240, observation }),
    onAnchorSettled: (id) => settled.push(id),
    onAnchorInterrupted: (id, reason) => interrupted.push([id, reason]),
  });
  return {
    runtime,
    observation,
    applied,
    settled,
    interrupted,
    anchorRequestRef,
    frameCount: () => frames.size,
    advanceFrame() {
      const [id, check] = frames.entries().next().value;
      frames.delete(id);
      check();
    },
  };
}

test("到達命令後に実座標が3フレーム一致してから完了し、再計測でも同じ要求を二重通知しない", () => {
  const f = fixture();
  f.runtime.scheduleAnchorSettlement();
  f.runtime.scheduleAnchorSettlement();
  assert.equal(f.frameCount(), 1);

  f.advanceFrame();
  assert.deepEqual(f.applied, [240]);
  assert.deepEqual(f.settled, []);
  f.observation.actualOffset = 200;
  f.observation.nativeScrollRevision++;
  f.advanceFrame();
  f.advanceFrame();
  assert.deepEqual(f.settled, []);
  f.advanceFrame();
  assert.deepEqual(f.settled, [1]);
  assert.equal(f.frameCount(), 0);

  f.runtime.invalidateAnchorSettlement();
  for (let frame = 0; frame < 3; frame++) f.advanceFrame();
  assert.deepEqual(f.settled, [1]);
});

test("利用者のスクロールは再適用を止め、新しい要求に中断を持ち越さない", () => {
  const f = fixture();
  f.runtime.scheduleAnchorSettlement();
  f.runtime.suspendAnchorOnUserScroll();
  f.runtime.suspendAnchorOnUserScroll();
  assert.equal(f.frameCount(), 0);
  assert.deepEqual(f.interrupted, [[1, "user"]]);
  assert.equal(f.runtime.checkAnchorSettlement(), false);
  assert.deepEqual(f.applied, []);

  f.anchorRequestRef.current = { ...f.anchorRequestRef.current, id: 2 };
  assert.equal(f.runtime.checkAnchorSettlement(), true);
  assert.deepEqual(f.applied, [240]);
  f.runtime.scheduleAnchorSettlement();
  f.runtime.interruptAnchorRequest();
  assert.equal(f.frameCount(), 0);
  assert.deepEqual(f.interrupted, [[1, "user"]]);
});
