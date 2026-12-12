import assert from "node:assert/strict";
import test from "node:test";
import { parseShitarabaRawLine } from "./shitarabaRaw.ts";

test("したらばrawmode.cgiのレス番号・本文・別フィールドIDを読む", () => {
  assert.deepEqual(
    parseShitarabaRawLine(
      "3<>名無しさん</b> (ﾜｯﾁｮｲ 83b5-38a9)<b><><>2024/07/07(日) 10:11:47<>本文<br>2行目<><>eabVrlpQ00",
    ),
    {
      index: 3,
      name: "名無しさん</b> (ﾜｯﾁｮｲ 83b5-38a9)<b>",
      mail: "",
      date: "2024/07/07(日) 10:11:47",
      body: "本文<br>2行目",
      id: "eabVrlpQ00",
    },
  );
});
