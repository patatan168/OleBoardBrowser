import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import { getBoardLocalRuleUrl } from "@/functions/board/boardLocalRule";
import { fetchBoardLocalRule } from "@/functions/board/fetchBoardLocalRule";
import type { Board } from "@/functions/board/fetchBoards";
import { openExternalUrl } from "@/functions/common/openExternalUrl";

const URL_PATTERN = /https?:\/\/[^\s）]+/gi;

type Props = {
  board: Board | null;
  onClose: () => void;
};

type RuleState =
  | { type: "idle" | "loading" }
  | { type: "loaded"; text: string }
  | { type: "unavailable" }
  | { type: "error"; message: string };

/** ローカルルール本文中のURLを押下可能なテキストとして描画する。 */
function renderRuleText(text: string, linkColor: string) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0];
    const start = match.index;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <Text
        accessibilityRole="link"
        key={`${url}-${start}`}
        onPress={() => void openExternalUrl(url)}
        style={{ color: linkColor }}
      >
        {url}
      </Text>,
    );
    cursor = start + url.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

/**
 * 板が公開するhead.txtを取得し、ローカルルールを全画面表示する。
 * @param props 対象板と終了処理。
 * @returns ローカルルール画面。
 */
export function BoardLocalRuleModal({ board, onClose }: Props) {
  const { isDark } = useAppTheme();
  const [state, setState] = useState<RuleState>({ type: "idle" });
  const activeRequestRef = useRef<AbortController | null>(null);

  /** 現在の対象板に対する取得を開始し、直前の要求があれば中断する。 */
  const loadRule = useCallback(() => {
    activeRequestRef.current?.abort();
    if (!board) {
      setState({ type: "idle" });
      return;
    }
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setState({ type: "loading" });
    fetchBoardLocalRule(board.url, controller.signal).then(
      (text) => setState(text ? { type: "loaded", text } : { type: "unavailable" }),
      (reason: unknown) => {
        if (controller.signal.aborted) return;
        setState({ type: "error", message: reason instanceof Error ? reason.message : "取得に失敗しました" });
      },
    );
  }, [board]);

  useEffect(() => {
    loadRule();
    return () => activeRequestRef.current?.abort();
  }, [loadRule]);

  const linkColor = isDark ? LINK_COLORS.dark : LINK_COLORS.light;

  return (
    <Modal visible={board !== null} animationType="slide" onRequestClose={onClose}>
      <OuterThemedSafeAreaView style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.header, isDark && styles.headerDark]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="ローカルルールを閉じる"
            onPress={onClose}
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, { color: linkColor }]}>
              ‹
            </Text>
          </Pressable>
          <View style={styles.headerText}>
            <Text numberOfLines={1} style={[styles.title, isDark && styles.primaryTextDark]}>
              ローカルルール
            </Text>
            <Text numberOfLines={1} style={[styles.boardName, isDark && styles.secondaryTextDark]}>
              {board?.name}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        {state.type === "loading" || state.type === "idle" ? (
          <ActivityIndicator accessibilityLabel="ローカルルールを取得中" size="large" style={styles.centered} />
        ) : state.type === "loaded" ? (
          <ScrollView contentContainerStyle={styles.content}>
            <Text selectable style={[styles.ruleText, isDark && styles.primaryTextDark]}>
              {renderRuleText(state.text, linkColor)}
            </Text>
            {board ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void openExternalUrl(getBoardLocalRuleUrl(board.url))}
                style={({ pressed }) => [styles.sourceButton, pressed && styles.pressed]}
              >
                <Text style={[styles.sourceButtonText, { color: linkColor }]}>元のhead.txtを開く</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        ) : (
          <View style={styles.centered}>
            <Text style={[styles.stateText, isDark && styles.secondaryTextDark]}>
              {state.type === "unavailable"
                ? "この板はローカルルールを公開していません。"
                : state.type === "error"
                  ? state.message
                  : "ローカルルールを取得できませんでした。"}
            </Text>
            {state.type === "error" ? (
              <Pressable
                accessibilityRole="button"
                onPress={loadRule}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <Text style={styles.retryText}>再読み込み</Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  containerDark: { backgroundColor: "#11161f" },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#dbe3ec",
    backgroundColor: "#fff",
  },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#171c26" },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeIcon: { fontSize: 34, lineHeight: 38 },
  headerText: { flex: 1, minWidth: 0, alignItems: "center" },
  title: { color: "#0f172a", fontSize: 18, fontWeight: "700" },
  boardName: { marginTop: 2, color: "#64748b", fontSize: 12 },
  headerSpacer: { width: 64 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { padding: 20, paddingBottom: 48 },
  ruleText: { color: "#0f172a", fontSize: 15, lineHeight: 24 },
  stateText: { color: "#475569", fontSize: 14, lineHeight: 22, textAlign: "center" },
  retryButton: {
    marginTop: 20,
    borderRadius: 10,
    backgroundColor: "#2563eb",
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  retryText: { color: "#fff", fontSize: 14, fontWeight: "700" },
  sourceButton: { alignSelf: "flex-start", marginTop: 28, paddingVertical: 10 },
  sourceButtonText: { fontSize: 14, fontWeight: "700" },
  primaryTextDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  pressed: { opacity: 0.55 },
});
