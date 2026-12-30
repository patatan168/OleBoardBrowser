/** スレッド一覧の先頭だけ自然高で並べ、スクロール時は実測との同期を保つ。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const jsx = (type, props) => ({ type, props });
const { StabilizedItemContainer } = loadTypeScriptModule(new URL("./StabilizedItemContainer.tsx", import.meta.url), {
  react: { useCallback: (fn) => fn, useLayoutEffect: () => {}, useRef: (current) => ({ current }) },
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "react-native": {
    Platform: { OS: "android" },
    PixelRatio: { roundToNearestPixel: Math.round },
    StyleSheet: { create: (styles) => styles },
    View: "View",
  },
  "react-native-reanimated": {},
  "@/functions/thread/threadLayoutTrace": { isThreadLayoutTraceEnabled: () => false },
  "@/functions/thread/virtualizedRenderRange": {},
  "./NativeThreadScrollPlaceholder": { supportsNativeScrollCorrection: true },
  "./useCurrentLayoutHandler": {},
});

test("先頭の未計測タイトルは推定高で切らず、スクロール移行後は絶対座標と実測高を使う", () => {
  const props = { auditModelId: 1, top: 94, correctionDebt: 2, expectedHeight: 60, itemKey: "one", children: "title" };
  const first = StabilizedItemContainer({ ...props, naturalFlow: true });
  assert.equal(first.props.style.height, undefined);
  assert.equal(first.props.style.position, undefined);
  assert.equal(first.props.style.transform, undefined);
  const next = StabilizedItemContainer({ ...props, naturalFlow: false, expectedHeight: 100 });
  const style = Object.assign({}, ...next.props.style);
  assert.equal(style.position, "absolute");
  assert.equal(style.height, 100);
  assert.equal(style.transform[0].translateY, 92);
});

test("レス表示は従来どおり外寸と本文高が一致した時だけ配置を通知する", () => {
  const heights = [];
  let placed = 0;
  const row = StabilizedItemContainer({
    top: 0,
    correctionDebt: 0,
    expectedHeight: 80,
    onLayout: (event) => heights.push(event.nativeEvent.layout.height),
    onPlacementLayout: () => {
      placed++;
    },
  });
  const size = (height) => ({ nativeEvent: { layout: { height } } });
  row.props.onLayout(size(80));
  row.props.children[0].props.onLayout(size(60));
  assert.equal(placed, 0);
  row.props.children[0].props.onLayout(size(80));
  assert.equal(placed, 1);
  assert.deepEqual(heights, [60, 80]);
});
