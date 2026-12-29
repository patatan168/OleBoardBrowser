/** 板一覧のカテゴリ名と表示中の板数を、ジャンプ先として選択する。 */
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import type { BoardCategoryLink } from "@/functions/board/boardListItems";
import { withColorOpacity } from "@/functions/settings/themeSettings";

const INITIAL_ROWS = 10;

type Props = {
  categories: readonly BoardCategoryLink[];
  currentKey: string;
  onClose: () => void;
  onSelect: (key: string) => void;
};

/** 一覧を覆う間だけ生成し、長い名前や文字拡大時にも折り返して表示する。 */
export function BoardCategoryMenu({ categories, currentKey, onClose, onSelect }: Props) {
  const { palette } = useAppTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = width / fontScale < 320 ? 1 : 2;
  const borderColor = withColorOpacity(palette.secondaryText, 0.24);
  const selection = withColorOpacity(palette.link, 0.1);
  const renderCategory = ({ name, key, count }: BoardCategoryLink) => {
    const selected = key === currentKey;
    return (
      <View key={key} style={[styles.cell, columns === 1 && styles.fullWidth]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name}、${count}板`}
          accessibilityState={{ selected }}
          onPress={() => onSelect(key)}
          style={({ pressed }) => [
            styles.option,
            {
              borderColor: selected ? palette.link : borderColor,
              backgroundColor: selected || pressed ? selection : palette.background,
            },
          ]}
        >
          <Text style={[styles.name, styles.label, { color: selected ? palette.link : palette.text }]}>{name}</Text>
          <Text style={[styles.count, { color: palette.secondaryText }]}>{count}板</Text>
        </Pressable>
      </View>
    );
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <SafeAreaView edges={["bottom", "left", "right"]} style={[styles.sheet, { backgroundColor: palette.surface }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
              カテゴリへ移動
            </Text>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
              <Text style={[styles.label, { color: palette.link }]}>閉じる</Text>
            </Pressable>
          </View>
          {categories.length <= INITIAL_ROWS * columns ? (
            <ScrollView contentContainerStyle={[styles.grid, styles.wrap]} keyboardShouldPersistTaps="handled">
              {categories.map(renderCategory)}
            </ScrollView>
          ) : (
            <FlatList
              key={columns}
              data={categories}
              numColumns={columns}
              initialNumToRender={INITIAL_ROWS}
              maxToRenderPerBatch={6}
              windowSize={3}
              contentContainerStyle={styles.grid}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => renderCategory(item)}
            />
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.4)" },
  sheet: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    maxHeight: "85%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingTop: 6 },
  title: { flex: 1, fontSize: 18, fontWeight: "700" },
  close: { paddingHorizontal: 16, minHeight: 48, justifyContent: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  grid: { paddingHorizontal: 12, paddingBottom: 16 },
  cell: { width: "50%", padding: 4 },
  fullWidth: { width: "100%" },
  option: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  name: { flex: 1 },
  label: { fontSize: 14, fontWeight: "700" },
  count: { fontSize: 12 },
});
