import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createResponseIdentityIndex, getResponseDisplayName } from "../thread/responseIdentity.ts";
import { getDefaultNameAtResponse, isPuniBoardUrl, readPuniThreadDefaultNames } from "./puniThreadDefaultName.ts";

test("ぷにぷに板はスレ主の名無し指定と途中の成立通知を各レスの時点で照合する", async () => {
  const rows = [
    ["旅人</b>【レベル:35】<b>合計42", "!774:旅人!level合計42"],
    ["固定名", "!774:固定名<br>★デフォルトの名無しさんを【固定名】にしたぶい！"],
    ["旅人</b>【レベル:99】<b>合計42", "本文"],
    ["次の名無し", "!774:次の名無し<hr>★デフォルトの名無しさんを【次の名無し】にしたぶい！"],
    ["旅人</b>【レベル:99】<b>合計42", "本文"],
    ["次の名無し </b>&#x1f95a;<b>", "本文"],
    ["固定名", "&lt;hr&gt;★デフォルトの名無しさんを【固定名】にしたぶい！"],
  ];
  const text = rows.map(([name, body]) => `${name}<><>date<>${body}<>題`).join("\r\n\r\n");
  const changes = readPuniThreadDefaultNames(text);
  assert.deepEqual(changes, [
    [1, "旅人合計42"],
    [4, "次の名無し"],
  ]);
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const posts = await parseDat(text);
  const definition = { board: "板の名無し", changes };
  assert.deepEqual(
    Array.from(posts, (post) => getResponseDisplayName(post, true, definition)),
    ["", "固定名", "", "", "旅人【レベル:99】合計42", "", "固定名"],
  );
  assert.deepEqual(Array.from(createResponseIdentityIndex(posts, definition).names.keys()), ["固定名", "旅人合計42"]);
  assert.equal(getDefaultNameAtResponse({ board: "最初", changes: [[23, "変更後"]] }, 22), "最初");
  assert.equal(getDefaultNameAtResponse({ board: "最初", changes: [[23, "変更後"]] }, 23), "変更後");
});

test("名無し設定で展開済みの総数は索引から除き、投稿者が入力した合計表記は残す", async () => {
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const template = "旅人@転載禁止!level合計:<b>67621723</b>";
  for (const receipt of ["", `<hr>★デフォルトの名無しさんを【<NAME>${template}】にしたぶい！`]) {
    const text = [
      `<NAME>旅人@転載禁止</b>【レベル:356】<b></b>【総カキコ数:14544】<b> </b> (大阪 wN/S-QSZD)<b><><>date<>!774:${template}<br>!pucchoy${receipt}<>題`,
      "旅人@転載禁止合計:42<><>date<>本文<>",
      "固定名<><>date<>本文<>",
    ].join("\n");
    const changes = readPuniThreadDefaultNames(text);
    assert.deepEqual(changes, [[1, "旅人@転載禁止"]]);
    const definition = { board: "板の名無し", changes };
    const posts = await parseDat(text);
    assert.deepEqual(
      Array.from(posts, (p) => getResponseDisplayName(p, true, definition)),
      ["", "旅人@転載禁止合計:42", "固定名"],
    );
    assert.equal(posts[0].wacchoi, "大阪 wN/S-QSZD");
    assert.match(getResponseDisplayName(posts[0], false, definition), /【総カキコ数:14544】/u);
  }
  assert.deepEqual(readPuniThreadDefaultNames("名前<><>date<>!774:旅人合計:42<>題"), [[1, "旅人合計:42"]]);
  assert.deepEqual(readPuniThreadDefaultNames("名前<><>date<>!774:旅人合計:&lt;b&gt;42&lt;/b&gt;<>題"), [
    [1, "旅人合計:<b>42</b>"],
  ]);
});

test("ステータスだけのスレッド名無しと投稿者自身が入力した同じ表記を区別する", async () => {
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  for (const [command, value] of [
    ["!ninja", "【ぷにん法帖Lv.35 ≪あと2時間以内に1回ｶｷｺでLvUP≫】"],
    ["!exp", "【経験値:2/29】"],
  ]) {
    const text = `</b>${value}<b><><>date<>!774:${command}<>題\n${value}<><>date<>本文<>題`;
    const definition = { board: undefined, changes: readPuniThreadDefaultNames(text) };
    const [anonymous, fixed] = await parseDat(text);
    assert.equal(getResponseDisplayName(anonymous, true, definition), "");
    assert.equal(getResponseDisplayName(fixed, true, definition), value);
  }
});

test("スレッド名無しに転載禁止が含まれる場合も、同じ語幹の固定名は表示する", async () => {
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const text = [
    "旅人@転載禁止</b>【レベル:35】<b><><>date<>!774:旅人@転載禁止!level<>題",
    "旅人</b>【レベル:35】<b><><>date<>本文<>",
  ].join("\n");
  const [anonymous, fixed] = await parseDat(text);
  const definition = { board: undefined, changes: readPuniThreadDefaultNames(text) };
  assert.equal(getResponseDisplayName(anonymous, true, definition), "");
  assert.equal(getResponseDisplayName(fixed, true, definition), "旅人【レベル:35】");
});

test("名無しコマンドを解釈する配信元をホスト全体で照合する", () => {
  assert.equal(isPuniBoardUrl("http://bbs.punipuni.eu/vaporeon/"), true);
  assert.equal(isPuniBoardUrl("https://bbs.punipuni.eu.evil.example/"), false);
  assert.equal(isPuniBoardUrl("https://another.example/bbs.punipuni.eu/"), false);
});
