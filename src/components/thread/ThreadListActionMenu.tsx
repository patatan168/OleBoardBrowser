/** スレッド一覧と履歴の長押し操作、履歴削除の確認を表示する。 */
import * as Clipboard from "expo-clipboard";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  type GestureResponderEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import type { Thread } from "@/functions/thread/fetchThreads";
import { formatThreadForClipboard } from "@/functions/thread/threadClipboard";
import { FAVORITE_COLORS, FAVORITE_LEVELS, type FavoriteLevel } from "@/functions/thread/threadFavorites";

import { ThreadHistoryDeleteConfirmation } from "./ThreadHistoryDeleteConfirmation";

export type ThreadActionTarget = Pick<Thread, "title" | "url" | "responseCount"> & { boardUrl?: string };

type Props = {
  thread: ThreadActionTarget | null;
  hasHistory: boolean;
  busy: boolean;
  rating: FavoriteLevel | 0;
  onRate: (level: FavoriteLevel | 0) => void;
  onMoveToArchive: () => void;
  onDeleteHistory: () => void;
  onSearchNextThread?: () => void;
  onAddTitleNg?: () => void;
  onClose: () => void;
};

const STAR_WIDTH = 44;
const STAR_ROW_WIDTH = STAR_WIDTH * FAVORITE_LEVELS.length;

/** 指が星列の左端を越えたら解除し、右端を越えたら星5を維持する。 */
function ratingAt(x: number, width: number): FavoriteLevel | 0 {
  if (x < 0) return 0;
  return FAVORITE_LEVELS[Math.min(FAVORITE_LEVELS.length - 1, Math.floor((x / width) * FAVORITE_LEVELS.length))];
}

/** スレッド一覧と閲覧履歴で共用する長押し操作メニューを提供する。 */
export function ThreadListActionMenu({
  thread,
  hasHistory,
  rating,
  onRate,
  busy,
  onMoveToArchive,
  onDeleteHistory,
  onSearchNextThread,
  onAddTitleNg,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  const [preview, setPreview] = useState<FavoriteLevel | 0 | null>(null);
  const rowWidth = useRef(STAR_ROW_WIDTH);
  const dragLeft = useRef<number | null>(null);
  const shownRating = preview ?? rating;
  const markerColor = shownRating ? FAVORITE_COLORS[shownRating] : undefined;

  /** 同じ指で列外まで追跡できるよう、開始時の画面座標を基準にする。 */
  function beginRating(event: GestureResponderEvent) {
    const { locationX, pageX } = event.nativeEvent;
    dragLeft.current = pageX - locationX;
    setPreview(ratingAt(locationX, rowWidth.current));
  }

  /** 割り込み時には仮の点灯だけを取り消す。 */
  function cancelRating() {
    dragLeft.current = null;
    setPreview(null);
  }

  /** 最終位置の評価を一度だけ確定する。 */
  function finishRating(event: GestureResponderEvent) {
    // Webでは閉じたメニューの背後へタッチ後の合成クリックが届くのを防ぐ。
    if (Platform.OS === "web") event.preventDefault();
    const left = dragLeft.current;
    cancelRating();
    if (left !== null && !busy) onRate(ratingAt(event.nativeEvent.pageX - left, rowWidth.current));
  }

  /** 選択中スレッドの閲覧URLを指定の形式でクリップボードへコピーする。 */
  const copyThreadInfo = (target: "url" | "titleAndUrl") => {
    if (!thread || busy) return;
    void Clipboard.setStringAsync(formatThreadForClipboard(thread, target)).catch(() => undefined);
    onClose();
  };

  /** 確認表示を優先し、通常時だけ操作メニュー全体を閉じる。 */
  const handleRequestClose = () => {
    if (busy) return;
    if (deleteConfirmVisible) setDeleteConfirmVisible(false);
    else onClose();
  };

  const actions: {
    title: string;
    description: string;
    onPress?: () => void;
    showsProgress?: boolean;
    destructive?: boolean;
  }[] = [
    {
      title: "スレッドタイトルとURLをコピー",
      description: "タイトルと通常のスレッドURLを2行でコピーします",
      onPress: () => copyThreadInfo("titleAndUrl"),
    },
    {
      title: "スレッドのURLだけコピー",
      description: "このスレッドを開くURLをコピーします",
      onPress: () => copyThreadInfo("url"),
    },
    {
      title: "次スレを検索",
      description: "レス内のURLと板のスレッド一覧から候補を探します",
      onPress: onSearchNextThread,
    },
    {
      title: "スレタイをNGに設定",
      description: "タイトルを入力済みのNG設定を開きます",
      onPress: onAddTitleNg,
    },
    {
      title: "DATアーカイブへ移動",
      description: hasHistory
        ? "最新DATをアーカイブへ保存し、閲覧履歴とキャッシュを削除します"
        : "最新DATを取得してDATアーカイブへ保存します",
      onPress: onMoveToArchive,
      showsProgress: true,
    },
    {
      title: "閲覧履歴を削除",
      description: "このスレッドの履歴と保存済みDATを削除します",
      onPress: hasHistory ? () => setDeleteConfirmVisible(true) : undefined,
      destructive: true,
    },
  ];

  return (
    <Modal visible={thread !== null} transparent animationType="fade" onRequestClose={handleRequestClose}>
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.overlay, popupLayout.overlayStyle]}>
          <Pressable
            accessibilityLabel="スレッド操作メニューを閉じる"
            accessibilityRole="button"
            disabled={busy}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityViewIsModal style={[styles.menu, popupLayout.panelStyle, isDark && styles.menuDark]}>
            <View style={[styles.heading, isDark && styles.headingDark]}>
              <Text numberOfLines={3} style={[styles.title, isDark && styles.textDark]}>
                {thread?.title}
              </Text>
            </View>
            <ScrollView bounces={false} scrollEnabled={preview === null}>
              <View style={styles.menuRow}>
                <View style={styles.ratingHeading}>
                  <Text style={[styles.title, isDark && styles.textDark]}>お気に入り</Text>
                  {rating ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="お気に入りを解除"
                      disabled={busy}
                      onPress={() => onRate(0)}
                      style={styles.clearRatingButton}
                    >
                      <Text style={[styles.actionTitle, isDark && styles.actionTitleDark]}>解除</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View
                  style={styles.ratingRow}
                  onLayout={({ nativeEvent }) => {
                    if (nativeEvent.layout.width > 0) rowWidth.current = nativeEvent.layout.width;
                  }}
                >
                  {FAVORITE_LEVELS.map((level) => (
                    <Pressable
                      key={level}
                      accessibilityRole="button"
                      accessibilityLabel={`星${level}に設定`}
                      accessibilityState={{ selected: rating === level }}
                      disabled={busy}
                      onPress={() => onRate(level)}
                      style={styles.starButton}
                    >
                      <Text
                        style={[
                          styles.star,
                          isDark && styles.textDark,
                          level <= shownRating && { color: markerColor },
                          preview !== null &&
                            level <= shownRating && {
                              textShadowColor: markerColor,
                              textShadowOffset: { width: 0, height: 0 },
                              textShadowRadius: 4,
                            },
                        ]}
                      >
                        {level <= shownRating ? "★" : "☆"}
                      </Text>
                    </Pressable>
                  ))}
                  <View
                    accessible={false}
                    importantForAccessibility="no"
                    style={[StyleSheet.absoluteFill, Platform.OS === "web" && styles.webDrag]}
                    onStartShouldSetResponder={({ nativeEvent }) => !busy && nativeEvent.touches.length === 1}
                    onResponderGrant={beginRating}
                    onResponderStart={({ nativeEvent }) => {
                      if (nativeEvent.touches.length > 1) cancelRating();
                    }}
                    onResponderMove={({ nativeEvent }) => {
                      if (dragLeft.current !== null)
                        setPreview(ratingAt(nativeEvent.pageX - dragLeft.current, rowWidth.current));
                    }}
                    onResponderRelease={finishRating}
                    onResponderTerminationRequest={() => false}
                    onResponderTerminate={cancelRating}
                  />
                </View>
              </View>
              {actions.map(({ title, description, onPress, showsProgress, destructive }) => {
                if (!onPress) return null;
                const label = (
                  <Text
                    style={
                      destructive
                        ? [styles.deleteActionTitle, isDark && styles.deleteActionTitleDark]
                        : [styles.actionTitle, isDark && styles.actionTitleDark]
                    }
                  >
                    {title}
                  </Text>
                );
                return (
                  <Pressable
                    key={title}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={onPress}
                    style={({ pressed }) => [
                      styles.menuRow,
                      styles.action,
                      isDark && styles.borderDark,
                      pressed && (isDark ? styles.actionPressedDark : styles.actionPressed),
                      busy && !destructive && styles.disabled,
                    ]}
                  >
                    {showsProgress ? (
                      <View style={styles.actionTitleRow}>
                        {label}
                        {busy ? <ActivityIndicator size="small" /> : null}
                      </View>
                    ) : (
                      label
                    )}
                    <Text style={[styles.actionDescription, isDark && styles.secondaryTextDark]}>{description}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                disabled={busy}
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
            </ScrollView>
          </View>
          {deleteConfirmVisible ? (
            <ThreadHistoryDeleteConfirmation
              busy={busy}
              onCancel={() => setDeleteConfirmVisible(false)}
              onConfirm={onDeleteHistory}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  overlay: { flex: 1, justifyContent: "flex-end", padding: 12 },
  menu: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "92%",
    alignSelf: "center",
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: "#fff",
    elevation: 12,
  },
  menuDark: { backgroundColor: "#171c26" },
  heading: { padding: 18, backgroundColor: "#f8fafc" },
  headingDark: { backgroundColor: "#11161f" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  borderDark: { borderTopColor: "#303846" },
  menuRow: {
    minHeight: 76,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  action: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  ratingHeading: { minHeight: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  ratingRow: {
    width: STAR_ROW_WIDTH,
    maxWidth: "100%",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  starButton: { width: STAR_WIDTH, flexShrink: 1, minHeight: 32, alignItems: "center", justifyContent: "center" },
  clearRatingButton: { minWidth: 44, minHeight: 24, alignItems: "center", justifyContent: "center" },
  webDrag: { touchAction: "none", userSelect: "none", cursor: "pointer" },
  star: { color: "#835c08", fontSize: 22, lineHeight: 24 },
  actionTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionTitle: { color: "#1d4ed8", fontSize: 16, fontWeight: "700" },
  actionTitleDark: { color: "#60a5fa" },
  deleteActionTitle: { color: "#dc2626", fontSize: 16, fontWeight: "700" },
  deleteActionTitleDark: { color: FEEDBACK_COLORS.dark.danger },
  actionDescription: { marginTop: 4, color: "#64748b", fontSize: 12, lineHeight: 18 },
  actionPressed: { backgroundColor: "#f1f5f9" },
  actionPressedDark: { backgroundColor: "#252c38" },
  disabled: { opacity: 0.55 },
  cancel: {
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  cancelText: { color: "#334155", fontSize: 15, fontWeight: "700" },
});
