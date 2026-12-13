/** 投稿フォームの操作から確認ポップアップ・下書き保持・再投稿の状態遷移を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createFooterActions } from "../navigation/createFooterActions.ts";

function fixture(postBbs, overrides = {}) {
  const f = componentFixture();
  const url = new URL("./PostComposer.tsx", import.meta.url);
  const source = ts.createSourceFile(url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true);
  const dependencies = {};
  for (const node of source.statements.filter(ts.isImportDeclaration)) {
    const values = {};
    for (const item of node.importClause?.namedBindings?.elements ?? []) {
      values[item.propertyName?.text ?? item.name.text] = item.name.text;
    }
    dependencies[node.moduleSpecifier.text] = values;
  }
  Object.assign(dependencies, {
    "@/components/navigation/createFooterActions": { createFooterActions },
    "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width: 400, height: 800 }) },
    react: { ...f.react, useLayoutEffect: f.react.useEffect },
    "react/jsx-runtime": f.jsx,
    "react-native": {
      ...dependencies["react-native"],
      Platform: { OS: "web" },
      Keyboard: { dismiss() {} },
      StyleSheet: { create: (value) => value },
    },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/components/common/usePopupLayout": { usePopupLayout: () => ({}) },
    "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {} } },
    "@/constants/theme": { LINK_COLORS: { dark: "#fff" } },
    "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
    "@/functions/policy/userPolicy": { hasAcceptedUserPolicy: async () => true },
    "@/functions/board/shitaraba": { getShitarabaBoardLocation: () => null },
    "@/functions/board/haruhi": { getHaruhiOfficialPostUrl: () => null },
    "@/functions/post/boardPostEncodingPreference": {
      loadBoardPostEncoding: async () => "auto",
      saveBoardPostEncoding: async () => {},
    },
    "@/functions/post/postIdentityStorage": {
      loadBoardPostIdentity: async () => ({ names: [], mails: [], lastName: "", lastMail: "" }),
      recordPostIdentity: async () => ({ names: [], mails: [] }),
    },
    "@/functions/post/ownPostStorage": { recordOwnPostCandidate: async () => {} },
    "@/functions/post/kakikomiLog": { recordKakikomiEntry: async () => {} },
    "@/functions/post/postBbs": { postBbs },
    ...overrides,
  });
  dependencies["./usePostComposerDraft"] = loadTypeScriptModule(new URL("./usePostComposerDraft.ts", url), {
    react: f.react,
  });
  dependencies["./usePostRichContentPaste"] = loadTypeScriptModule(new URL("./usePostRichContentPaste.ts", url), {
    react: f.react,
    "react-native": dependencies["react-native"],
    "@/functions/upload/richContentPaste": {},
  });
  const { PostComposer } = loadTypeScriptModule(url, dependencies, { AbortController, URL });
  let posted = 0;
  const props = {
    visible: true,
    boardUrl: "https://test.5ch.io/software/",
    boardName: "テスト板",
    threadUrl: "https://test.5ch.io/test/read.cgi/software/1234567890/",
    interactionSettings: { composerFooterActions: ["submit"], composerFooterActionWeights: {} },
    onPosted: () => posted++,
  };
  const nodes = () => f.nodes(f.render(PostComposer, props));
  const input = () => nodes().find((x) => x.props.accessibilityLabel === "投稿本文");
  const popup = () => nodes().find((x) => x.type === "PostRetryDialog");
  const send = () =>
    nodes()
      .find((x) => x.type === "FooterMenu")
      .props.actions[0].onPress();
  const settle = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    nodes();
  };
  return { nodes, input, popup, send, settle, props, posted: () => posted };
}

test("確認を閉じると再投稿せず本文を保持し、次の投稿は新しい入力を送る", async () => {
  const sent = [];
  let retried = 0;
  const f = fixture(async (input) => {
    sent.push(input.message);
    return { ok: false, message: "利用規約", retry: async () => retried++ };
  });
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("元の本文");
  f.send();
  await f.settle();
  assert.ok(f.popup());
  f.popup().props.onClose();
  assert.equal(f.popup(), undefined);
  assert.equal(f.input().props.value, "元の本文");
  assert.equal(retried, 0);
  assert.equal(f.posted(), 0);
  f.input().props.onChangeText("変更した本文");
  f.send();
  await f.settle();
  assert.deepEqual(sent, ["元の本文", "変更した本文"]);
});

test("リトライの連打は1回だけ送信し、成功で既存の投稿完了処理へ進む", async () => {
  let finish;
  let retried = 0;
  const f = fixture(async () => ({
    ok: false,
    message: "利用規約",
    retry: () => {
      retried++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  }));
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("元の本文");
  f.send();
  await f.settle();
  const retry = f.popup().props.onRetry;
  retry();
  retry();
  assert.equal(retried, 1);
  finish({ ok: true, message: "投稿を受け付けました" });
  await f.settle();
  assert.equal(f.posted(), 1);
  assert.equal(f.popup(), undefined);
  assert.equal(f.input().props.value, "");
});

test("閉じ直した投稿画面に、以前の応答ポップアップを表示しない", async () => {
  let finish;
  let signal;
  const f = fixture((input) => {
    signal = input.signal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("元の本文");
  f.send();
  f.props.visible = false;
  f.nodes();
  assert.equal(signal.aborted, true);
  f.props.visible = true;
  f.nodes();
  finish({ ok: false, message: "古い規約", retry() {} });
  await f.settle();
  assert.equal(f.popup(), undefined);
  assert.equal(f.posted(), 0);
});

test("投稿先を切り替えた後に旧SNS取得を本文へ追加せず、新しい取得をすぐ始められる", async () => {
  const pending = [];
  const f = fixture(undefined, {
    "expo-clipboard": { getStringAsync: async () => "https://example.test/post" },
    "@/functions/post/fetchSnsPaste": {
      fetchSnsForPaste: () => new Promise((resolve) => pending.push(resolve)),
    },
  });
  const paste = () =>
    f.nodes().find((node) => node.props.accessibilityLabel === "クリップボードのSNS投稿・動画情報を本文へ貼り付ける");
  f.nodes();
  await f.settle();
  paste().props.onPress();
  await f.settle();
  f.props.threadUrl = "https://test.5ch.io/test/read.cgi/software/1234567891/";
  f.nodes();
  f.input().props.onChangeText("新しい本文");
  assert.equal(paste().props.disabled, false);
  paste().props.onPress();
  await f.settle();
  pending[0]("旧SNS本文");
  await f.settle();
  assert.equal(f.input().props.value, "新しい本文");
  assert.equal(paste().props.disabled, true);
  pending[1]("新SNS本文");
  await f.settle();
  assert.equal(f.input().props.value, "新しい本文\n新SNS本文");
});

test("認証情報の保存待ちに閉じて開き直したフォームからは自動再送しない", async () => {
  let finishAuth;
  const sent = [];
  const f = fixture(
    async (input) => {
      sent.push(input.message);
      return { ok: false, message: "認証", haruhiAuth: { url: input.boardUrl } };
    },
    {
      "@/functions/post/haruhiAuthStorage": {
        saveHaruhiAuthSession: () =>
          new Promise((resolve) => {
            finishAuth = resolve;
          }),
      },
    },
  );
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("最初の本文");
  f.send();
  await f.settle();
  f.nodes()
    .find((node) => node.type === "HaruhiAuthPanel")
    .props.onAuthenticated({});
  f.props.visible = false;
  f.nodes();
  f.props.visible = true;
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("再表示後の本文");
  finishAuth();
  await f.settle();
  assert.deepEqual(sent, ["最初の本文"]);
  assert.equal(f.input().props.value, "再表示後の本文");
});

test("認証パネルをキャンセルすると保存が終わっても自動再送しない", async () => {
  let finishAuth;
  let sent = 0;
  const f = fixture(
    async (input) => {
      sent++;
      return { ok: false, message: "認証", haruhiAuth: { url: input.boardUrl } };
    },
    {
      "@/functions/post/haruhiAuthStorage": {
        saveHaruhiAuthSession: () =>
          new Promise((resolve) => {
            finishAuth = resolve;
          }),
      },
    },
  );
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("元の本文");
  f.send();
  await f.settle();
  const panel = f.nodes().find((node) => node.type === "HaruhiAuthPanel");
  panel.props.onAuthenticated({});
  panel.props.onCancel();
  finishAuth();
  await f.settle();
  assert.equal(sent, 1);
  assert.equal(f.input().props.value, "元の本文");
});

test("旧投稿ブラウザーの完了通知は新しい投稿画面の本文を消さない", async () => {
  const f = fixture(async () => ({ ok: false, message: "確認", browserPost: {} }));
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("最初の本文");
  f.send();
  await f.settle();
  const complete = f.nodes().find((node) => node.type === "BrowserPostFrame").props.onComplete;
  f.props.threadUrl = "https://test.5ch.io/test/read.cgi/software/1234567891/";
  f.nodes();
  f.input().props.onChangeText("新しい本文");
  complete({ baselineResponseCount: 1, startedAt: 123 });
  await f.settle();
  assert.equal(f.posted(), 0);
  assert.equal(f.input().props.value, "新しい本文");
});

for (const [label, text, selection, before, after] of [
  ["空欄", "", undefined, "", ""],
  ["本文末尾", "本文", { start: 2, end: 2 }, "本文\n", ""],
  ["本文途中", "前文後文", { start: 2, end: 2 }, "前文\n", "\n後文"],
  ["本文先頭", "本文", { start: 0, end: 0 }, "", "\n本文"],
  ["改行直後", "前文\n後文", { start: 3, end: 3 }, "前文\n", "\n後文"],
  ["既存改行の直前", "前文\n後文", { start: 2, end: 2 }, "前文\n", "\n後文"],
  ["選択範囲", "前文置換後文", { start: 2, end: 4 }, "前文\n", "\n後文"],
  ["絵文字の直後", "前😀後", { start: 3, end: 3 }, "前😀\n", "\n後"],
  ["空行", "前文\n\n後文", { start: 3, end: 3 }, "前文\n", "\n後文"],
  ["改行で終わる本文", "本文\n", undefined, "本文\n", ""],
]) {
  test(`画像URLを${label}へ挿入し、余分な末尾改行を加えない`, async () => {
    const f = fixture();
    f.nodes();
    await f.settle();
    f.input().props.onChangeText(text);
    if (selection) f.input().props.onSelectionChange({ nativeEvent: { selection } });
    const urls = ["https://example.test/1.jpg", "https://example.test/2.jpg"];
    f.nodes()
      .find((node) => node.type === "ImageUploadPanel")
      .props.onInsertUrls(urls);
    const inserted = before + urls.join("\n");
    assert.equal(f.input().props.value, inserted + after);
    assert.equal(f.input().props.selection.start, inserted.length);
    assert.equal(f.input().props.selection.end, inserted.length);
  });
}

test("アップロード待機中に編集・移動した最新の本文とカーソルへ挿入する", async () => {
  const f = fixture();
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("元の本文");
  const insert = f.nodes().find((node) => node.type === "ImageUploadPanel").props.onInsertUrls;
  f.input().props.onChangeText("前文\n後文");
  f.input().props.onSelectionChange({ nativeEvent: { selection: { start: 3, end: 3 } } });
  insert(["https://example.test/1.jpg"]);
  assert.equal(f.input().props.value, "前文\nhttps://example.test/1.jpg\n後文");
  insert(["https://example.test/2.jpg"]);
  assert.equal(f.input().props.value, "前文\nhttps://example.test/1.jpg\nhttps://example.test/2.jpg\n後文");
  const previous = f.input().props.value;
  insert([]);
  assert.equal(f.input().props.value, previous);
});

test("書き込みフッターからメモ帳を開き、選択範囲をメモ本文で置き換える", async () => {
  const f = fixture();
  f.props.interactionSettings.composerFooterActions = ["memo", "submit"];
  f.nodes();
  await f.settle();
  const openMemo = () =>
    f
      .nodes()
      .find((node) => node.type === "FooterMenu")
      .props.actions.find((action) => action.key === "memo")
      .onPress();
  const memo = () => f.nodes().find((node) => node.type === "ResponseMemoModal");
  f.input().props.onChangeText("前文置換後文");
  f.input().props.onSelectionChange({ nativeEvent: { selection: { start: 2, end: 4 } } });
  openMemo();
  assert.equal(memo().props.visible, true);
  memo().props.onClose();
  assert.equal(f.input().props.value, "前文置換後文");
  openMemo();
  const body = "\n一行目\n二行目\n";
  memo().props.onSelectBody(body);
  assert.equal(f.input().props.value, `前文${body}後文`);
  assert.equal(f.input().props.selection.start, "前文".length + body.length);
});

test("引用を一度だけ挿入し、次スレ下書きから戻ったら返信本文を復元する", async () => {
  const f = fixture();
  f.nodes();
  await f.settle();
  f.input().props.onChangeText("返信の下書き");
  f.props.messageInsertion = { id: 1, text: ">>12" };
  assert.equal(f.input().props.value, "返信の下書き\n>>12");
  f.props.messageInsertion = { ...f.props.messageInsertion };
  assert.equal(f.input().props.value, "返信の下書き\n>>12");

  const threadUrl = f.props.threadUrl;
  f.props.threadUrl = undefined;
  f.props.initialThreadDraft = { id: 2, subject: "次のスレッド", message: "次スレの下書き" };
  assert.equal(f.input().props.value, "次スレの下書き");
  f.input().props.onChangeText("編集中の次スレ下書き");
  f.props.initialThreadDraft = { ...f.props.initialThreadDraft };
  assert.equal(f.input().props.value, "編集中の次スレ下書き");

  f.props.threadUrl = threadUrl;
  f.props.initialThreadDraft = null;
  assert.equal(f.input().props.value, "返信の下書き\n>>12");
});

test("投稿画面で指定した文字コードを板ごとに保存し、送信へ渡す", async () => {
  const sent = [],
    saved = [];
  const f = fixture(
    async (input) => {
      sent.push(input.encoding);
      return { ok: false, message: "検証", siteUrl: input.boardUrl };
    },
    {
      "@/functions/post/boardPostEncodingPreference": {
        loadBoardPostEncoding: async () => "UTF-8",
        saveBoardPostEncoding: async (...args) => saved.push(args),
      },
    },
  );
  f.nodes();
  await f.settle();
  const picker = f.nodes().find((node) => node.type === "BoardEncodingPicker");
  assert.equal(picker.props.value, "UTF-8");
  picker.props.onChange("ISO-2022-JP");
  f.input().props.onChangeText("日本語☯️");
  f.send();
  await f.settle();
  assert.deepEqual(saved, [[f.props.boardUrl, "ISO-2022-JP"]]);
  assert.deepEqual(sent, ["ISO-2022-JP"]);
});
