import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { MediaViewerModal } from "@/components/media/MediaViewerModal";
import { DisplayProtectionModal } from "@/components/settings/DisplayProtectionModal";
import { HomeListScrollTestPanel } from "@/components/settings/HomeListScrollTestPanel";
import { PullUpRefreshTestPanel } from "@/components/settings/PullUpRefreshTestPanel";
import { ResponseLayoutTestPanel } from "@/components/settings/ResponseLayoutTestPanel";
import { ThreadLayoutAuditPanel } from "@/components/settings/ThreadLayoutAuditPanel";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { ResponseLayoutTestOptions } from "@/functions/thread/responseLayoutTestData";
import {
  clearThreadLayoutTrace,
  getThreadLayoutTraceStatus,
  shareThreadLayoutTrace,
} from "@/functions/thread/threadLayoutTrace";
import { MAX_THREAD_LAYOUT_TRACE_BYTES } from "@/functions/thread/threadLayoutTracePolicy";

type Props = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
  responseLayoutTestOptions: ResponseLayoutTestOptions;
  onOpenResponseLayoutTest: (options: ResponseLayoutTestOptions) => Promise<void>;
};

const ANIMATED_IMAGE_TEST_MEDIA: readonly MediaLink[] = [
  {
    url: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/anim-rgb.gif",
    previewUrl: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/anim-rgb.gif",
    type: "image",
    previewType: "image",
    openInApp: true,
  },
  {
    url: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/anim-gr.png",
    previewUrl: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/anim-gr.png",
    type: "image",
    previewType: "image",
    openInApp: true,
  },
  {
    url: "https://www.gstatic.com/webp/animated/1.webp",
    previewUrl: "https://www.gstatic.com/webp/animated/1.webp",
    type: "image",
    previewType: "image",
    openInApp: true,
  },
  {
    url: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/animated-avif.avif",
    previewUrl: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/images/animated-avif.avif",
    type: "image",
    previewType: "image",
    openInApp: true,
  },
  {
    url: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/css/css-images/support/1x1-green.gif",
    previewUrl: "https://raw.githubusercontent.com/web-platform-tests/wpt/master/css/css-images/support/1x1-green.gif",
    type: "image",
    previewType: "image",
    openInApp: true,
  },
];
const ANIMATED_IMAGE_TEST_LABELS = ["GIF", "APNG", "WebP", "AVIF", "静止GIF"] as const;

/**
 * 開発者向けの表示設定を、通常の操作設定から独立して表示する。
 * @param props 現在の設定と保存処理。
 * @returns 開発者設定画面。
 */
export function DeveloperSettingsPanel({
  settings,
  onSave,
  responseLayoutTestOptions,
  onOpenResponseLayoutTest,
}: Props) {
  const { isDark } = useAppTheme();
  const [developerMode, setDeveloperMode] = useState(settings.developerMode);
  const [simulateCellularNetwork, setSimulateCellularNetwork] = useState(settings.simulateCellularNetwork);
  const [threadLayoutTraceEnabled, setThreadLayoutTraceEnabled] = useState(settings.threadLayoutTraceEnabled);
  const [traceSize, setTraceSize] = useState(() => getThreadLayoutTraceStatus().size);
  const [busy, setBusy] = useState(false);
  const [displayProtectionVisible, setDisplayProtectionVisible] = useState(false);
  const [animatedImageTestIndex, setAnimatedImageTestIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const developerModeRef = useRef(settings.developerMode);
  const simulateCellularNetworkRef = useRef(settings.simulateCellularNetwork);
  const threadLayoutTraceEnabledRef = useRef(settings.threadLayoutTraceEnabled);

  useEffect(() => {
    developerModeRef.current = settings.developerMode;
    simulateCellularNetworkRef.current = settings.simulateCellularNetwork;
    threadLayoutTraceEnabledRef.current = settings.threadLayoutTraceEnabled;
    setDeveloperMode(settings.developerMode);
    setSimulateCellularNetwork(settings.simulateCellularNetwork);
    setThreadLayoutTraceEnabled(settings.threadLayoutTraceEnabled);
    setTraceSize(getThreadLayoutTraceStatus().size);
  }, [settings.developerMode, settings.simulateCellularNetwork, settings.threadLayoutTraceEnabled]);

  /** 設定保存エラーを閉じる。 */
  const dismissError = useCallback(() => setError(null), []);

  /** 開発者モードを保存し、保存できなかった場合は現在の表示規則で通知する。 */
  const updateDeveloperMode = async (developerMode: boolean) => {
    const nextSimulateCellularNetwork = developerMode ? simulateCellularNetworkRef.current : false;
    const nextTraceEnabled = developerMode ? threadLayoutTraceEnabledRef.current : false;
    developerModeRef.current = developerMode;
    simulateCellularNetworkRef.current = nextSimulateCellularNetwork;
    threadLayoutTraceEnabledRef.current = nextTraceEnabled;
    setDeveloperMode(developerMode);
    setSimulateCellularNetwork(nextSimulateCellularNetwork);
    setThreadLayoutTraceEnabled(nextTraceEnabled);
    dismissError();
    setMessage(null);
    setBusy(true);
    try {
      await onSave({
        ...settings,
        developerMode,
        simulateCellularNetwork: nextSimulateCellularNetwork,
        threadLayoutTraceEnabled: nextTraceEnabled,
      });
    } catch {
      if (developerModeRef.current === developerMode) {
        developerModeRef.current = settings.developerMode;
        simulateCellularNetworkRef.current = settings.simulateCellularNetwork;
        threadLayoutTraceEnabledRef.current = settings.threadLayoutTraceEnabled;
        setDeveloperMode(settings.developerMode);
        setSimulateCellularNetwork(settings.simulateCellularNetwork);
        setThreadLayoutTraceEnabled(settings.threadLayoutTraceEnabled);
        setError("開発者モードを保存できませんでした");
      }
    } finally {
      setBusy(false);
    }
  };

  /** Wi-Fi接続を維持したまま、メディア取得判定だけを携帯回線として保存する。 */
  const updateSimulateCellularNetwork = async (enabled: boolean) => {
    simulateCellularNetworkRef.current = enabled;
    setSimulateCellularNetwork(enabled);
    dismissError();
    setMessage(null);
    setBusy(true);
    try {
      await onSave({ ...settings, developerMode: true, simulateCellularNetwork: enabled });
      setMessage(enabled ? "疑似携帯回線を開始しました" : "疑似携帯回線を停止しました");
    } catch {
      if (simulateCellularNetworkRef.current === enabled) {
        simulateCellularNetworkRef.current = settings.simulateCellularNetwork;
        setSimulateCellularNetwork(settings.simulateCellularNetwork);
        setError("疑似携帯回線設定を保存できませんでした");
      }
    } finally {
      setBusy(false);
    }
  };

  /** スレッドレイアウト計測の実行状態を端末へ保存する。 */
  const updateThreadLayoutTrace = async (enabled: boolean) => {
    threadLayoutTraceEnabledRef.current = enabled;
    setThreadLayoutTraceEnabled(enabled);
    dismissError();
    setMessage(null);
    setBusy(true);
    try {
      await onSave({ ...settings, developerMode: true, threadLayoutTraceEnabled: enabled });
      setMessage(enabled ? "スレッドレイアウト計測を開始しました" : "スレッドレイアウト計測を停止しました");
      setTraceSize(getThreadLayoutTraceStatus().size);
    } catch {
      if (threadLayoutTraceEnabledRef.current === enabled) {
        threadLayoutTraceEnabledRef.current = settings.threadLayoutTraceEnabled;
        setThreadLayoutTraceEnabled(settings.threadLayoutTraceEnabled);
        setError("計測設定を保存できませんでした");
      }
    } finally {
      setBusy(false);
    }
  };

  /** 書き込み待ちを確定して、計測ログを共有画面へ渡す。 */
  const shareTrace = async () => {
    dismissError();
    setMessage(null);
    setBusy(true);
    try {
      const result = await shareThreadLayoutTrace();
      setTraceSize(getThreadLayoutTraceStatus().size);
      setMessage(
        result === "shared"
          ? "計測ログの共有画面を開きました"
          : result === "empty"
            ? "共有できる計測ログはまだありません"
            : "この環境では計測ログをファイル共有できません",
      );
    } catch {
      setError("計測ログを共有できませんでした");
    } finally {
      setBusy(false);
    }
  };

  /** 保存済みと書き込み待ちの計測ログを削除する。 */
  const clearTrace = () => {
    dismissError();
    setMessage(null);
    clearThreadLayoutTrace();
    setTraceSize(getThreadLayoutTraceStatus().size);
    setMessage(
      threadLayoutTraceEnabled
        ? "計測ログを削除しました。計測中のため、新しい操作は引き続き記録されます"
        : "計測ログを削除しました",
    );
  };

  /** byte数を設定画面向けの短い容量表記へ変換する。 */
  const formatTraceSize = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <View style={[styles.screen, isDark && styles.screenDark]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, isDark && styles.cardDark]}>
          <View style={styles.settingRow}>
            <View style={styles.settingCopy}>
              <Text style={[styles.title, isDark && styles.textDark]}>開発者モード</Text>
              <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                通信先URLなどを含む詳しいエラーを画面に残します。通常はOFFを推奨します。
              </Text>
            </View>
            <Switch
              accessibilityLabel="開発者モード"
              disabled={busy}
              value={developerMode}
              onValueChange={(enabled) => void updateDeveloperMode(enabled)}
            />
          </View>
        </View>
        {developerMode ? (
          <ResponseLayoutTestPanel
            initialOptions={responseLayoutTestOptions}
            currentSettings={settings}
            onOpen={onOpenResponseLayoutTest}
          />
        ) : null}
        {developerMode ? <HomeListScrollTestPanel settings={settings} /> : null}
        {developerMode ? <PullUpRefreshTestPanel /> : null}
        {developerMode ? <ThreadLayoutAuditPanel /> : null}
        {developerMode ? (
          <View style={[styles.card, isDark && styles.cardDark]}>
            <View style={styles.settingRow}>
              <View style={styles.settingCopy}>
                <Text style={[styles.title, isDark && styles.textDark]}>疑似携帯回線</Text>
                <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                  Wi-Fiとワイヤレスデバッグを維持したまま、画像・動画のサムネイル取得を携帯回線として判定します。
                </Text>
              </View>
              <Switch
                accessibilityLabel="疑似携帯回線"
                disabled={busy}
                value={simulateCellularNetwork}
                onValueChange={(enabled) => void updateSimulateCellularNetwork(enabled)}
              />
            </View>
          </View>
        ) : null}
        {developerMode ? (
          <View style={[styles.card, isDark && styles.cardDark]}>
            <Text style={[styles.title, isDark && styles.textDark]}>アニメーション画像検証</Text>
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              GIF・APNG・WebP・AVIFと、誤判定確認用の1フレームGIFを同じ画像ビューアーで開きます。
            </Text>
            <View style={styles.testActions}>
              {ANIMATED_IMAGE_TEST_LABELS.map((label, index) => (
                <Pressable
                  accessibilityRole="button"
                  key={label}
                  onPress={() => setAnimatedImageTestIndex(index)}
                  style={({ pressed }) => [
                    styles.testButton,
                    isDark && styles.actionButtonDark,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.actionButtonText, isDark && styles.textDark]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {developerMode ? (
          <View style={[styles.card, isDark && styles.cardDark]}>
            <Text style={[styles.title, isDark && styles.textDark]}>検証待機画面</Text>
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              自動検証の待機中は黒画面で画面を保護し、端末をロックせず現在の検証状態を保持します。
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDisplayProtectionVisible(true)}
              style={({ pressed }) => [
                styles.protectionButton,
                isDark && styles.actionButtonDark,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.actionButtonText, isDark && styles.textDark]}>検証待機画面を開く</Text>
            </Pressable>
          </View>
        ) : null}
        {developerMode ? (
          <View style={[styles.card, isDark && styles.cardDark]}>
            <View style={styles.settingRow}>
              <View style={styles.settingCopy}>
                <Text style={[styles.title, isDark && styles.textDark]}>スレッドレイアウト計測</Text>
                <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                  レス番号、高さ、スクロール位置、レス識別用ハッシュをアプリ専用キャッシュへ記録します。本文・URL・名前・メールは記録しません。
                </Text>
              </View>
              <Switch
                accessibilityLabel="スレッドレイアウト計測"
                disabled={busy}
                value={threadLayoutTraceEnabled}
                onValueChange={(enabled) => void updateThreadLayoutTrace(enabled)}
              />
            </View>
            <Text style={[styles.notice, isDark && styles.noticeDark]}>
              最大 {formatTraceSize(MAX_THREAD_LAYOUT_TRACE_BYTES)}
              。共有すると、記録された閲覧時刻やスクロール状況が共有先へ渡ります。
            </Text>
            <Text style={[styles.status, isDark && styles.secondaryTextDark]}>
              保存済みログ: {formatTraceSize(traceSize)}
            </Text>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void shareTrace()}
                style={({ pressed }) => [
                  styles.actionButton,
                  isDark && styles.actionButtonDark,
                  (pressed || busy) && styles.pressed,
                ]}
              >
                <Text style={[styles.actionButtonText, isDark && styles.textDark]}>ログを共有</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={clearTrace}
                style={({ pressed }) => [styles.deleteButton, (pressed || busy) && styles.pressed]}
              >
                <Text style={styles.deleteButtonText}>ログを削除</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {developerMode && message ? (
          <Text style={[styles.message, isDark && styles.secondaryTextDark]}>{message}</Text>
        ) : null}
      </ScrollView>
      {error ? <TransientErrorBadge message={error} onDismiss={dismissError} /> : null}
      <DisplayProtectionModal
        onClose={() => setDisplayProtectionVisible(false)}
        visible={developerMode && displayProtectionVisible}
      />
      {animatedImageTestIndex !== null ? (
        <MediaViewerModal
          imageSizePolicy={{ allowUnknownSize: true, maximumBytes: null }}
          initialIndex={animatedImageTestIndex}
          mediaItems={[...ANIMATED_IMAGE_TEST_MEDIA]}
          onClose={() => setAnimatedImageTestIndex(null)}
          saveDirectoryUri={null}
          saveImmediately={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  screenDark: { backgroundColor: "#0b0f16" },
  container: { padding: 16, gap: 14 },
  card: { padding: 16, borderRadius: 16, backgroundColor: "#fff" },
  cardDark: { backgroundColor: "#171c26", borderWidth: 1, borderColor: "#303846" },
  settingRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  settingCopy: { flex: 1, minWidth: 0, gap: 5 },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  secondaryTextDark: { color: "#a8b3c4" },
  notice: { marginTop: 14, color: "#92400e", fontSize: 12, lineHeight: 18 },
  noticeDark: { color: "#f6d38a" },
  status: { marginTop: 10, color: "#475569", fontSize: 12 },
  actions: { flexDirection: "row", gap: 10, marginTop: 14 },
  testActions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  testButton: {
    minHeight: 40,
    minWidth: 78,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
    paddingHorizontal: 12,
  },
  actionButton: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  actionButtonDark: { backgroundColor: "#303846" },
  actionButtonText: { color: "#1e293b", fontWeight: "700" },
  protectionButton: {
    minHeight: 42,
    marginTop: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  deleteButton: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#dc2626",
    borderRadius: 10,
  },
  deleteButtonText: { color: "#dc2626", fontWeight: "700" },
  pressed: { opacity: 0.6 },
  error: { marginTop: 12, color: "#b91c1c", fontSize: 13 },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  message: { color: "#475569", fontSize: 13, textAlign: "center" },
});
