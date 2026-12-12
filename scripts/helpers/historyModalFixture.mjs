/** 履歴画面全体を実行し、React・子コンポーネント・端末・保存境界を差し替えるテスト環境。 */
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as favoriteSearch from "../../src/functions/common/favoriteSearch.ts";
import * as uploadPeriod from "../../src/functions/upload/uploadHistoryPeriod.ts";
import * as uploadSearch from "../../src/functions/upload/uploadHistorySearch.ts";
import * as uploadTitle from "../../src/functions/upload/uploadHistoryTitle.ts";
import { componentFixture } from "./componentFixture.mjs";
import { loadProjectModule } from "./loadProjectModule.mjs";
import { loadTypeScriptModule } from "./loadTypeScriptModule.mjs";

/** 実際の画面のイベント・表示結果へアクセスできる環境を作る。 */
export function historyModalFixture(kind, storage, remote = {}, favorites = {}, setClipboardText = async () => true) {
  const fixture = componentFixture();
  const { react } = fixture;
  const alerts = [];
  react.useLayoutEffect = react.useEffect;
  const url = new URL(
    kind === "upload"
      ? "../../src/components/post/UploadHistoryModal.tsx"
      : "../../src/components/memo/ResponseMemoModal.tsx",
    import.meta.url,
  );
  const sf = ts.createSourceFile(
    url.pathname,
    readFileSync(url, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const dependencies = {};
  for (const node of sf.statements.filter(ts.isImportDeclaration)) {
    const name = node.moduleSpecifier.text;
    const obj = {};
    for (const item of node.importClause?.namedBindings?.elements ?? [])
      obj[item.propertyName?.text ?? item.name.text] = item.name.text;
    dependencies[name] = obj;
  }
  Object.assign(dependencies, {
    "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width: 1080, height: 2400 }) },
    "@/components/media/MediaPreviewPressable": { MediaPreviewPressable: "Pressable" },
    react,
    "react/jsx-runtime": fixture.jsx,
    "expo-clipboard": { setStringAsync: setClipboardText },
    "react-native": {
      ...dependencies["react-native"],
      StyleSheet: { create: (v) => v },
      Alert: { alert: (...args) => alerts.push(args) },
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ left: 0, right: 0 }) },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "./uploadHistoryStyles": { uploadHistoryStyles: {} },
    "@/functions/media/mediaSettings": { getMediaImageSizePolicy: () => ({}) },
    "@/functions/upload/uploadSettings": { getUploadService: () => ({ name: "test" }) },
    "@/functions/media/mediaUrl": { isAnimatedImageUrl: () => false },
    "@/functions/upload/uploadHistoryGrid": { getUploadHistoryGridMetrics: () => ({ itemWidth: 100, numColumns: 2 }) },
    "@/functions/upload/uploadHistoryFavoriteSearch": {
      loadUploadHistoryFavoriteSearches: async () => [],
      ...favorites,
    },
    "@/functions/upload/deleteUploadedImage": {
      canDeleteUploadedImage: () => false,
      deleteUploadedImage: async () => {},
      ...remote,
    },
    "@/functions/upload/uploadHistory": storage,
  });
  dependencies["@/components/common/confirmDeletion"] = loadTypeScriptModule(
    new URL("../../src/components/common/confirmDeletion.ts", import.meta.url),
    { "react-native": { ...dependencies["react-native"], Platform: { OS: "android" } } },
  );
  dependencies["@/components/common/usePopupLayout"] = loadTypeScriptModule(
    new URL("../../src/components/common/usePopupLayout.ts", import.meta.url),
    { "@/components/common/useWindowDimensions": dependencies["@/components/common/useWindowDimensions"] },
  );
  dependencies["@/functions/common/copyTextToClipboard"] = loadTypeScriptModule(
    new URL("../../src/functions/common/copyTextToClipboard.ts", import.meta.url),
    { "expo-clipboard": dependencies["expo-clipboard"] },
  );
  const memo = loadProjectModule(new URL("../../src/functions/memo/responseMemo.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": { default: {} },
  });
  dependencies["@/functions/memo/responseMemo"] = { ...memo, ...storage };
  dependencies["@/functions/common/favoriteSearch"] = favoriteSearch;
  dependencies["@/components/common/useFavoriteSearches"] = loadTypeScriptModule(
    new URL("../../src/components/common/useFavoriteSearches.ts", import.meta.url),
    { react, "@/functions/common/favoriteSearch": favoriteSearch },
  );
  dependencies["@/functions/upload/uploadHistorySearch"] = uploadSearch;
  dependencies["@/functions/upload/uploadHistoryPeriod"] = uploadPeriod;
  dependencies["@/functions/upload/uploadHistoryTitle"] = uploadTitle;
  if (kind === "upload") {
    dependencies["./UploadHistoryDeleteDialog"] = loadTypeScriptModule(
      new URL("./UploadHistoryDeleteDialog.tsx", url),
      dependencies,
    );
  }
  const base = new URL("../../src/components/history/", import.meta.url);
  const scope = loadTypeScriptModule(new URL("historyOperationScope.ts", base), {});
  for (const name of [
    "useHistoryOperationScope",
    "useHistoryCollection",
    "useHistoryNotice",
    "useHistorySelection",
    "useHistoryTitleEditor",
  ])
    dependencies[`@/components/history/${name}`] = loadTypeScriptModule(new URL(`${name}.ts`, base), {
      react,
      "./historyOperationScope": scope,
    });
  const Component = loadTypeScriptModule(url, dependencies)[
    kind === "upload" ? "UploadHistoryModal" : "ResponseMemoModal"
  ];
  const props = {
    visible: true,
    settings: {},
    mediaSettings: {},
    onClose: () => {
      props.visible = false;
    },
  };
  const render = () => fixture.render(Component, props);
  const walk = (node, all = []) => {
    if (Array.isArray(node))
      node.forEach((n) => {
        walk(n, all);
      });
    else if (node && typeof node === "object") {
      if (node.type === "Modal" && node.props.visible === false) return all;
      all.push(node);
      walk(typeof node.type === "function" ? node.type(node.props) : node.props?.children, all);
    }
    return all;
  };
  const nodes = () => walk(render());
  const find = (predicate) => {
    const found = nodes().find(predicate);
    if (!found) throw Error("element missing");
    return found;
  };
  const content = (node) =>
    typeof node === "string"
      ? node
      : Array.isArray(node)
        ? node.map(content).join("")
        : node?.props
          ? content(node.props.children)
          : "";
  return {
    props,
    alerts,
    render,
    nodes,
    find,
    flush: async () => {
      await new Promise(setImmediate);
      render();
    },
    button: (text) => find((n) => n.type === "Pressable" && content(n) === text),
    input: (label) => find((n) => n.props?.accessibilityLabel === label),
    list: () => find((n) => n.type === "FlatList").props,
    action(entry) {
      const row = find((n) => n.type === "FlatList").props.renderItem({ item: entry, index: 0 });
      const press = walk(row).find((n) => n.props?.onLongPress);
      press.props.onLongPress();
      return find((n) => n.type === (kind === "upload" ? "UploadHistoryActionMenu" : "ResponseMemoActionMenu")).props;
    },
  };
}
