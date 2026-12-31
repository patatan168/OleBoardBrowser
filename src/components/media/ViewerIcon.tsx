/** メディア操作用の線画。操作名は親ボタンで読み上げる。 */
import { Path } from "react-native-svg";
import { DecorativeSvg } from "@/components/common/DecorativeSvg";

const paths = {
  close: "M5 5L19 19M5 19L19 5",
  rotate: "M4 8A9 9 0 0 1 20 7M20 2V7H15M4 12H14V21H4ZM21 12A9 9 0 0 1 18 19",
  save: "M12 3V15M7 10L12 15L17 10M4 16V20H20V16",
  menu: "M12 5v.1M12 12v.1M12 19v.1",
  adjust: "M3 6H8M12 6H21M3 18H12M16 18H21M8 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M12 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
  external: "M14 4H20V10M20 4L10 14M10 5H4V20H19V14",
};

/** 同じ線幅で通常表示と全画面の操作を描画する。 */
export function ViewerIcon({ name, size = 22 }: { name: keyof typeof paths; size?: number }) {
  return (
    <DecorativeSvg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={paths[name]}
        stroke="#f1f5f9"
        strokeWidth={name === "menu" ? 3.5 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </DecorativeSvg>
  );
}
