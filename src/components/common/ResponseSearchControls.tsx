import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import {
  type FavoriteResponseSearch,
  formatFavoriteResponseSearch,
  getFavoriteResponseSearchKey,
} from "@/functions/common/favoriteSearch";

type RegexToggleProps = {
  enabled: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
};

/** 入力全体を正規表現として扱う検索モードを切り替える。 */
export function SearchRegexModeToggle({ enabled, disabled = false, onChange }: RegexToggleProps) {
  const { isDark } = useAppTheme();
  return (
    <Pressable
      accessibilityLabel={`正規表現検索を${enabled ? "無効" : "有効"}にする`}
      accessibilityRole="button"
      accessibilityState={{ selected: enabled, disabled }}
      disabled={disabled}
      onPress={() => onChange(!enabled)}
      style={({ pressed }) => [
        styles.modeButton,
        isDark && styles.modeButtonDark,
        enabled && styles.modeButtonActive,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[styles.modeLabel, isDark && styles.textDark, enabled && styles.activeText]}
      >
        .*
      </Text>
    </Pressable>
  );
}

type BookmarkButtonProps = {
  active: boolean;
  disabled?: boolean;
  saving?: boolean;
  onPress: () => void;
};

/** 現在の検索条件をお気に入りへ追加・削除する。 */
export function SearchBookmarkButton({ active, disabled = false, saving = false, onPress }: BookmarkButtonProps) {
  const { isDark } = useAppTheme();
  return (
    <Pressable
      accessibilityLabel={active ? "現在の検索をお気に入りから削除" : "現在の検索をお気に入りへ追加"}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled: disabled || saving }}
      disabled={disabled || saving}
      onPress={onPress}
      style={({ pressed }) => [
        styles.bookmarkButton,
        isDark && styles.modeButtonDark,
        active && styles.bookmarkButtonActive,
        isDark && active && styles.bookmarkButtonActiveDark,
        (disabled || saving) && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <Text
        allowFontScaling={false}
        style={[
          styles.bookmarkLabel,
          isDark && styles.bookmarkLabelDark,
          active && styles.bookmarkLabelActive,
          isDark && active && styles.bookmarkLabelActiveDark,
        ]}
      >
        {active ? "★" : "☆"}
      </Text>
    </Pressable>
  );
}

type FavoriteListProps = {
  favorites: readonly FavoriteResponseSearch[];
  disabled?: boolean;
  onSelect: (favorite: FavoriteResponseSearch) => void;
};

/** お気に入り検索を、件数付きで開閉できる縦型一覧として表示する。 */
export function FavoriteResponseSearchList({ favorites, disabled = false, onSelect }: FavoriteListProps) {
  const { isDark } = useAppTheme();
  const [expanded, setExpanded] = useState(false);
  if (favorites.length === 0) return null;
  return (
    <View style={[styles.favoriteSection, isDark && styles.favoriteSectionDark]}>
      <Pressable
        accessibilityLabel={`お気に入り検索${favorites.length}件の一覧を${expanded ? "閉じる" : "開く"}`}
        accessibilityRole="button"
        accessibilityState={{ expanded, disabled }}
        disabled={disabled}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.favoriteHeader, disabled && styles.disabled, pressed && styles.pressed]}
      >
        <View style={styles.favoriteHeaderCopy}>
          <Text style={[styles.favoriteTitle, isDark && styles.textDark]}>お気に入り検索</Text>
          <Text style={[styles.favoriteCount, isDark && styles.secondaryTextDark]}>{favorites.length}件</Text>
        </View>
        <Text style={[styles.favoriteHeaderAction, isDark && styles.favoriteHeaderActionDark]}>
          {expanded ? "閉じる ︿" : "一覧を開く ﹀"}
        </Text>
      </Pressable>
      {expanded ? (
        <ScrollView
          contentContainerStyle={styles.favoriteListContent}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          showsVerticalScrollIndicator={favorites.length > 4}
          style={styles.favoriteList}
        >
          {favorites.map((favorite, index) => (
            <Pressable
              accessibilityLabel={`お気に入り検索「${formatFavoriteResponseSearch(favorite)}」を適用`}
              accessibilityRole="button"
              disabled={disabled}
              key={getFavoriteResponseSearchKey(favorite)}
              onPress={() => {
                onSelect(favorite);
                setExpanded(false);
              }}
              style={({ pressed }) => [
                styles.favoriteItem,
                index < favorites.length - 1 && styles.favoriteItemBorder,
                isDark && index < favorites.length - 1 && styles.favoriteItemBorderDark,
                isDark && styles.favoriteItemDark,
                disabled && styles.disabled,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.favoriteItemCopy}>
                <Text numberOfLines={2} style={[styles.favoriteQuery, isDark && styles.textDark]}>
                  {favorite.query}
                </Text>
                <Text style={[styles.favoriteMode, isDark && styles.secondaryTextDark]}>
                  {favorite.regexMode ? "正規表現" : favorite.orMode ? "OR検索" : "AND検索"}
                </Text>
              </View>
              <Text style={[styles.favoriteApply, isDark && styles.favoriteApplyDark]}>適用 ›</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  modeButton: {
    minWidth: 46,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  modeButtonDark: { backgroundColor: "#303846" },
  modeButtonActive: { backgroundColor: "#2563eb" },
  modeLabel: { color: "#475569", fontSize: 15, fontWeight: "800" },
  activeText: { color: "#fff" },
  bookmarkButton: {
    minWidth: 44,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  bookmarkButtonActive: { backgroundColor: "#fef3c7" },
  bookmarkButtonActiveDark: { backgroundColor: "#422006" },
  bookmarkLabel: { color: "#64748b", fontSize: 22, lineHeight: 25 },
  bookmarkLabelDark: { color: "#cbd5e1" },
  bookmarkLabelActive: { color: "#d97706" },
  bookmarkLabelActiveDark: { color: "#fcd34d" },
  favoriteSection: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  favoriteSectionDark: { borderColor: "#3b4554", backgroundColor: "#171c26" },
  favoriteHeader: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  favoriteHeaderCopy: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 7 },
  favoriteTitle: { color: "#334155", fontSize: 13, fontWeight: "800" },
  favoriteCount: { color: "#64748b", fontSize: 11 },
  favoriteHeaderAction: { color: "#2563eb", fontSize: 12, fontWeight: "700" },
  favoriteHeaderActionDark: { color: "#93c5fd" },
  favoriteList: { maxHeight: 228, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#cbd5e1" },
  favoriteListContent: { paddingHorizontal: 10 },
  favoriteItem: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 4,
    paddingVertical: 9,
    backgroundColor: "#fff",
  },
  favoriteItemDark: { backgroundColor: "#171c26" },
  favoriteItemBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#e2e8f0" },
  favoriteItemBorderDark: { borderBottomColor: "#303846" },
  favoriteItemCopy: { flex: 1, minWidth: 0, gap: 3 },
  favoriteQuery: { color: "#1e293b", fontSize: 13, fontWeight: "700", lineHeight: 18 },
  favoriteMode: { color: "#64748b", fontSize: 10 },
  favoriteApply: { color: "#2563eb", fontSize: 12, fontWeight: "700" },
  favoriteApplyDark: { color: "#93c5fd" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.72 },
});
