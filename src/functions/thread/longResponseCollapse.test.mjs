import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as historySwipe from "../settings/historySwipe.ts";
import { getCollapsedResponseBody } from "./longResponseCollapse.ts";
import * as responseAnchor from "./responseAnchor.ts";

test("長文だけ先頭を残し、サロゲートペアを分断しない", () => {
  assert.equal(getCollapsedResponseBody("あ".repeat(100), 100), null);
  assert.equal(getCollapsedResponseBody(`${"あ".repeat(100)}続き`, 100), `${"あ".repeat(100)}…`);
  assert.equal(getCollapsedResponseBody("😀".repeat(101), 100), `${"😀".repeat(100)}…`);
});

test("保存された長文省略設定を範囲内へ正規化する", () => {
  const { normalizeInteractionSettings } = loadTypeScriptModule(
    new URL("../settings/interactionSettings.ts", import.meta.url),
    {
      "@react-native-async-storage/async-storage": { getItem: async () => null, setItem: async () => {} },
      "@/functions/thread/responseAnchor": responseAnchor,
      "@/functions/settings/historySwipe": historySwipe,
      "@/functions/thread/responseActionFlick": {
        DEFAULT_RESPONSE_ACTION_FLICK_MAPPING: {},
        normalizeResponseActionFlickMapping: () => ({}),
      },
      "@/functions/thread/threadInteractionTiming": {
        DEFAULT_THREAD_ACTION_LONG_PRESS_DELAY_MS: 500,
        MAX_THREAD_ACTION_LONG_PRESS_DELAY_MS: 1000,
        MIN_THREAD_ACTION_LONG_PRESS_DELAY_MS: 100,
        THREAD_ACTION_LONG_PRESS_DELAY_STEP_MS: 100,
      },
      "@/functions/thread/threadLayoutTracePolicy": { shouldEnableThreadLayoutTrace: () => false },
    },
  );
  assert.equal(normalizeInteractionSettings({}).longResponseCollapseEnabled, false);
  assert.equal(
    normalizeInteractionSettings({ longResponseCollapseEnabled: true, longResponseThreshold: 50 })
      .longResponseThreshold,
    100,
  );
  assert.equal(normalizeInteractionSettings({ longResponseThreshold: 1000 }).longResponseThreshold, 900);
  assert.equal(normalizeInteractionSettings({ longResponseThreshold: 349 }).longResponseThreshold, 349);
});
