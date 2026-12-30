/** レスツリーと投稿者別レス一覧で、ポップアップの見出しと戻る・閉じる操作を共有する。 */
import { type LayoutChangeEvent, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { LINK_COLORS } from "@/constants/theme";

/** 見出しが半ピクセルで終わると、Yogaの絶対座標の丸めで一覧の実寸が1px変動する。 */
function popupHeaderHeight(height: number) {
  if (Platform.OS !== "android") return height;
  const density = PixelRatio.get();
  return Math.round(height * density) / density;
}

/** 投稿者別ポップアップの初期表示で、一覧に割り当てる高さの計算にも使う。 */
export const IDENTITY_POPUP_HEADER_HEIGHT = popupHeaderHeight(58);
export const TREE_POPUP_HEADER_HEIGHT = popupHeaderHeight(52);

type Props = {
  appearance: "tree" | "identity";
  title: string;
  caption?: string;
  closeLabel: string;
  onBack?: () => void;
  onClose: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
};

/** ポップアップごとの高さと情報量に合わせ、前の画面と閉じる操作を表示する。 */
export function ThreadPopupHeader({ appearance, title, caption, closeLabel, onBack, onClose, onLayout }: Props) {
  const { isDark } = useAppTheme();
  const identity = appearance === "identity";
  return (
    <View onLayout={onLayout} style={[styles.header, identity && styles.identityHeader, isDark && styles.headerDark]}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="前のポップアップへ戻る"
          hitSlop={8}
          onPress={onBack}
          style={styles.backButton}
        >
          <Text style={[styles.buttonText, isDark && styles.linkTextDark]}>戻る</Text>
        </Pressable>
      ) : null}
      <View style={[styles.titleArea, !identity && styles.treeTitleArea]}>
        <Text numberOfLines={1} style={[styles.title, identity && styles.identityTitle, isDark && styles.textDark]}>
          {title}
        </Text>
        {caption !== undefined ? (
          <Text style={[styles.caption, identity && styles.identityCaption, isDark && styles.secondaryTextDark]}>
            {caption}
          </Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        hitSlop={8}
        onPress={onClose}
        style={styles.closeButton}
      >
        <Text style={[styles.buttonText, isDark && styles.linkTextDark]}>閉じる</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: TREE_POPUP_HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 14,
    paddingRight: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#dbe3ec",
    backgroundColor: "#f8fafc",
  },
  identityHeader: { minHeight: IDENTITY_POPUP_HEADER_HEIGHT },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#11161f" },
  titleArea: { flex: 1, minWidth: 0 },
  treeTitleArea: { paddingVertical: 6 },
  title: { color: "#334155", fontSize: 14, fontWeight: "700" },
  identityTitle: { color: "#0f172a" },
  caption: { marginTop: 2, color: LIGHT_MODE_CONTRAST_COLORS.secondaryText, fontSize: 11 },
  identityCaption: { color: "#64748b" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  backButton: { minWidth: 52, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  closeButton: { minWidth: 64, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  buttonText: { color: "#2563eb", fontSize: 14, fontWeight: "700" },
  linkTextDark: { color: LINK_COLORS.dark },
});
