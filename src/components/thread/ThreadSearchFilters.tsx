/** 検索欄を開いている間だけ、スレッドのタイトル領域に複数選択ボタンを並べる。 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import { THREAD_SEARCH_FILTERS, type ThreadSearchFilter } from "@/functions/thread/threadSearchFilters";

type Props = { width: number; selected: readonly ThreadSearchFilter[]; onToggle: (filter: ThreadSearchFilter) => void };

const GAP = 3;
const MAX_LABEL_LENGTH = Math.max(...THREAD_SEARCH_FILTERS.map((label) => label.length));

/** タイトル欄の実幅を等分し、最長のラベルに合わせて全ボタンの文字サイズを揃える。 */
export function ThreadSearchFilters({ width, selected, onToggle }: Props) {
  const compact = width > 0 && width < 172;
  const columns = compact ? 2 : THREAD_SEARCH_FILTERS.length;
  const buttonWidth = (width - GAP * (columns - 1)) / columns;
  const fontSize = Math.min(12, Math.max(9, Math.floor((buttonWidth - 2) / MAX_LABEL_LENGTH)));
  const { palette } = useAppTheme();
  return (
    <View style={[styles.row, compact && styles.compactRow]}>
      {THREAD_SEARCH_FILTERS.map((filter) => {
        const active = selected.includes(filter);
        return (
          <Pressable
            key={filter}
            accessibilityRole="button"
            accessibilityLabel={filter}
            accessibilityState={{ selected: active }}
            aria-pressed={active}
            onPress={() => onToggle(filter)}
            style={({ pressed }) => [
              styles.button,
              compact && styles.compactButton,
              {
                backgroundColor: active ? palette.link : withColorOpacity(palette.text, 0.09),
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.1}
              style={[styles.label, { fontSize, color: active ? palette.surface : palette.text }]}
            >
              {filter}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { width: "100%", maxWidth: 360, alignSelf: "center", flexDirection: "row", gap: GAP },
  compactRow: { flexWrap: "wrap" },
  compactButton: { flexBasis: "47%", height: 24 },
  button: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  label: { fontWeight: "700", textAlign: "center", maxWidth: "100%" },
});
