import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const code = ts.transpileModule(readFileSync(new URL("./boardUpdateSound.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const enabled = { enabled: true, customSound: null };
function setup({
  mode = async () => {},
  resolve = async () => "file://copy.mp3",
  settings = async () => enabled,
} = {}) {
  const players = [];
  const released = [];
  const lifecycle = [];
  const appState = {
    currentState: "active",
    addEventListener: (_name, fn) => {
      lifecycle.push(fn);
      return { remove() {} };
    },
  };
  const modules = {
    "expo-audio": {
      setAudioModeAsync: mode,
      createAudioPlayer() {
        const player = {
          plays: 0,
          removed: 0,
          loop: false,
          currentStatus: { playing: true },
          addListener(_name, fn) {
            player.status = fn;
            return { remove() {} };
          },
          play() {
            player.plays++;
          },
          remove() {
            player.removed++;
          },
        };
        players.push(player);
        return player;
      },
    },
    "react-native": { AppState: appState, Platform: { OS: "android" } },
    "./boardSoundFile": { resolveBoardSoundUri: resolve, releaseBoardSoundUri: (uri) => released.push(uri) },
    "./boardUpdateSoundSettings": { loadBoardUpdateSoundSettings: settings },
    "../../../assets/sounds/board-new-thread.wav": 1,
  };
  const exports = {};
  runInNewContext(code, {
    exports,
    require: (name) => {
      assert.ok(name in modules, name);
      return modules[name];
    },
  });
  return { api: exports, players, released, appState, lifecycle };
}
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

test("OFF・古い更新・バックグラウンドでは通知を再生しない", async () => {
  const off = setup({ settings: async () => ({ ...enabled, enabled: false }) });
  await off.api.notifyNewBoardThreads(() => true);
  assert.equal(off.players.length, 0);
  const stale = setup();
  await stale.api.notifyNewBoardThreads(() => false);
  assert.equal(stale.players.length, 0);
  stale.appState.currentState = "background";
  await stale.api.notifyNewBoardThreads(() => true);
  assert.equal(stale.players.length, 0);
});

test("試聴はOFFでも1回再生し、終了時に解放する。再通知で音を重ねない", async () => {
  const { api, players } = setup();
  await api.playBoardUpdateSound({ ...enabled, enabled: false }, { preview: true });
  assert.equal(players[0].plays, 1);
  assert.equal(players[0].loop, false);
  await api.playBoardUpdateSound(enabled);
  assert.equal(players[0].removed, 1);
  assert.equal(players[1].plays, 1);
  players[1].status({ didJustFinish: true, error: null });
  assert.equal(players[1].removed, 1);
  assert.equal(api.getBoardSoundSnapshot().playing, false);
});

test("音源の準備中に停止した場合、完了後も音を出さずURIを解放する", async () => {
  const pending = deferred();
  const entered = deferred();
  const { api, players, released } = setup({
    resolve: () => {
      entered.resolve();
      return pending.promise;
    },
  });
  const task = api.playBoardUpdateSound({ ...enabled, customSound: { id: "sound-1-2.mp3", name: "test" } });
  await entered.promise;
  api.stopBoardUpdateSound();
  pending.resolve("blob:test");
  await task;
  assert.equal(players.length, 0);
  assert.ok(released.includes("blob:test"));
});

test("音声モードの準備中に板を閉じた場合と、設定読込中にOFFにした場合も再生しない", async () => {
  const pending = deferred();
  const entered = deferred();
  const { api, players } = setup({
    mode: () => {
      entered.resolve();
      return pending.promise;
    },
  });
  let current = true;
  const task = api.playBoardUpdateSound(enabled, { isCurrent: () => current });
  await entered.promise;
  current = false;
  pending.resolve();
  await task;
  assert.equal(players.length, 0);
  const loading = deferred();
  const other = setup({ settings: () => loading.promise });
  const notification = other.api.notifyNewBoardThreads(() => true);
  other.api.stopBoardUpdateSound();
  loading.resolve(enabled);
  await notification;
  assert.equal(other.players.length, 0);
});

test("再生エラーとアプリの背景移行ではプレーヤーを解放する", async () => {
  const { api, players, lifecycle } = setup();
  const cleanup = api.watchBoardUpdateSoundLifecycle();
  await api.playBoardUpdateSound(enabled);
  players[0].status({ error: "unsupported", didJustFinish: false });
  assert.equal(players[0].removed, 1);
  assert.ok(api.getBoardSoundSnapshot().error);
  await api.playBoardUpdateSound(enabled);
  lifecycle[0]("background");
  assert.equal(players[1].removed, 1);
  cleanup();
});

test("試聴だけマナーモードでの再生を許可し、通知は無音設定を尊重する", async () => {
  const modes = [];
  const { api } = setup({
    mode: async (value) => {
      modes.push(value);
    },
  });
  await api.playBoardUpdateSound(enabled, { preview: true });
  await api.notifyNewBoardThreads(() => true);
  assert.equal(modes[0].playsInSilentMode, true);
  assert.equal(modes[1].playsInSilentMode, false);
  assert.equal(modes[1].shouldPlayInBackground, false);
  api.stopBoardUpdateSound();
});

test("マナーモードで再生が抑止されたプレーヤーも解放し、古い停止イベントでは再生中の音を止めない", async () => {
  const { api, players } = setup();
  await api.playBoardUpdateSound(enabled);
  const paused = { isLoaded: true, playing: false, isBuffering: false };
  players[0].status(paused);
  assert.equal(players[0].removed, 0);
  players[0].currentStatus.playing = false;
  players[0].status(paused);
  assert.equal(players[0].removed, 1);
  assert.equal(api.getBoardSoundSnapshot().playing, false);
});
