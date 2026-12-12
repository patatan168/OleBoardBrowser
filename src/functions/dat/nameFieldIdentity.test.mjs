import assert from "node:assert/strict";
import test from "node:test";
import { splitDatNameIdentities } from "./nameFieldIdentity.ts";

test("はるひ板のワッチョイと名前欄側IDを分離する", () => {
  assert.deepEqual(
    splitDatNameIdentities("名無しさん@転載禁止 </b>(0)<b> </b>(ﾜｯﾁｮｲ-p riPb-zoBm)<b> </b>(a70e005)<b>"),
    {
      nameField: "名無しさん@転載禁止 </b>(0)<b>",
      nameIndexField: "名無しさん",
      wacchoi: "ﾜｯﾁｮｲ-p riPb-zoBm",
      secondaryId: "a70e005",
      donguri: "",
    },
  );
});

test("はるひ板の転載禁止表示は索引だけから除き、固定名部分は残す", () => {
  assert.equal(splitDatNameIdentities("名無しさん@転載禁止 </b>(H)<b>").nameIndexField, "名無しさん");
  assert.equal(splitDatNameIdentities("はるひ ★@転載禁止 </b>(新規d)<b>").nameIndexField, "はるひ ★");
});

test("従来形式の末尾ワッチョイを引き続き分離する", () => {
  assert.deepEqual(splitDatNameIdentities("名無しさん </b>(ﾜｯﾁｮｲ 83b5-38a9)<b>"), {
    nameField: "名無しさん",
    nameIndexField: "名無しさん",
    wacchoi: "ﾜｯﾁｮｲ 83b5-38a9",
    secondaryId: "",
    donguri: "",
  });
});

test("単一ワッチョイ高速経路でも識別子内外の空白を従来どおり除く", () => {
  assert.deepEqual(splitDatNameIdentities("名無しさん  </b>( ﾜｯﾁｮｲ 83b5-38a9 )<b>"), {
    nameField: "名無しさん",
    nameIndexField: "名無しさん",
    wacchoi: "ﾜｯﾁｮｲ 83b5-38a9",
    secondaryId: "",
    donguri: "",
  });
});

test("識別子のない名前欄は変更しない", () => {
  assert.deepEqual(splitDatNameIdentities("名無しさん"), {
    nameField: "名無しさん",
    nameIndexField: "名無しさん",
    wacchoi: "",
    secondaryId: "",
    donguri: "",
  });
});

test("ぷにぷにの末尾フラグを残して手前のプッチョイを分離する", () => {
  assert.deepEqual(
    splitDatNameIdentities(
      "名無し</b>【レベル:536】<b></b>【総カキコ数:28990】<b> </b> (ﾏｲﾒﾛ 6A3n-UXPq)<b> </b> (O)<b>",
    ),
    {
      nameField: "名無し</b>【レベル:536】<b></b>【総カキコ数:28990】<b> </b> (O)<b>",
      nameIndexField: "名無し",
      wacchoi: "ﾏｲﾒﾛ 6A3n-UXPq",
      secondaryId: "",
      donguri: "",
    },
  );
});

test("5chのどんぐり情報を表示名とワッチョイから分離する", () => {
  assert.deepEqual(
    splitDatNameIdentities(
      'ななしさん</b> <span style="color:green;">警備員[Lv.288][UR武][UR防][木]</span><b> <small></small> </b>(ﾜｯﾁｮｲ a5b6-Cf4w)<b>',
    ),
    {
      nameField: "ななしさん <small></small>",
      nameIndexField: "ななしさん <small></small>",
      wacchoi: "ﾜｯﾁｮｲ a5b6-Cf4w",
      secondaryId: "",
      donguri: "警備員[Lv.288][UR武][UR防][木]",
    },
  );
});

test("ハンターと一時障害表示もどんぐり情報として分離する", () => {
  assert.equal(splitDatNameIdentities("名無しさん 警備員[Lv.5][新芽]").donguri, "警備員[Lv.5][新芽]");
  assert.equal(splitDatNameIdentities("名無しさん ハンター[Lv.12][木]").donguri, "ハンター[Lv.12][木]");
  assert.equal(splitDatNameIdentities("名無しさん</b> ころころ<b>").donguri, "ころころ");
  assert.equal(splitDatNameIdentities("ころころ").donguri, "");
});

test("5chの地域名と国別表示は表示名に残し、名前索引から除外する", () => {
  assert.deepEqual(splitDatNameIdentities("</b>アマンタジン<b></b>(ジパング)<b> <small>[NL]</small>"), {
    nameField: "</b>アマンタジン<b></b>(ジパング)<b> <small>[NL]</small>",
    nameIndexField: "</b>アマンタジン<b>",
    wacchoi: "",
    secondaryId: "",
    donguri: "",
  });
});

test("利用者が名前内に入力した括弧は名前索引に残す", () => {
  assert.deepEqual(splitDatNameIdentities("固定(庭)</b>(東京都)<b> <small>[US]</small>"), {
    nameField: "固定(庭)</b>(東京都)<b> <small>[US]</small>",
    nameIndexField: "固定(庭)",
    wacchoi: "",
    secondaryId: "",
    donguri: "",
  });
});
