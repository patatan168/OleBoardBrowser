/** 一覧と閲覧中の操作メニューで星の入力とドラッグ中の表示を共有する。 */
import { useRef, useState } from "react";
import { type GestureResponderEvent, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FAVORITE_COLORS, FAVORITE_LEVELS, type FavoriteLevel } from "@/functions/thread/threadFavorites";

const STAR_WIDTH = 44;
const STAR_ROW_WIDTH = STAR_WIDTH * FAVORITE_LEVELS.length;

/** 指が星列の左端を越えたら解除し、右端を越えたら星5を維持する。 */
function ratingAt(x: number, width: number): FavoriteLevel | 0 {
  if (x < 0) return 0;
  return FAVORITE_LEVELS[Math.min(FAVORITE_LEVELS.length - 1, Math.floor((x / width) * FAVORITE_LEVELS.length))];
}

/** 星の入力欄と、親のスクロールを止めるための操作状態を返す。 */
export function useThreadFavoritePicker(
  rating: FavoriteLevel | 0,
  onRate: (level: FavoriteLevel | 0) => void,
  { busy = false, useMenuColors = false }: { busy?: boolean; useMenuColors?: boolean } = {},
) {
  const { isDark, customColorsEnabled, palette } = useAppTheme();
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

  const picker = (
    <View style={styles.menuRow}>
      <View style={styles.ratingHeading}>
        <Text
          style={[
            styles.title,
            isDark && styles.textDark,
            useMenuColors && customColorsEnabled && { color: palette.text },
          ]}
        >
          お気に入り
        </Text>
        {rating ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="お気に入りを解除"
            disabled={busy}
            onPress={() => onRate(0)}
            style={styles.clearRatingButton}
          >
            <Text
              style={[
                styles.actionTitle,
                isDark && styles.actionTitleDark,
                useMenuColors && customColorsEnabled && { color: palette.link },
              ]}
            >
              解除
            </Text>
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
            if (dragLeft.current !== null) setPreview(ratingAt(nativeEvent.pageX - dragLeft.current, rowWidth.current));
          }}
          onResponderRelease={finishRating}
          onResponderTerminationRequest={() => false}
          onResponderTerminate={cancelRating}
        />
      </View>
    </View>
  );
  return { picker, dragging: preview !== null };
}
const styles = StyleSheet.create({
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  menuRow: {
    minHeight: 76,
    justifyContent: "center",
    paddingHorizontal: 18,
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
  actionTitle: { color: "#1d4ed8", fontSize: 16, fontWeight: "700" },
  actionTitleDark: { color: "#60a5fa" },
});
