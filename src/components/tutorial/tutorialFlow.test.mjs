import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { advanceTutorial } = loadProjectModule(new URL("./tutorialFlow.ts", import.meta.url));
const { createTutorialPostSession, TUTORIAL_DAT } = loadProjectModule(new URL("./tutorialData.ts", import.meta.url), {
  "@/functions/settings/interactionSettings": { DEFAULT_INTERACTION_SETTINGS: {} },
});

test("実際の板選択・検索・長押し・返信・投稿の操作でのみ最後まで進む", () => {
  let step = "welcome";
  for (const [event, expected] of [
    ["posted", "welcome"],
    ["start", "board"],
    ["threadOpened", "board"],
    ["boardOpened", "search"],
    ["queryEntered", "search"],
    ["searchOpened", "query"],
    ["threadOpened", "query"],
    ["queryEntered", "thread"],
    ["threadOpened", "longPress"],
    ["posted", "longPress"],
    ["responseHeld", "reply"],
    ["replyOpened", "compose"],
    ["posted", "posted"],
  ]) {
    step = advanceTutorial(step, event);
    assert.equal(step, expected, event);
  }
});

test("長押しフリックで一度に返信画面を開いた場合も進む", () => {
  assert.equal(advanceTutorial("longPress", "replyOpened"), "compose");
});

test("閉じる・戻るで、実行し直せる手順に戻る", () => {
  for (const [step, event, expected] of [
    ["compose", "composerClosed", "longPress"],
    ["reply", "paletteClosed", "longPress"],
    ["query", "searchClosed", "search"],
    ["thread", "searchClosed", "search"],
    ["reply", "backToThreads", "thread"],
    ["thread", "backToBoards", "board"],
    ["posted", "composerClosed", "posted"],
  ])
    assert.equal(advanceTutorial(step, event), expected);
});

test("練習投稿は入力内容をDATとして安全に追記し、新しい練習には残さない", () => {
  const session = createTutorialPostSession();
  session.submit({ name: "練習", mail: "", message: ">>1\nできました <tag> <>" });
  const lines = session.readDat().trimEnd().split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[3], /&gt;&gt;1<br>できました &lt;tag&gt; &lt;&gt;/);
  assert.equal(createTutorialPostSession().readDat(), TUTORIAL_DAT);
});

test("レス番号だけの入力と空の入力は練習投稿として受け付けない", () => {
  const session = createTutorialPostSession();
  for (const message of ["", " ", ">>1\n", ">>12\n\n"]) {
    assert.throws(() => session.submit({ name: "", mail: "", message }), /本文を入力/);
    assert.equal(session.readDat(), TUTORIAL_DAT);
  }
});
