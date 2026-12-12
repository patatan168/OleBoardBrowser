/** 投稿後の末尾移動も可視帯を優先し、到達後だけ先読みを戻す。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as ranges from "../../functions/thread/virtualizedRenderRange.ts";

/** 再描画しても同じコンポーネントからフックを実行する。 */
function HookHost({ useJump, begin }) {
  return useJump(begin);
}

function fixture() {
  const component = componentFixture();
  const frames = new Map();
  let sequence = 0;
  let begins = 0;
  const hook = loadTypeScriptModule(
    new URL("./useEndpointJumpRender.ts", import.meta.url),
    {
      react: component.react,
      "@/functions/thread/responseEndNavigation": { RESPONSE_END_OFFSET_TOLERANCE: 1 },
      "@/functions/thread/virtualizedRenderRange": ranges,
    },
    {
      requestAnimationFrame: (run) => {
        frames.set(++sequence, run);
        return sequence;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  );
  const begin = () => begins++;
  return {
    ...hook,
    render: () => component.render(HookHost, { useJump: hook.useEndpointJumpRender, begin }),
    get begins() {
      return begins;
    },
    get pendingFrames() {
      return frames.size;
    },
    frame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const run of pending) run();
    },
  };
}

test("投稿・最新ボタン・バー末尾を優先し、復元と更新リカバリーは従来の範囲を使う", () => {
  const f = fixture();
  for (const owner of ["posted-response", "latest-jump", "scrollbar"]) {
    assert.equal(f.isExplicitEndpointJumpOwner(owner), true, owner);
  }
  for (const owner of ["initial-restore", "pull-up-recovery", "refresh-latest"]) {
    assert.equal(f.isExplicitEndpointJumpOwner(owner), false, owner);
  }
});

test("高さの変化で可視帯の優先をリセットせず、中断後の展開予約を残さない", () => {
  const f = fixture();
  f.render().begin(1200);
  assert.equal(f.render().state.phase, 0);
  assert.equal(f.pendingFrames, 0, "到達前に画面外を展開しない");
  f.render().scheduleExpansion();
  f.frame();
  assert.equal(f.render().state.phase, 1);
  f.render().retarget(1250);
  assert.equal(f.render().state.phase, 1);
  assert.equal(f.render().state.targetOffset, 1250);
  assert.equal(f.begins, 1);
  f.render().cancel();
  f.frame();
  assert.equal(f.render().state, null);
  assert.equal(f.pendingFrames, 0);
});
