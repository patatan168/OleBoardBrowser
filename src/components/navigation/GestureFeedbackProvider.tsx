/** 画面が切り替わってもジェスチャーの移動先を短時間表示する。 */
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { type GestureAction, type GestureFeedback, updateGestureFeedback } from "./gestureFeedbackState";

const FeedbackContext = createContext<(owner: symbol, action: GestureAction | null, completed?: boolean) => void>(
  () => {},
);
const destinations = {
  up: { label: "末尾へ", path: "M4 21h16 M12 3v13 M6 10l6 6 6-6" },
  down: { label: "先頭へ", path: "M4 3h16 M12 21V8 M6 14l6-6 6 6" },
  back: { label: "前へ", path: "M21 12H3m8-8-8 8 8 8" },
  forward: { label: "次へ", path: "M3 12h18m-8-8 8 8-8 8" },
} satisfies Record<GestureAction, { label: string; path: string }>;

/** 認識器ごとの予告を更新し、アンマウント時に操作途中の表示を取り消す。 */
export function useGestureFeedback() {
  const send = useContext(FeedbackContext);
  const [owner] = useState(() => Symbol());
  const show = useCallback(
    (action: GestureAction | null, completed = false) => send(owner, action, completed),
    [owner, send],
  );
  useEffect(() => () => show(null), [show]);
  return show;
}

/** 操作を遮らない半透明の表示をフッターの上に重ね、完了から1.2秒後に閉じる。 */
export function GestureFeedbackProvider({ children }: PropsWithChildren) {
  const [feedback, setFeedback] = useState<GestureFeedback | null>(null);
  const { isDark } = useAppTheme();
  const { bottom } = useSafeAreaInsets();
  const send = useCallback((owner: symbol, action: GestureAction | null, completed = false) => {
    setFeedback((current) => updateGestureFeedback(current, owner, action, completed));
  }, []);
  useEffect(() => {
    if (!feedback?.completed) return;
    const timer = setTimeout(() => setFeedback((current) => (current === feedback ? null : current)), 1200);
    return () => clearTimeout(timer);
  }, [feedback]);
  return (
    <FeedbackContext.Provider value={send}>
      {children}
      {feedback && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.badge, { bottom: bottom + 60 }, isDark && styles.dark]}
        >
          <View style={styles.destination}>
            <Svg width={24} height={24} viewBox="0 0 24 24" aria-hidden>
              <Path
                d={destinations[feedback.action].path}
                fill="none"
                stroke={isDark ? styles.lightText.color : styles.label.color}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
            <Text style={[styles.label, isDark && styles.lightText]}>{destinations[feedback.action].label}</Text>
          </View>
          {!feedback.completed && <Text style={[styles.hint, isDark && styles.lightText]}>指を離して移動</Text>}
        </View>
      )}
    </FeedbackContext.Provider>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    alignSelf: "center",
    zIndex: 100,
    alignItems: "center",
    borderRadius: 16,
    paddingHorizontal: 15,
    paddingVertical: 6,
    backgroundColor: "rgba(245,248,252,0.82)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(90,110,130,0.4)",
  },
  dark: { backgroundColor: "rgba(15,23,42,0.82)" },
  destination: { flexDirection: "row", alignItems: "center", gap: 6 },
  label: { fontSize: 16, color: "#143859", fontWeight: "700" },
  hint: { fontSize: 11, color: "#334155" },
  lightText: { color: "#f1f5f9" },
});
