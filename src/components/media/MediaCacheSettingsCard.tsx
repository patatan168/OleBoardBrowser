/** メディア別の容量保存、既定値への復元、キャッシュの一括削除を提供する。 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { useMediaCacheSettings } from "@/components/media/useMediaCacheSettings";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import {
  EDITABLE_MEDIA_CACHE_FIELDS,
  getMinimumMediaCacheCapacityMb,
  MAX_MEDIA_CACHE_CAPACITY_MB,
  MEDIA_CACHE_FIELDS,
  MIN_MEDIA_CACHE_CAPACITY_MB,
} from "@/functions/media/mediaCacheLimits";
/** 起動中の容量と保存済み容量を区別し、端末ごとのディスク上限を設定する。 */
export function MediaCacheSettingsCard() {
  const { isDark } = useAppTheme();
  const { limits, info, loaded, clearing, message, error, update, reset, clear } = useMediaCacheSettings();
  const pendingRestart =
    info?.managed && EDITABLE_MEDIA_CACHE_FIELDS.some(({ key }) => info.limits[key] !== limits[key]);
  return (
    <View style={[styles.card, isDark && styles.cardDark]}>
      <Text style={[styles.title, isDark && styles.textDark]}>画像・動画キャッシュ</Text>
      <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
        上限を超えると、古い画像・動画から自動で削除します。削除されたデータは、次に開くときに再取得します。
      </Text>
      {!loaded ? (
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>キャッシュ設定を確認中…</Text>
      ) : info?.managed ? (
        <>
          {EDITABLE_MEDIA_CACHE_FIELDS.map(({ key, label }) => (
            <View key={key} style={styles.capacityRow}>
              <Text style={[styles.label, isDark && styles.textDark]}>{label}</Text>
              <NumericStepper
                value={limits[key]}
                minimum={getMinimumMediaCacheCapacityMb(key)}
                maximum={MAX_MEDIA_CACHE_CAPACITY_MB}
                step={1}
                suffix="MB"
                decreaseLabel={`${label}キャッシュ容量を1MB減らす`}
                increaseLabel={`${label}キャッシュ容量を1MB増やす`}
                inputLabel={`${label}キャッシュ容量を入力`}
                onCommit={(value) => void update(key, value)}
              />
            </View>
          ))}
          {MEDIA_CACHE_FIELDS.filter(({ fixed }) => fixed).map(({ key, label, defaultMb }) => (
            <Text key={key} style={[styles.label, isDark && styles.textDark]}>
              {label}: {defaultMb}MB（固定）
            </Text>
          ))}
          <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
            画像・動画・アニメーション画像の原本は{MIN_MEDIA_CACHE_CAPACITY_MB}〜{MAX_MEDIA_CACHE_CAPACITY_MB}
            MBで指定できます。 変更はアプリを完全に終了し、起動し直すと反映されます。
          </Text>
          {pendingRestart && info?.managed ? (
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              {`現在適用中: 画像 ${info.limits.imageMb}MB・動画 ${info.limits.videoMb}MB・原本 ${info.limits.animatedOriginalMb}MB・動画サムネイル ${info.limits.videoThumbnailMb}MB`}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => void reset()}
            style={[styles.button, isDark && styles.buttonDark]}
          >
            <Text style={[styles.buttonText, isDark && styles.textDark]}>容量を既定に戻す</Text>
          </Pressable>
        </>
      ) : (
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
          Web版のHTTPキャッシュ容量はブラウザが管理します。
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={clearing || !info?.managed}
        onPress={() => void clear()}
        style={[
          styles.button,
          styles.clearButton,
          isDark && styles.buttonDark,
          (clearing || !info?.managed) && styles.disabled,
        ]}
      >
        <Text style={[styles.buttonText, styles.dangerText, isDark && styles.dangerTextDark]}>
          {clearing ? "削除中…" : "キャッシュを一括削除"}
        </Text>
      </Pressable>
      {message && (
        <Text style={[styles.description, styles.successText, isDark && styles.successTextDark]}>{message}</Text>
      )}
      {error && <Text style={[styles.dangerText, isDark && styles.dangerTextDark]}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12, borderRadius: 16, backgroundColor: "#fff" },
  cardDark: { backgroundColor: "#171c26", borderWidth: 1, borderColor: "#303846" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  label: { color: "#334155", fontSize: 13, fontWeight: "700" },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  capacityRow: { gap: 8 },
  button: {
    minHeight: 42,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#64748b",
  },
  buttonDark: { backgroundColor: "#202631", borderColor: "#64748b" },
  clearButton: { borderColor: FEEDBACK_COLORS.light.danger },
  buttonText: { color: "#334155", fontSize: 13, fontWeight: "700" },
  dangerText: { color: FEEDBACK_COLORS.light.error },
  dangerTextDark: { color: FEEDBACK_COLORS.dark.error },
  successText: { color: FEEDBACK_COLORS.light.success },
  successTextDark: { color: FEEDBACK_COLORS.dark.success },
  disabled: { opacity: 0.45 },
});
