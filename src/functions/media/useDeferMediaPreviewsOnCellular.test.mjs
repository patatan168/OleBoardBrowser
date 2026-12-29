/** 回線通知・復帰・非同期照会の順序を制御して取得保留を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture(OS = "android") {
  const f = componentFixture();
  const checks = [];
  const network = new Set();
  const app = new Set();
  const listen = (listeners, fn) => {
    listeners.add(fn);
    return { remove: () => listeners.delete(fn) };
  };
  const { useDeferMediaPreviewsOnCellular } = loadProjectModule(
    new URL("./useDeferMediaPreviewsOnCellular.ts", import.meta.url),
    {
      react: f.react,
      "react-native": {
        Platform: { OS },
        AppState: { currentState: "active", addEventListener: (_, fn) => listen(app, fn) },
      },
      "expo-network": {
        addNetworkStateListener: (fn) => listen(network, fn),
        getNetworkStateAsync: () => new Promise((resolve, reject) => checks.push({ resolve, reject })),
      },
    },
  );
  const read = ({ enabled, simulate }) => useDeferMediaPreviewsOnCellular(enabled, simulate);
  return {
    checks,
    network,
    app,
    render: (enabled = true, simulate = false) => f.render(read, { enabled, simulate }),
    unmount: () => f.render(() => null, {}),
  };
}

test("復帰中の携帯回線通知とWi-Fi照会が競合したら再確認を一度に制限する", async () => {
  const { checks, network, app, render } = fixture();
  assert.equal(render(), true);
  const [notify] = network;
  const [change] = app;
  change("active");
  assert.equal(checks.length, 1);
  for (const i of [0, 1]) {
    notify({ type: "CELLULAR" });
    checks[i].resolve({ type: "WIFI" });
    await setImmediate();
    assert.equal(render(), true);
  }
  assert.equal(checks.length, 2);
  notify({ type: "WIFI" });
  assert.equal(render(), false);
  change("background");
  assert.equal(render(), true);
  change("active");
  change("background");
  change("active");
  checks[2].resolve({ type: "WIFI" });
  checks[3].reject(new Error("offline"));
  await setImmediate();
  assert.equal(render(), true);
  notify({ type: "WIFI" });
  assert.equal(render(), false);
});

test("無効・疑似回線・破棄後は購読を残さず以前の通知も無視する", async () => {
  const { checks, network, app, render, unmount } = fixture();
  assert.equal(render(false), false);
  assert.equal(render(true, true), true);
  assert.equal(checks.length + network.size + app.size, 0);
  render();
  const [notify] = network;
  const [change] = app;
  render(false);
  assert.equal(network.size + app.size, 0);
  render();
  notify({ type: "WIFI" });
  change("active");
  checks[0].resolve({ type: "WIFI" });
  await setImmediate();
  assert.equal(render(), true);
  assert.equal(checks.length, 2);
  unmount();
  assert.equal(network.size + app.size, 0);
});

test("Webの初回照会で新しい携帯回線通知を上書きしない", async () => {
  const { checks, network, app, render } = fixture("web");
  assert.equal(render(), false);
  assert.equal(app.size, 0);
  const [notify] = network;
  notify({ type: "CELLULAR" });
  checks[0].resolve({ type: "WIFI" });
  await setImmediate();
  assert.equal(render(), true);
});
