/** NGと名前付けの編集保存・バックアップ復元の競合を、保存APIを通して検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const boardUrl = "https://example.test/board";
const ngRules = loadProjectModule(new URL("../ng/ngRules.ts", import.meta.url));
const specs = [
  {
    label: "NG",
    file: "../ng/ngRuleStorage.ts",
    load: "loadNgRules",
    save: "saveNgRules",
    makeRule: (_api, pattern) =>
      ngRules.createNgRule({
        boardUrl,
        field: "body",
        pattern,
        patternKind: "text",
        scope: "board",
        displayMode: "hide",
        chain: false,
      }),
  },
  {
    label: "名前付け",
    file: "../thread/responseAliasStorage.ts",
    load: "loadResponseAliases",
    save: "saveResponseAliases",
    makeRule: (api, pattern) =>
      api.createResponseAliasRule({ boardUrl, kind: "id", pattern, patternKind: "exact", name: pattern }),
  },
];

/** 旧配列の保存値から開始し、書込が確定する順序だけをテストで制御する。 */
function fixture(spec) {
  let stored = null;
  let nextWrite = null;
  const api = loadProjectModule(new URL(spec.file, import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => stored,
      setItem: async (_key, next) => {
        const pause = nextWrite;
        nextWrite = null;
        if (pause) await pause;
        stored = next;
      },
    },
  });
  const old = spec.makeRule(api, "previous");
  stored = JSON.stringify([old]);
  return {
    old,
    load: api[spec.load],
    save: api[spec.save],
    makeRule: (pattern) => spec.makeRule(api, pattern),
    replaceRaw: (value) => {
      stored = value;
    },
    readRaw: () => stored,
    pauseWrite: (promise) => {
      nextWrite = promise;
    },
  };
}

for (const spec of specs) {
  test(`${spec.label}の復元が先に始まった場合は、同じ保存キューで照合して古い編集を拒否する`, async () => {
    const f = fixture(spec);
    const shown = await f.load();
    const restored = f.makeRule("restored");
    const staleEdit = f.makeRule("stale");
    const gate = Promise.withResolvers();
    f.pauseWrite(gate.promise);
    const restore = f.save([restored]);
    const save = assert.rejects(f.save([...shown, staleEdit], shown), /設定が変更されています/u);
    const observed = f.load();
    gate.resolve();
    await Promise.all([restore, save]);
    assert.deepEqual(
      Array.from(await observed, ({ pattern }) => pattern),
      ["restored"],
    );
    const refreshed = await f.load();
    await f.save([...refreshed, staleEdit], refreshed);
    assert.deepEqual(
      Array.from(await f.load(), ({ pattern }) => pattern),
      ["restored", "stale"],
    );
  });

  test(`${spec.label}の保存領域が破損した場合は、表示中の空一覧から上書きしない`, async () => {
    const f = fixture(spec);
    f.replaceRaw("");
    await assert.rejects(f.save([f.old], []), /保存データを読み込めません/u);
    assert.equal(f.readRaw(), "");
  });
}
