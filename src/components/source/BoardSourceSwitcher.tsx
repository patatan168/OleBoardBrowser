import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { PhraseTitle } from "@/components/common/PhraseTitle";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import type { BbsSource } from "@/functions/source/sourceStorage";

type Props = {
  sources: BbsSource[];
  activeSourceId?: string;
  favoritesSelected: boolean;
  onSelectFavorites: () => void;
  onSelectSource: (source: BbsSource) => void;
};

/**
 * 現在の板一覧を明示し、縦一覧から切り替えられる選択UIを表示する。
 * @param props 掲示板一覧、現在の選択状態、切り替え処理。
 * @returns 板一覧の切り替えボタンと選択モーダル。
 */
export function BoardSourceSwitcher({
  sources,
  activeSourceId,
  favoritesSelected,
  onSelectFavorites,
  onSelectSource,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const [visible, setVisible] = useState(false);
  const activeSource = sources.find((source) => source.id === activeSourceId);
  const currentLabel = favoritesSelected ? "★ お気に入り" : (activeSource?.name ?? "掲示板を選択");

  /** お気に入り板一覧へ切り替え、選択画面を閉じる。 */
  const selectFavorites = () => {
    setVisible(false);
    onSelectFavorites();
  };

  /** 指定された掲示板の板一覧へ切り替え、選択画面を閉じる。 */
  const selectSource = (source: BbsSource) => {
    setVisible(false);
    onSelectSource(source);
  };

  return (
    <>
      <View
        style={[
          styles.bar,
          isDark && styles.barDark,
          applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
        ]}
      >
        <Pressable
          accessibilityLabel={`板一覧を切り替える。現在は${currentLabel}`}
          accessibilityRole="button"
          onPress={() => setVisible(true)}
          style={({ pressed }) => [
            styles.switchButton,
            isDark && styles.switchButtonDark,
            applySurfaceTheme && {
              backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.9 : 1),
            },
            pressed && styles.pressed,
            isDark && pressed && styles.pressedDark,
          ]}
        >
          <View style={styles.currentArea}>
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={[
                styles.caption,
                isDark && styles.captionDark,
                customColorsEnabled && { color: palette.secondaryText },
              ]}
            >
              表示中の板一覧
            </Text>
            <PhraseTitle
              maxFontSizeMultiplier={1.2}
              numberOfLines={2}
              style={[styles.currentLabel, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}
            >
              {currentLabel}
            </PhraseTitle>
          </View>
          <Text
            maxFontSizeMultiplier={1.2}
            numberOfLines={1}
            style={[styles.action, isDark && styles.actionDark, customColorsEnabled && { color: palette.link }]}
          >
            切り替え ▾
          </Text>
        </Pressable>
      </View>

      <Modal visible={visible} animationType="slide" onRequestClose={() => setVisible(false)}>
        <OuterThemedSafeAreaView style={[styles.modal, isDark && styles.modalDark]}>
          <View style={[styles.header, isDark && styles.borderDark]}>
            <Pressable
              accessibilityLabel="板一覧の切り替えを閉じる"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setVisible(false)}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.pressed,
                isDark && pressed && styles.pressedDark,
              ]}
            >
              <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.closeTextDark]}>
                ‹
              </Text>
            </Pressable>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              minimumFontScale={0.8}
              numberOfLines={1}
              style={[styles.title, isDark && styles.textDark]}
            >
              板一覧を切り替え
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          <Text style={[styles.hint, isDark && styles.captionDark]}>表示する掲示板を選択してください</Text>
          <FlatList
            data={sources}
            keyExtractor={(source) => source.id}
            ListHeaderComponent={
              <SourceOption
                label="★ お気に入り"
                selected={favoritesSelected}
                isDark={isDark}
                onPress={selectFavorites}
              />
            }
            renderItem={({ item }) => (
              <SourceOption
                label={item.name}
                selected={!favoritesSelected && item.id === activeSourceId}
                isDark={isDark}
                onPress={() => selectSource(item)}
              />
            )}
          />
        </OuterThemedSafeAreaView>
      </Modal>
    </>
  );
}

type SourceOptionProps = {
  label: string;
  selected: boolean;
  isDark: boolean;
  onPress: () => void;
};

/** 板一覧の選択肢を、選択状態が分かる一行として表示する。 */
function SourceOption({ label, selected, isDark, onPress }: SourceOptionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        isDark && styles.optionDark,
        isDark && styles.borderDark,
        selected && styles.optionSelected,
        isDark && selected && styles.optionSelectedDark,
        pressed && styles.pressed,
        isDark && pressed && styles.pressedDark,
      ]}
    >
      <PhraseTitle maxFontSizeMultiplier={1.2} numberOfLines={2} style={[styles.optionText, isDark && styles.textDark]}>
        {label}
      </PhraseTitle>
      <Text accessibilityElementsHidden style={[styles.check, !selected && styles.checkHidden]}>
        ✓
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#f8fafc",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  barDark: { backgroundColor: "#0b0f16", borderBottomColor: "#303846" },
  switchButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 12,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  switchButtonDark: { backgroundColor: "#252c38" },
  currentArea: { flex: 1, minWidth: 0, gap: 1 },
  caption: { color: "#64748b", fontSize: 11 },
  captionDark: { color: "#a8b3c4" },
  currentLabel: { color: "#0f172a", fontSize: 15, fontWeight: "700" },
  action: { flexShrink: 0, color: "#1d4ed8", fontSize: 13, fontWeight: "700" },
  actionDark: { color: "#93c5fd" },
  modal: { flex: 1, backgroundColor: "#f8fafc" },
  modalDark: { backgroundColor: "#0b0f16" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeIcon: { color: "#2563eb", fontSize: 34, lineHeight: 38 },
  title: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 18, fontWeight: "700", textAlign: "center" },
  headerSpacer: { width: 64 },
  closeTextDark: { color: "#93c5fd" },
  hint: { paddingHorizontal: 16, paddingVertical: 12, color: "#64748b", fontSize: 13 },
  option: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    gap: 12,
    backgroundColor: "#fff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  optionSelected: { backgroundColor: "#eff6ff" },
  optionDark: { backgroundColor: "#151a23" },
  optionSelectedDark: { backgroundColor: "#172554" },
  optionText: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 16, fontWeight: "600" },
  check: { color: "#2563eb", fontSize: 20, fontWeight: "800" },
  checkHidden: { opacity: 0 },
  textDark: { color: "#f1f5f9" },
  borderDark: { borderBottomColor: "#303846" },
  pressed: { backgroundColor: "#dbeafe" },
  pressedDark: { backgroundColor: "#252c38" },
});
