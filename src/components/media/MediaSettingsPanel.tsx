/** サムネイル、保存先、回線別取得、モザイクの設定画面。 */
import { useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { MediaCacheSettingsCard } from "@/components/media/MediaCacheSettingsCard";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { imageSafety } from "@/functions/media/imageSafetyNative";
import {
  MAX_IMAGE_DOWNLOAD_SIZE_LIMIT_MB,
  type MediaDisplaySettings,
  MIN_IMAGE_DOWNLOAD_SIZE_LIMIT_MB,
  type ThumbnailSize,
} from "@/functions/media/mediaSettings";
import {
  canChooseMediaSaveDirectory,
  canPersistMediaSaveDirectory,
  pickMediaSaveDirectory,
} from "@/functions/media/saveMedia";

type Props = {
  settings: MediaDisplaySettings;
  onSave: (settings: MediaDisplaySettings) => Promise<void>;
};

const SIZE_OPTIONS: { value: ThumbnailSize; label: string; detail: string }[] = [
  { value: "small", label: "小", detail: "120" },
  { value: "medium", label: "中", detail: "200" },
  { value: "large", label: "大", detail: "320" },
];

/**
 * サムネイル、保存先、プレビューキャッシュ、携帯回線、モザイク条件を設定する。
 * @param props 現在の表示設定と保存処理。
 * @returns メディア表示設定画面。
 */
export function MediaSettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const [displaySettings, setDisplaySettings] = useState(settings);
  const [choosingDirectory, setChoosingDirectory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestSettingsRef = useRef(settings);

  useEffect(() => {
    latestSettingsRef.current = settings;
    setDisplaySettings(settings);
  }, [settings]);

  /** 変更した表示設定を保存し、失敗時だけエラーを表示する。 */
  const update = (next: MediaDisplaySettings) => {
    latestSettingsRef.current = next;
    setDisplaySettings(next);
    setError(null);
    const operation = onSave(next);
    void operation.catch((reason) => {
      if (latestSettingsRef.current === next) {
        setError(reason instanceof Error ? reason.message : "設定を保存できませんでした");
      }
    });
    return operation;
  };

  /** 現在の最新設定へ変更項目を合成して保存する。 */
  const updateSetting = (patch: Partial<MediaDisplaySettings>) => {
    void update({ ...latestSettingsRef.current, ...patch });
  };

  /** Androidのシステム画面で既定の保存先を選び、書き込み権限とURIを保持する。 */
  const chooseSaveDirectory = async () => {
    setChoosingDirectory(true);
    setError(null);
    try {
      const currentSettings = latestSettingsRef.current;
      const directory = await pickMediaSaveDirectory(currentSettings.saveDirectoryUri);
      if (!directory) return;
      await update({
        ...currentSettings,
        saveDirectoryUri: directory.uri,
        saveDirectoryName: directory.name,
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存先フォルダを選択できませんでした");
    } finally {
      setChoosingDirectory(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, isDark && settingsPanelStyles.containerDark]}>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>サムネイルの大きさ</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          レス内の画像・動画を表示する幅です。
        </Text>
        <View style={styles.segmented}>
          {SIZE_OPTIONS.map((option) => {
            const selected = displaySettings.thumbnailSize === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => updateSetting({ thumbnailSize: option.value })}
                style={[styles.segment, isDark && styles.segmentDark, selected && styles.selectedSegment]}
              >
                <Text
                  style={[
                    styles.segmentLabel,
                    isDark && settingsPanelStyles.textDark,
                    selected && styles.selectedSegmentText,
                  ]}
                >
                  {option.label}
                </Text>
                <Text
                  style={[
                    styles.segmentDetail,
                    isDark && settingsPanelStyles.secondaryTextDark,
                    selected && styles.selectedSegmentText,
                  ]}
                >
                  {option.detail}px
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>メディアを即時保存</Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              ONは保存ボタンだけで保存します。OFFは保存するたびにフォルダを選択します。
            </Text>
          </View>
          <Switch
            disabled={!canChooseMediaSaveDirectory}
            value={displaySettings.saveMediaImmediately}
            onValueChange={(saveMediaImmediately) => updateSetting({ saveMediaImmediately })}
          />
        </View>

        {canPersistMediaSaveDirectory ? (
          <>
            <Text style={[styles.thresholdLabel, isDark && settingsPanelStyles.textDark]}>即時保存先</Text>
            <Text numberOfLines={2} style={[styles.directoryName, isDark && settingsPanelStyles.textDark]}>
              {displaySettings.saveDirectoryName ?? "写真・動画ライブラリ（既定）"}
            </Text>
            <View style={styles.directoryActions}>
              <Pressable
                accessibilityRole="button"
                disabled={choosingDirectory}
                onPress={() => void chooseSaveDirectory()}
                style={[styles.directoryButton, choosingDirectory && styles.disabled]}
              >
                <Text style={styles.directoryButtonText}>
                  {choosingDirectory ? "選択中…" : displaySettings.saveDirectoryUri ? "保存先を変更" : "フォルダを指定"}
                </Text>
              </Pressable>
              {displaySettings.saveDirectoryUri ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={choosingDirectory}
                  onPress={() => updateSetting({ saveDirectoryUri: null, saveDirectoryName: null })}
                  style={[
                    styles.resetDirectoryButton,
                    isDark && styles.secondaryButtonDark,
                    choosingDirectory && styles.disabled,
                  ]}
                >
                  <Text style={styles.resetDirectoryButtonText}>既定に戻す</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        ) : (
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            {Platform.OS === "web"
              ? "Web版の保存先と確認画面はブラウザのダウンロード設定で管理されます。"
              : "iOSではフォルダの固定はできません。即時保存OFFの場合のみ、保存時にフォルダを選択します。"}
          </Text>
        )}
      </View>

      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
              画像取得サイズを制限
            </Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              取得前に配信元が示す画像サイズを確認します。OFFは無制限です。
            </Text>
          </View>
          <Switch
            value={displaySettings.imageDownloadSizeLimitEnabled}
            onValueChange={(imageDownloadSizeLimitEnabled) => updateSetting({ imageDownloadSizeLimitEnabled })}
          />
        </View>
        {displaySettings.imageDownloadSizeLimitEnabled ? (
          <>
            <Text style={[styles.thresholdLabel, isDark && settingsPanelStyles.textDark]}>画像1件の上限</Text>
            <NumericStepper
              value={displaySettings.imageDownloadSizeLimitMb}
              minimum={MIN_IMAGE_DOWNLOAD_SIZE_LIMIT_MB}
              maximum={MAX_IMAGE_DOWNLOAD_SIZE_LIMIT_MB}
              step={1}
              suffix="MB"
              decreaseLabel="画像取得サイズ上限を1MB減らす"
              increaseLabel="画像取得サイズ上限を1MB増やす"
              inputLabel="画像取得サイズ上限を入力"
              onCommit={(imageDownloadSizeLimitMb) => updateSetting({ imageDownloadSizeLimitMb })}
            />
            <View style={styles.switchRow}>
              <View style={styles.switchText}>
                <Text style={[styles.thresholdLabel, isDark && settingsPanelStyles.textDark]}>
                  サイズ不明の画像を取得
                </Text>
                <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                  配信元がContent-Lengthを返さない場合の扱いです。
                </Text>
              </View>
              <Switch
                value={displaySettings.allowUnknownImageSize}
                onValueChange={(allowUnknownImageSize) => updateSetting({ allowUnknownImageSize })}
              />
            </View>
          </>
        ) : null}
      </View>

      <MediaCacheSettingsCard />

      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
              サムネイルを自動取得しない
            </Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              Wi-Fiを含むすべての回線で、未取得の画像・動画は枠だけ表示します。枠をタップすると、そのサムネイルだけ取得します。
            </Text>
          </View>
          <Switch
            accessibilityLabel="サムネイルを自動取得しない"
            value={displaySettings.alwaysDeferThumbnails}
            onValueChange={(alwaysDeferThumbnails) => updateSetting({ alwaysDeferThumbnails })}
          />
        </View>
        <View style={[styles.switchRow, displaySettings.alwaysDeferThumbnails && styles.disabled]}>
          <View style={styles.switchText}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
              携帯回線では取得しない
            </Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              {displaySettings.alwaysDeferThumbnails
                ? "「サムネイルを自動取得しない」がオンの間は変更できません。"
                : "携帯回線では未取得の画像・動画を枠だけで表示します。枠をタップすると個別に取得できます。"}
            </Text>
          </View>
          <Switch
            accessibilityLabel="携帯回線では取得しない"
            disabled={displaySettings.alwaysDeferThumbnails}
            value={displaySettings.deferThumbnailsOnCellular}
            onValueChange={(deferThumbnailsOnCellular) => updateSetting({ deferThumbnailsOnCellular })}
          />
        </View>
      </View>

      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>注意画像を隠す</Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              「グロ」「閲覧注意」などの返信が付いたメディアを隠します。
            </Text>
          </View>
          <Switch
            value={displaySettings.mosaicEnabled}
            onValueChange={(mosaicEnabled) => updateSetting({ mosaicEnabled })}
          />
        </View>

        <Text style={[styles.thresholdLabel, isDark && settingsPanelStyles.textDark]}>隠すしきい値</Text>
        <NumericStepper
          value={displaySettings.negativeThreshold}
          minimum={1}
          maximum={20}
          step={1}
          suffix="件"
          decreaseLabel="しきい値を1減らす"
          increaseLabel="しきい値を1増やす"
          inputLabel="注意画像を隠すしきい値を入力"
          onCommit={(negativeThreshold) => updateSetting({ negativeThreshold })}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          対象レスへの注意返信がこの件数以上になると隠します。
        </Text>
      </View>
      {Platform.OS === "android" && imageSafety && (
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>AI画像フィルター</Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            レスの画像を端末内で判定します。動画とアニメーションは最大3場面、YouTubeは表紙だけを調べます。通信量が増える場合があります。すべての場面は検出できません。
          </Text>
          {(
            [
              ["hideGore", "グロ画像を隠す"],
              ["hideAdult", "アダルト画像を隠す"],
              ["hideUnclassified", "判定できない画像を隠す"],
            ] as const
          ).map(([key, label]) => (
            <View key={key} style={styles.switchRow}>
              <Text style={[styles.switchText, isDark && settingsPanelStyles.textDark]}>{label}</Text>
              <Switch
                accessibilityLabel={label}
                value={displaySettings[key]}
                onValueChange={(value) => updateSetting({ [key]: value })}
              />
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            style={[styles.segment, isDark && styles.segmentDark]}
            onPress={() =>
              Alert.alert("判定履歴を削除", "保存した判定結果をすべて削除します。", [
                { text: "キャンセル" },
                {
                  text: "削除",
                  onPress: () =>
                    void imageSafety
                      ?.clear()
                      .then(() => Alert.alert("判定履歴を削除しました"))
                      .catch(() => setError("判定履歴を削除できませんでした")),
                },
              ])
            }
          >
            <Text style={[styles.segmentLabel, isDark && settingsPanelStyles.textDark]}>判定履歴を削除</Text>
          </Pressable>
        </View>
      )}
      {error && <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  segmented: { flexDirection: "row", gap: 8 },
  segment: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: "#e2e8f0",
  },
  segmentDark: { backgroundColor: "#303846" },
  selectedSegment: { backgroundColor: "#2563eb" },
  segmentLabel: { color: "#334155", fontWeight: "700" },
  segmentDetail: { marginTop: 2, color: "#64748b", fontSize: 11 },
  selectedSegmentText: { color: "#fff" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  switchText: { flex: 1, minWidth: 0, gap: 4 },
  thresholdLabel: { marginTop: 4, color: "#334155", fontSize: 13, fontWeight: "700" },
  directoryName: { color: "#0f172a", fontSize: 14, fontWeight: "600" },
  directoryActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  directoryButton: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: "#2563eb",
  },
  directoryButtonText: { color: "#fff", fontWeight: "700" },
  resetDirectoryButton: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  resetDirectoryButtonText: { color: "#475569", fontWeight: "700" },
  secondaryButtonDark: { backgroundColor: "#202631", borderColor: "#64748b" },
  disabled: { opacity: 0.4 },
  error: { color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
});
