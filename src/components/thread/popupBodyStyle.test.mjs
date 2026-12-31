/** 通常本文とポップアップの本文へ、指定したスタイルが実際に渡ることを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createResponseIdentityIndex, getResponseIdentityKey } from "../../functions/thread/responseIdentity.ts";
import { createResponseBodyStyle } from "./responseBodyStyle.ts";

for (const name of ["Popup", "IdentityPostsPopup"]) {
  for (const isDark of [false, true]) {
    test(`${name}は本文スタイルとタップ元の強調を保ち、ヘッダー余白とIDの長押しを同じレスに渡す（dark=${isDark}）`, () => {
      const f = componentFixture();
      const actions = [];
      const flick = {
        begin: (item, event) => actions.push(["longPress", item.index, event]),
        responderProps: { onResponderMove: (event) => actions.push(["move", event]) },
      };
      const native = new Proxy(
        {
          StyleSheet: { create: (styles) => styles },
          Platform: { OS: "android", select: (choices) => choices.android ?? choices.default },
          PixelRatio: { get: () => 2.625 },
          useWindowDimensions: () => ({ width: 400, height: 800 }),
        },
        { get: (target, key) => target[key] ?? key },
      );
      const children = Object.fromEntries(
        [
          ["@/components/common/SearchHighlightedText", "SearchHighlightedText"],
          ["./DonguriBadge", "DonguriBadge"],
          ["./ResponseAliasMarker", "ResponseAliasMarker"],
          ["./AsciiArtText", "AsciiArtText"],
          ["./ResponseLongPressSurface", "ResponseLongPressSurface"],
          ["./ConfiguredLongPressText", "ConfiguredLongPressText"],
          ["./PopupResponseMedia", "PopupResponseMedia"],
          ["./PopupResponseSeparator", "PopupResponseSeparator"],
          ["./IdentityPopupList", "IdentityPopupList"],

          ["./RenderBody", "ResponseBody"],
        ].map(([path, symbol]) => [path, { [symbol]: symbol }]),
      );
      const module = loadProjectModule(
        new URL(`./${name}.tsx`, import.meta.url),
        {
          ...children,
          "@/global.css": {},
          "../global.css": {},
          "./usePopupInitialPosition": { usePopupInitialPosition: () => true },
          react: { ...f.react, useLayoutEffect: f.react.useEffect, memo: (component) => component },
          "react/jsx-runtime": f.jsx,
          "./ThreadVirtualizedList": { ThreadVirtualizedList: "ThreadVirtualizedList" },
          "react-native": native,
          "react-native-gesture-handler": { GestureHandlerRootView: "GestureHandlerRootView" },
          "react-native-safe-area-context": {
            SafeAreaView: "SafeAreaView",
            useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
          },
          "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark }) },
          "./ResponseFlickGestureSurface": { ResponseHeaderFlickBackground: "ResponseHeaderFlickBackground" },
          "./ResponseHeaderFlow": { ResponseHeaderFlow: "ResponseHeaderFlow" },
          "./ResponseJumpButton": { ResponseJumpButton: "ResponseJumpButton", RESPONSE_JUMP_BUTTON_WIDTH: 20 },
          "./useResponseLongPressFlick": { useResponseLongPressFlick: () => flick },
        },
        { requestAnimationFrame: () => 1, cancelAnimationFrame() {} },
      );
      const item = {
        index: 1,
        name: "検証名",
        body: "検証本文",
        date: "2026/01/01",
        id: "TEST",
        hash: "synthetic",
        wacchoi: "",
        secondaryId: "",
        donguri: "",
      };
      const style = createResponseBodyStyle(
        { responseBodyFontSize: 21, responseBodyLineHeight: 32, responseBodyTopMargin: 9 },
        false,
        { color: "#123456" },
      );
      let formats = 0;
      const props = {
        items: [item],
        targets: [1],
        position: { x: 100, y: 100 },
        sourceResponseNumber: 1,
        kind: "id",
        value: "TEST",
        mediaSettings: {},
        responseBodyStyle: style,
        responseHeaderFontSize: 12,
        responseHeaderLineHeight: 20,
        getResponseDisplay: () => {
          formats++;
          return { body: item.body, hidden: false, asciiArtEnabled: false };
        },
        getResponseAlias: () => null,
        getResponseDisplayName: () => item.name,
        getMediaLinks: (item) => [{ type: "image", url: `https://media.example.invalid/${item.index}.png` }],
        getBodyTokens: () => [{ type: "text", text: item.body }],
        warningCounts: new Map(),
        revealedWarningMediaUrls: new Set(),
        ownPostIndexes: new Set(),
        replyToOwnPostIndexes: new Set(),
        responseReferenceCounts: new Map([[1, 2]]),
        responseAnchorTargetIndexes: new Map(),
        responseIdentityIndex: createResponseIdentityIndex([item]),
        onAnchorPress: (targets, source) => actions.push(["anchor", Array.from(targets), source]),
        onIdentityPress: (kind, key, value, source) => actions.push(["identity", kind, key, value, source]),
        onClose: () => {},
      };
      const embedded = f.nodes(
        f.render(module[name], { ...props, embedded: true, gestureOverlay: f.jsx.jsx("Actions", {}) }),
      );
      assert.equal(
        embedded.some((node) => node.type === "Modal"),
        false,
        "履歴移動のたびに別のモーダルを開かない",
      );
      assert.ok(embedded.some((node) => node.props.accessibilityViewIsModal));
      assert.ok(
        embedded.some((node) => node.type === "Actions"),
        "長押しメニューを維持する",
      );
      if (name === "Popup") {
        let closed = 0;
        assert.equal(
          f.render(module[name], { ...props, embedded: true, targets: [999], onClose: () => closed++ }),
          null,
        );
        assert.equal(closed, 1, "対象の消えた透明ダイアログを残さない");
      }
      let nodes = f.nodes(f.render(module[name], props));
      assert.equal(nodes.find((node) => node.type === "Modal").props.animationType, "fade");
      const many = Array.from({ length: 100 }, (_, i) => ({ ...item, index: i + 1, anchorTargets: i ? [1] : [] }));
      const largeNodes = f.nodes(
        f.render(module[name], {
          ...props,
          items: many,
          responseAnchorTargetIndexes: new Map(many.map((row) => [row.index, row.anchorTargets])),
        }),
      );
      const modal = largeNodes.find((node) => node.type === "Modal");
      assert.equal(modal.props.animationType, "none");
      assert.equal(modal.props.hardwareAccelerated, true);
      if (name === "Popup") {
        const panel = nodes.find((node) => typeof node.type === "function");
        assert.ok(panel, "返信ツリーのパネルが生成される");
        nodes = f.nodes(f.render(panel.type, panel.props));
        const measured = nodes.find((node) => node.type?.name === "MeasuredPopupList");
        nodes = f.nodes(f.render(measured.type, measured.props));
        const element = nodes.find((node) => node.props.item?.index === 1);
        assert.ok(element);
        const row = f.render(element.type, element.props);
        nodes = f.nodes(row);
        const rowStyle = Object.assign({}, ...row.props.style.filter(Boolean));
        assert.equal(
          rowStyle.backgroundColor,
          isDark ? "#433622" : "#fff3dd",
          "引用先と重なってもタップ元の暖色を保つ",
        );
      } else {
        const list = nodes.find((node) => node.type === "IdentityPopupList");
        assert.ok(list);
        assert.notEqual(
          list.props.getItemLayoutCacheKey({ ...item, index: 3 }),
          list.props.getItemLayoutCacheKey({ ...item, index: 4 }),
        );
        for (let i = 0; i < 4000; i++) {
          const row = { ...item, index: i + 1, hash: String(i) };
          assert.ok(list.props.getItemLayoutCacheKey(row).length < 100);
          assert.ok(list.props.estimatedItemHeight(row) > 0);
        }
        assert.equal(formats, 0, "初期高の準備では画面外の本文を整形しない");
        const pair = [25, 26].map((index) => ({ ...item, index }));
        const pairNodes = f.nodes(
          f.render(module[name], {
            ...props,
            items: pair,
            sourceResponseNumber: 26,
            responseIdentityIndex: createResponseIdentityIndex(pair),
          }),
        );
        const pairList = pairNodes.find((node) => node.type === "IdentityPopupList");
        assert.equal(pairList.props.initialIndex, 1);
        assert.equal(pairList.props.items.length, 2);
        const element = list.props.renderItem({ item, index: 0 });
        const row = f.render(element.type, element.props);
        const rowStyle = Object.assign({}, ...row.props.style.filter(Boolean));
        assert.equal(rowStyle.backgroundColor, isDark ? "#433622" : "#fff3dd", "タップ元のレスを強調する");
        nodes = f.nodes(row);
        const header = nodes.find((node) => node.type?.name === "PopupResponseHeader");
        assert.ok(header);
        const headerNodes = f.nodes(f.render(header.type, header.props));
        assert.ok(
          headerNodes.some(
            (node) =>
              node.type === "Text" &&
              node.props.children === 1 &&
              node.props.style?.fontWeight === "900" &&
              node.props.style.textDecorationLine === "none",
          ),
          "タップ元のレス番号を下線なしの太字で強調する",
        );
      }
      const body = nodes.find((node) => node.type === "ResponseBody");
      assert.ok(body, "本文部品が生成される");
      const text = nodes.find((node) => node.type === "AsciiArtText" && node.props.style === style);
      assert.ok(text, "指定スタイルを持つ本文表示が生成される");
      assert.equal(text.props.contentWidth, 987 / 2.625);
      assert.equal(text.props.preferredFontSize, 21);
      assert.equal(text.props.enabled, false);
      assert.equal(text.props.body, item.body);
      assert.equal(text.props.children, body);
      assert.equal(text.props.onLayout, undefined);
      const container = nodes.find((node) => node.type === "View" && node.props.children === text);
      assert.equal(container.props.style.width, "100%");
      assert.equal(container.props.onLayout, undefined);
      assert.equal(body.props.tokens[0].text, "検証本文");
      const media = nodes.find((node) => node.type === "PopupResponseMedia");
      assert.equal(media.props.mediaLinks[0].url, "https://media.example.invalid/1.png");
      const row = nodes.find((node) => node.props.onResponderMove === flick.responderProps.onResponderMove);
      const event = { stopPropagation: () => actions.push(["stopPropagation"]) };
      const popupHeader = nodes.find((node) => node.type?.name === "PopupResponseHeader");
      const parts = f.nodes(
        f.render(popupHeader.type, {
          ...popupHeader.props,
          identityIndex: createResponseIdentityIndex([item, { ...item, index: 2 }]),
        }),
      );
      const surface = parts.find((node) => node.type?.name === "ResponseHeaderSurface");
      const headerSurface = f.render(surface.type, surface.props);
      assert.equal(headerSurface.type, "ResponseLongPressSurface");
      const flows = parts.filter((node) => node.type === "ResponseHeaderFlow");
      assert.deepEqual(
        flows.map((node) => node.props.parentHandlesLongPress),
        [true, true],
      );
      const background = nodes.find((node) => node.type?.name === "ResponseRowBackground");
      const rowSurface = f.render(background.type, background.props);
      assert.equal(rowSurface.props.onPress, headerSurface.props.onPress);
      assert.equal(headerSurface.props.onPress, flows[0].props.onPress);
      rowSurface.props.onPress();
      headerSurface.props.onPress();
      assert.deepEqual(actions.splice(0), [
        ["anchor", [1], 1],
        ["anchor", [1], 1],
      ]);
      headerSurface.props.onLongPress(event);
      row.props.onResponderMove(event);
      const id = f.nodes(flows[1]).find((node) => node.type === "ConfiguredLongPressText");
      id.props.onLongPress(event);
      id.props.onPress(event);
      text.props.onPress(event);
      media.props.onBackgroundPress();
      text.props.onLongPress(event);
      row.props.onResponderMove(event);
      body.props.onPress([3, 4]);
      body.props.onIdentityPress("name", "検証名");
      assert.deepEqual(actions, [
        ["longPress", 1, event],
        ["move", event],
        ["stopPropagation"],
        ["longPress", 1, event],
        ["stopPropagation"],
        ["identity", "id", getResponseIdentityKey("id", item), "TEST", 1],
        ["stopPropagation"],
        ["anchor", [1], 1],
        ["anchor", [1], 1],
        ["stopPropagation"],
        ["longPress", 1, event],
        ["move", event],
        ["anchor", [3, 4], 1],
        ["identity", "name", "検証名", "検証名", 1],
      ]);
    });
  }
}

test("Androidの見出しは物理ピクセルの境界で終わり、一覧の高さ計算に同じ値を使える", () => {
  const density = 2.625;
  const { TREE_POPUP_HEADER_HEIGHT, IDENTITY_POPUP_HEADER_HEIGHT } = loadProjectModule(
    new URL("./ThreadPopupHeader.tsx", import.meta.url),
    {
      "react/jsx-runtime": componentFixture().jsx,
      "react-native": {
        Platform: { OS: "android" },
        PixelRatio: { get: () => density },
        StyleSheet: { create: (styles) => styles },
      },
      "@/components/theme/AppThemeProvider": {},
      "@/constants/theme": { LINK_COLORS: { dark: "#fff" } },
      "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
    },
  );
  assert.equal(TREE_POPUP_HEADER_HEIGHT * density, 137);
  assert.equal(IDENTITY_POPUP_HEADER_HEIGHT * density, 152);
});
