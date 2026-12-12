/** 全閲覧画面でフッター位置を共有し、残りの領域を本文・一覧へ割り当てる。 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { FooterMenu, type FooterMenuAction } from "./FooterMenu";

type Props = {
  children: ReactNode;
  actions?: FooterMenuAction[];
  displayMode: "text" | "icon";
  cacheAndroidFooterDrawing?: boolean;
};

/** 左右の操作列は省幅のアイコン表示に固定し、下部配置は表示設定を使う。 */
export function FooterWorkspace({ children, actions, displayMode, cacheAndroidFooterDrawing }: Props) {
  const { width, height } = useWindowDimensions();
  const { settings } = useAppThemeSettings();
  const vertical = width > height && settings.landscapeFooterPosition !== "bottom";
  return (
    <View
      style={[
        styles.workspace,
        vertical && styles.side,
        vertical && settings.landscapeFooterPosition === "left" && styles.left,
      ]}
    >
      {children}
      <FooterMenu
        actions={actions}
        cacheAndroidDrawing={cacheAndroidFooterDrawing}
        displayMode={vertical ? "icon" : displayMode}
        vertical={vertical}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  workspace: { flex: 1, minWidth: 0, minHeight: 0 },
  side: { flexDirection: "row" },
  left: { flexDirection: "row-reverse" },
});
