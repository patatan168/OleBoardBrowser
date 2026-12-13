/** 投稿フレームのDOM送信・文字コード・離脱処理を本番コントローラーと連結して検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import iconv from "iconv-lite";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const dat = (body) => `name<>mail<>date<>${body}<>title\n`;
function EmptyHost() {
  return null;
}
function fixture({ message = "new", failure = false, read = async () => dat("old") + dat("new") } = {}) {
  const f = componentFixture(),
    forms = [],
    sent = [],
    completed = [],
    external = [];
  let reads = 0;
  class Form {
    constructor() {
      this.style = {};
      this.children = [];
    }
    appendChild(node) {
      this.children.push(node);
    }
    remove() {
      forms.splice(forms.indexOf(this), 1);
    }
    submit() {
      sent.push(this);
      if (failure) throw Error("フォーム送信失敗");
    }
  }
  const api = loadProjectModule(
    new URL("./BrowserPostPanels.tsx", import.meta.url),
    {
      react: { ...f.react, useLayoutEffect: f.react.useEffect, createElement: (type, props) => ({ type, props }) },
      "iconv-lite": iconv,
      "react/jsx-runtime": f.jsx,
      "react-native": { View: "View", Text: "Text", Pressable: "Pressable", StyleSheet: { create: (v) => v } },
      "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
      "expo-clipboard": { setStringAsync: (text) => external.push(["clipboard", text]) },
      "@/functions/common/openExternalUrl": { openExternalUrl: (url) => external.push(["browser", url]) },
      "@/functions/dat/fetchDat": {
        fetchDat: () => (++reads === 1 ? read() : Promise.resolve(dat("old") + dat("new"))),
      },
      "@/functions/thread/fetchThreads": { fetchThreads: async () => [] },
    },
    {
      document: {
        createElement: (tag) => (tag === "form" ? new Form() : {}),
        body: { appendChild: (form) => forms.push(form) },
      },
      HTMLFormElement: Form,
      Error,
    },
  );
  const request = {
    endpoint: "https://example.test/bbs.cgi",
    formUrl: "https://example.test/thread/l1",
    preloadUrl: "https://example.test/thread/",
    fields: { key: "1", MESSAGE: message, mail: "sage" },
  };
  const render = () =>
    f.nodes(f.render(api.BrowserPostFrame, { request, onBack() {}, onComplete: (details) => completed.push(details) }));
  return {
    render,
    forms,
    sent,
    completed,
    external,
    openExternalBrowserPost: api.openExternalBrowserPost,
    unmount: () => f.render(EmptyHost),
  };
}

test("はるひ公式投稿は公式URLを確認してから本文をコピーして開く", async () => {
  const f = fixture();
  const clipboardText = "投稿本文";
  await assert.rejects(f.openExternalBrowserPost({ url: "https://example.test/", clipboardText }));
  assert.deepEqual(f.external, []);
  const url = "https://haruhix.com/test/createthread.php?bbs=test";
  await f.openExternalBrowserPost({ url, clipboardText });
  assert.deepEqual(f.external, [
    ["clipboard", clipboardText],
    ["browser", url],
  ]);
});

test("公式フォームは指定先とShift_JISで一度だけ送信し、一時DOMを残さない", async () => {
  const f = fixture({ message: "新☯️¥" });
  assert.equal(
    f.render().find((n) => n.type === "iframe"),
    undefined,
  );
  await tick();
  const iframe = f.render().find((n) => n.type === "iframe");
  assert.match(iframe.props.src, /^https:\/\/example\.test\/thread\/l1\?_ore_post=\d+$/);
  assert.equal(iframe.props.style.visibility, "hidden");
  iframe.props.onLoad();
  await tick();
  assert.equal(f.sent.length, 1);
  const form = f.sent[0];
  assert.equal(form.method, "POST");
  assert.equal(form.action, "https://example.test/bbs.cgi");
  assert.equal(form.acceptCharset, "Shift_JIS");
  assert.equal(form.enctype, "application/x-www-form-urlencoded");
  assert.deepEqual(
    form.children.map((n) => [n.name, n.value]),
    [
      ["key", "1"],
      ["MESSAGE", "新&#9775;&#65039;&#165;"],
      ["mail", "sage"],
    ],
  );
  assert.equal(f.forms.length, 0);
  iframe.props.onLoad();
  await tick();
  assert.equal(f.render().find((n) => n.type === "iframe").props.style.visibility, "visible");
  assert.equal(f.sent.length, 1);
  f.unmount();
});

test("DOM送信に失敗しても一時フォームを消し、利用者へ失敗を表示する", async () => {
  const f = fixture({ failure: true });
  f.render();
  await tick();
  f.render()
    .find((n) => n.type === "iframe")
    .props.onLoad();
  await tick();
  assert.equal(f.forms.length, 0);
  assert.ok(f.render().some((n) => n.type === "Text" && n.props.children === "フォーム送信失敗"));
  f.unmount();
});

test("先行取得中に部品を外した場合は、応答後にフォームを作らない", async () => {
  let finish;
  const f = fixture({
    read: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  assert.equal(
    f.render().find((n) => n.type === "iframe"),
    undefined,
  );
  f.unmount();
  finish(dat("old"));
  await tick();
  assert.equal(f.sent.length, 0);
  assert.equal(f.completed.length, 0);
});
