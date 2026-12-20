/** Webでハンドラーを付け直した場合に、前の登録に対する遅延処理を取り消せるかを検証する。 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const require = createRequire(import.meta.url);
const packageRoot = new URL("./", pathToFileURL(require.resolve("react-native-gesture-handler/package.json")));
const detectorRoot = new URL("lib/module/handlers/gestures/GestureDetector/", packageRoot);

test("Webの再接続では、以前の登録を準備・更新せず最新のハンドラーだけを更新する", () => {
  const queued = [];
  const handlers = new Set();
  const prepared = [];
  const updated = [];
  const noOperation = () => {};
  const dependencies = {
    "../../handlersRegistry": { registerHandler: noOperation, unregisterHandler: noOperation },
    "../../../RNGestureHandlerModule": {
      __esModule: true,
      default: {
        attachGestureHandler: noOperation,
        createGestureHandler: (_name, tag) => handlers.add(tag),
        dropGestureHandler: (tag) => handlers.delete(tag),
        configureRelations: noOperation,
        setGestureHandlerConfig: (tag) => {
          assert.ok(handlers.has(tag), `No handler for tag ${tag}`);
          updated.push(tag);
        },
      },
    },
    "../../utils": { filterConfig: (config) => config, scheduleFlushOperations: noOperation },
    "../../../ActionType": { ActionType: {} },
    "react-native": { Platform: { OS: "web" } },
    "../../../ghQueueMicrotask": { ghQueueMicrotask: (callback) => queued.push(callback) },
    "./utils": { extractGestureRelations: noOperation, checkGestureCallbacksForWorklets: noOperation },
    "../../../mountRegistry": { MountRegistry: { gestureWillMount: noOperation, gestureWillUnmount: noOperation } },
  };
  const { attachHandlers } = loadTypeScriptModule(new URL("attachHandlers.js", detectorRoot), dependencies);
  const { dropHandlers } = loadTypeScriptModule(new URL("dropHandlers.js", detectorRoot), dependencies);
  const preparedGesture = { attachedGestures: [], isMounted: true };

  const attach = (handlerTag, gesturesToAttach = [{ handlerName: "PanGestureHandler", config: {} }]) => {
    attachHandlers({
      preparedGesture,
      gestureConfig: {
        initialize: () => {
          gesturesToAttach[0].handlerTag = handlerTag;
        },
        prepare: () => prepared.push(handlerTag),
      },
      gesturesToAttach,
    });
    return gesturesToAttach;
  };

  attach(1);
  dropHandlers(preparedGesture);
  const gestures = attach(2);
  dropHandlers(preparedGesture);
  attach(3, gestures);
  for (const callback of queued) callback();

  assert.deepEqual(prepared, [3]);
  assert.deepEqual(updated, [3]);
});
