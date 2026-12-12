/** 板の長押し操作とローカルルール画面を開く処理を管理する。 */
import * as Clipboard from "expo-clipboard";
import { Fragment, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BoardLocalRuleModal } from "@/components/board/BoardLocalRuleModal";
import { ActionMenuModal } from "@/components/common/ActionMenuModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import { formatBoardForClipboard } from "@/functions/board/boardClipboard";
import type { Board } from "@/functions/board/fetchBoards";

type Props = {
  board: Board | null;
  favorite: boolean;
  onToggleFavorite: () => void;
  onClose: () => void;
};

/**
 * 板行の長押しから、お気に入りの切替、板情報のコピー、ローカルルールの表示を提供する。
 * @param props 対象板、お気に入り状態、操作処理。
 * @returns 板が選択されている間だけ表示する操作メニュー。
 */
export function BoardActionMenu({ board, favorite, onToggleFavorite, onClose }: Props) {
  const { isDark } = useAppTheme();
  const [localRuleBoard, setLocalRuleBoard] = useState<Board | null>(null);

  /** 板名とURLをクリップボードへ保存し、操作メニューを閉じる。 */
  const copyBoardInfo = () => {
    if (!board) return;
    void Clipboard.setStringAsync(formatBoardForClipboard(board)).catch(() => undefined);
    onClose();
  };

  /** 対象板を保持して操作メニューを閉じ、ローカルルールを開く。 */
  const openLocalRule = () => {
    if (!board) return;
    setLocalRuleBoard(board);
    onClose();
  };

  return (
    <Fragment>
      <ActionMenuModal visible={board !== null} closeLabel="板操作メニューを閉じる" isDark={isDark} onClose={onClose}>
        <View style={[styles.heading, isDark && styles.headingDark]}>
          <Text numberOfLines={2} style={[styles.title, isDark && styles.textDark]}>
            {board?.name}
          </Text>
          <Text numberOfLines={2} selectable style={[styles.url, isDark && styles.secondaryTextDark]}>
            {board?.url}
          </Text>
        </View>
        {[
          {
            id: "favorite",
            title: favorite ? "★ お気に入りから削除" : "☆ お気に入りへ追加",
            onPress: onToggleFavorite,
          },
          { id: "copy", title: "板名とURLをコピー", onPress: copyBoardInfo },
          { id: "rule", title: "この板のローカルルール", onPress: openLocalRule },
        ].map(({ id, title, onPress }) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            onPress={onPress}
            style={({ pressed }) => [
              styles.action,
              isDark && styles.borderDark,
              pressed && styles.actionPressed,
              isDark && pressed && styles.actionPressedDark,
            ]}
          >
            <Text style={[styles.actionTitle, isDark && styles.actionTitleDark]}>{title}</Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => [
            styles.cancel,
            isDark && styles.borderDark,
            pressed && styles.actionPressed,
            isDark && pressed && styles.actionPressedDark,
          ]}
        >
          <Text style={[styles.cancelText, isDark && styles.textDark]}>キャンセル</Text>
        </Pressable>
      </ActionMenuModal>
      <BoardLocalRuleModal board={localRuleBoard} onClose={() => setLocalRuleBoard(null)} />
    </Fragment>
  );
}

const styles = StyleSheet.create({
  heading: { padding: 18, backgroundColor: "#f8fafc" },
  headingDark: { backgroundColor: "#11161f" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  url: { marginTop: 5, color: "#64748b", fontSize: 12 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  borderDark: { borderTopColor: "#303846" },
  action: {
    minHeight: 60,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  actionTitle: { color: LINK_COLORS.light, fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  actionPressed: { backgroundColor: "#eff6ff" },
  actionPressedDark: { backgroundColor: "#252c38" },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
});
