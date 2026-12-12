/** 3種類の設定が実際に読込保護へ接続され、失敗・復旧時の画面通知を共有することを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as confirmed from "../../functions/common/confirmedSettingsQueue.ts";
import * as snapshot from "../../functions/common/snapshotSettingsQueue.ts";

function fixture() {
  let fail = true;
  const writes = [],
    effects = [],
    errors = [];
  const bind = (label) => ({
    load: async () => {
      if (fail) throw Error("storage");
      return label === "upload" ? "upload-saved" : [`${label}-saved`];
    },
    save: async (v, expected) => {
      writes.push([label, v, expected]);
      return v;
    },
  });
  const upload = bind("upload"),
    ng = bind("ng"),
    aliases = bind("aliases");
  const { useHomeStoredSettings: createSettings } = loadTypeScriptModule(
    new URL("./useHomeStoredSettings.ts", import.meta.url),
    {
      react: {
        useState: (v) => [typeof v === "function" ? v() : v, () => {}],
        useEffect: (fn) => effects.push(fn),
        useCallback: (fn) => fn,
      },
      "@/functions/common/confirmedSettingsQueue": confirmed,
      "@/functions/common/snapshotSettingsQueue": snapshot,
      "@/functions/upload/uploadSettings": {
        DEFAULT_UPLOAD_SETTINGS: "default",
        loadUploadSettings: upload.load,
        saveUploadSettings: upload.save,
      },
      "@/functions/ng/ngRuleStorage": { loadNgRules: ng.load, saveNgRules: ng.save },
      "@/functions/thread/responseAliasStorage": {
        loadResponseAliases: aliases.load,
        saveResponseAliases: aliases.save,
      },
    },
  );
  const api = createSettings((summary, detail) => errors.push([summary, detail]));
  effects.forEach((fn) => {
    fn();
  });
  return {
    api,
    writes,
    errors,
    recover: () => {
      fail = false;
    },
  };
}
test("アップロード・NG・名前付けの読込失敗で通知し、空の初期値の保存を止める", async () => {
  const f = fixture();
  for (const [name, queue, update] of [
    ["upload", "uploadSettingsQueue", "updateUploadSettings"],
    ["ng", "ngRulesQueue", "updateNgRules"],
    ["aliases", "responseAliasesQueue", "updateResponseAliases"],
  ]) {
    await assert.rejects(f.api[update](name === "upload" ? "edited-default" : [], []), /保存していません/);
    assert.notDeepEqual(f.api[queue].getCurrent(), name === "upload" ? "upload-saved" : [`${name}-saved`]);
  }
  assert.equal(f.errors.length, 3);
  assert.deepEqual(f.writes, []);
  f.recover();
  for (const [name, queue, update] of [
    ["upload", "uploadSettingsQueue", "updateUploadSettings"],
    ["ng", "ngRulesQueue", "updateNgRules"],
    ["aliases", "responseAliasesQueue", "updateResponseAliases"],
  ]) {
    await assert.rejects(f.api[update](name === "upload" ? "edited-default" : [], []), /もう一度/);
    const actual = await f.api[queue].getLoaded();
    assert.deepEqual(actual, name === "upload" ? "upload-saved" : [`${name}-saved`]);
    await f.api[update](name === "upload" ? "upload-edited" : [`${name}-edited`], actual);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(f.writes)), [
    ["upload", "upload-edited", null],
    ["ng", ["ng-edited"], ["ng-saved"]],
    ["aliases", ["aliases-edited"], ["aliases-saved"]],
  ]);
});
