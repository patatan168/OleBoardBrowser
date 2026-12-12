import assert from "node:assert/strict";
import test from "node:test";
import { parseBoardResponseLimit, parseBoardSettingValue } from "./boardSetting.ts";

test("SETTING.TXTから名無し名を取得する", () => {
  assert.equal(
    parseBoardSettingValue("BBS_TITLE=テスト板\nBBS_NONAME_NAME= 名無しさん＠テスト \n", "BBS_NONAME_NAME"),
    "名無しさん＠テスト",
  );
});

test("名無し名が未設定または空ならnullを返す", () => {
  assert.equal(parseBoardSettingValue("BBS_TITLE=テスト板\n", "BBS_NONAME_NAME"), null);
  assert.equal(parseBoardSettingValue("BBS_NONAME_NAME=   \n", "BBS_NONAME_NAME"), null);
});

test("板固有の最大レス数が明示されている場合だけ取得する", () => {
  assert.equal(parseBoardResponseLimit("BBS_RES_MAX=3999\n"), 3999);
  assert.equal(parseBoardResponseLimit("BBS_RES_MAX=0\n"), null);
  assert.equal(parseBoardResponseLimit("BBS_RES_MAX=未設定\n"), null);
  assert.equal(parseBoardResponseLimit("BBS_TITLE=テスト板\n"), null);
});
