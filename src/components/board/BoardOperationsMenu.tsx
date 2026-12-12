/** 板とスレッドの操作メニューで、共通の板操作と表示を管理する。 */
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionMenuModal } from "@/components/common/ActionMenuModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import type { Board } from "@/functions/board/fetchBoards";
import { BoardLocalRuleModal } from "./BoardLocalRuleModal";

type Action = {
  title: string;
  description: string;
  run: (() => void) | undefined;
  disabled?: boolean;
};

type Props = {
  visible: boolean;
  title: string;
  closeLabel: string;
  board: Board | null;
  leadingActions: readonly Action[];
  trailingActions?: readonly Action[];
  onOpenBoardSettings: () => void;
  onOpenNgSettings: () => void;
  onOpenAliasSettings: () => void;
  onClose: () => void;
};

/** 画面固有の操作の間に板設定を並べ、操作時はメニューを閉じてから遷移する。 */
export function BoardOperationsMenu({
  visible,
  title,
  closeLabel,
  board,
  leadingActions,
  trailingActions = [],
  onOpenBoardSettings,
  onOpenNgSettings,
  onOpenAliasSettings,
  onClose,
}: Props) {
  const { customColorsEnabled, isDark, palette } = useAppTheme();
  const [localRuleBoard, setLocalRuleBoard] = useState<Board | null>(null);

  const actions: Action[] = [
    ...leadingActions,
    {
      title: "この板のローカルルール",
      description: "掲示板が公開しているルールを確認します",
      run: board ? () => setLocalRuleBoard(board) : undefined,
    },
    {
      title: "板別設定",
      description: "この掲示板の名前・メール・検索候補を設定します",
      run: onOpenBoardSettings,
    },
    { title: "NG設定", description: "この掲示板を対象にNGルールを設定します", run: onOpenNgSettings },
    { title: "名付け設定", description: "この掲示板の名前付けルールを設定します", run: onOpenAliasSettings },
    ...trailingActions,
  ];

  return (
    <>
      <ActionMenuModal
        visible={visible}
        closeLabel={closeLabel}
        isDark={isDark}
        onClose={onClose}
        panelStyle={customColorsEnabled && { backgroundColor: palette.surface }}
      >
        <View
          style={[
            styles.heading,
            isDark && styles.headingDark,
            customColorsEnabled && { backgroundColor: palette.background },
          ]}
        >
          <Text style={[styles.title, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}>
            {title}
          </Text>
        </View>
        {actions.map((action) => (
          <Pressable
            key={action.title}
            accessibilityRole="button"
            accessibilityState={action.disabled === undefined ? undefined : { disabled: action.disabled }}
            disabled={action.disabled}
            onPress={() => {
              if (!action.run) return;
              onClose();
              action.run();
            }}
            style={({ pressed }) => [
              styles.action,
              isDark && styles.borderDark,
              pressed && (isDark ? styles.actionPressedDark : styles.actionPressed),
              action.disabled && styles.disabled,
            ]}
          >
            <Text
              style={[
                styles.actionTitle,
                isDark && styles.actionTitleDark,
                customColorsEnabled && { color: palette.link },
              ]}
            >
              {action.title}
            </Text>
            <Text
              style={[
                styles.actionDescription,
                isDark && styles.secondaryTextDark,
                customColorsEnabled && { color: palette.secondaryText },
              ]}
            >
              {action.description}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => [
            styles.cancel,
            isDark && styles.borderDark,
            pressed && (isDark ? styles.actionPressedDark : styles.actionPressed),
          ]}
        >
          <Text style={[styles.cancelText, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}>
            キャンセル
          </Text>
        </Pressable>
      </ActionMenuModal>
      <BoardLocalRuleModal board={localRuleBoard} onClose={() => setLocalRuleBoard(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 18, paddingVertical: 16, backgroundColor: "#f8fafc" },
  headingDark: { backgroundColor: "#11161f" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  borderDark: { borderTopColor: "#303846" },
  action: {
    minHeight: 68,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  actionTitle: { color: LINK_COLORS.light, fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  actionDescription: { marginTop: 3, color: "#64748b", fontSize: 12 },
  actionPressed: { backgroundColor: "#eff6ff" },
  actionPressedDark: { backgroundColor: "#252c38" },
  disabled: { opacity: 0.4 },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
});
