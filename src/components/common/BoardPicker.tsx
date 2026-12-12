import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";
import type { Board } from "@/functions/board/fetchBoards";

type Props = {
  boards: readonly Board[];
  emptyMessage?: string;
  onSelect: (board: Board) => void;
};

/** URLを見せず、板名の検索一覧から設定対象を選択する。 */
export function BoardPicker({ boards, emptyMessage, onSelect }: Props) {
  const { isDark } = useAppTheme();
  const [query, setQuery] = useState("");
  const filteredBoards = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return boards;
    return boards.filter((board) => board.name.toLocaleLowerCase().includes(normalizedQuery));
  }, [boards, query]);

  return (
    <View style={styles.screen}>
      <TextInput
        accessibilityLabel="設定する板を検索"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setQuery}
        placeholder="板名を検索"
        placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
        returnKeyType="search"
        style={[styles.search, isDark && styles.searchDark]}
        value={query}
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={filteredBoards}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(board) => board.url.replace(/\/+$/, "")}
        renderItem={({ item }) => (
          <Pressable
            accessibilityLabel={`${item.name}を設定する`}
            accessibilityRole="button"
            onPress={() => onSelect(item)}
            style={({ pressed }) => [styles.row, isDark && styles.rowDark, pressed && styles.pressed]}
          >
            <Text numberOfLines={1} style={[styles.name, isDark && styles.textDark]}>
              {item.name}
            </Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>
            {emptyMessage ??
              (boards.length === 0
                ? "選択できる板がありません。先に板一覧を開くか、お気に入り板を登録してください。"
                : "一致する板がありません。")}
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  search: {
    minHeight: 48,
    marginHorizontal: 16,
    marginTop: 12,
    paddingHorizontal: 14,
    borderRadius: 24,
    color: "#0f172a",
    backgroundColor: "#e9eef6",
  },
  searchDark: { color: "#f1f5f9", backgroundColor: "#202631" },
  list: { padding: 16, gap: 6 },
  row: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  rowDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  name: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 15, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  chevron: { marginLeft: 12, color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 24 },
  empty: { padding: 24, color: "#64748b", lineHeight: 20, textAlign: "center" },
  pressed: { opacity: 0.65 },
});
