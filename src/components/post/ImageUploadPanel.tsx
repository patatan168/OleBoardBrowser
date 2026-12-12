/** 投稿画面でメディアをアップロードし、送信済みURLと履歴を反映する。 */
import { forwardRef, useImperativeHandle, useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { UploadHistoryModal } from "@/components/post/UploadHistoryModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { UploadImageInput } from "@/functions/upload/uploadImage";
import { getUploadService, type UploadMediaKind, type UploadSettings } from "@/functions/upload/uploadSettings";
import { useComposerMediaUpload } from "./useComposerMediaUpload";

type Props = {
  visible: boolean;
  formKey: object;
  settings: UploadSettings;
  mediaSettings: MediaDisplaySettings;
  onInsertUrls: (urls: readonly string[]) => void;
  onOpenSettings?: () => void;
  onUploadingChange?: (uploading: boolean, mediaKind: UploadMediaKind) => void;
  showUploadButton?: boolean;
};

/** 外部の固定ボタンから画像・動画選択を開始するための操作。 */
export type ImageUploadPanelHandle = {
  selectAndUpload: () => void;
  selectAndUploadVideo: () => void;
  openHistory: () => void;
  uploadPastedImage: (input: UploadImageInput) => void;
};

/** 投稿中の画像・動画アップロード、設定変更、履歴の再利用を提供する。 */
export const ImageUploadPanel = forwardRef<ImageUploadPanelHandle, Props>(function ImageUploadPanel(
  {
    visible,
    formKey,
    settings,
    mediaSettings,
    onInsertUrls,
    onOpenSettings,
    onUploadingChange,
    showUploadButton = true,
  },
  ref,
) {
  const { isDark } = useAppTheme();
  const [historyForm, setHistoryForm] = useState<object | null>(null);
  const { uploading, message, selectAndUpload, selectAndUploadVideo, uploadPastedImage, insertHistoryUrl } =
    useComposerMediaUpload({ visible, formKey, settings, onInsertUrls, onUploadingChange });

  useImperativeHandle(ref, () => ({
    selectAndUpload: () => void selectAndUpload(),
    selectAndUploadVideo: () => void selectAndUploadVideo(),
    openHistory: () => {
      Keyboard.dismiss();
      setHistoryForm(formKey);
    },
    uploadPastedImage: (input) => void uploadPastedImage(input),
  }));

  const selectedName = settings.service === "auto" ? "自動切替" : getUploadService(settings.service).name;
  return (
    <View style={[styles.container, isDark && styles.containerDark]}>
      <View style={styles.headingRow}>
        <Text numberOfLines={1} style={[styles.title, isDark && styles.titleDark]}>
          画像・動画アップロード設定
        </Text>
        <View style={[styles.selectedServiceBadge, isDark && styles.selectedServiceBadgeDark]}>
          <Text numberOfLines={1} style={[styles.selectedServiceText, isDark && styles.selectedServiceTextDark]}>
            使用先: {selectedName}
          </Text>
        </View>
        {showUploadButton && (
          <Pressable
            accessibilityLabel="画像を選ぶ（最大20枚）"
            accessibilityRole="button"
            disabled={uploading}
            onPress={() => void selectAndUpload()}
            style={[styles.uploadButton, uploading && styles.disabled]}
          >
            {uploading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.uploadText}>画像を選ぶ（最大20枚）</Text>
            )}
          </Pressable>
        )}
        {onOpenSettings && (
          <Pressable
            accessibilityLabel="画像・動画アップロード設定を変更"
            accessibilityRole="button"
            disabled={uploading}
            onPress={onOpenSettings}
            style={({ pressed }) => [
              styles.settingsButton,
              isDark && styles.settingsButtonDark,
              pressed && styles.buttonPressed,
              uploading && styles.disabled,
            ]}
          >
            <Text style={[styles.settingsButtonText, isDark && styles.settingsButtonTextDark]}>変更</Text>
          </Pressable>
        )}
      </View>

      {message && (
        <Text
          style={[
            message.error ? styles.error : styles.status,
            isDark && (message.error ? styles.errorDark : styles.statusDark),
          ]}
        >
          {message.text}
        </Text>
      )}

      <UploadHistoryModal
        visible={visible && historyForm === formKey}
        settings={settings}
        mediaSettings={mediaSettings}
        onClose={() => setHistoryForm((current) => (current === formKey ? null : current))}
        onSelectUrl={insertHistoryUrl}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: { gap: 9, padding: 12, borderRadius: 9, backgroundColor: "#eef2ff" },
  containerDark: { backgroundColor: "#202631" },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flexShrink: 1, color: "#1e1b4b", fontSize: 12, fontWeight: "700" },
  titleDark: { color: "#f1f5f9" },
  selectedServiceBadge: {
    flexShrink: 0,
    paddingHorizontal: 5,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#e0e7ff",
  },
  selectedServiceBadgeDark: { backgroundColor: "#312e81" },
  selectedServiceText: { color: "#3730a3", fontSize: 9, fontWeight: "800" },
  selectedServiceTextDark: { color: "#e0e7ff" },
  uploadButton: {
    minWidth: 92,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#4f46e5",
  },
  uploadText: { color: "#fff", fontWeight: "700" },
  settingsButton: {
    minWidth: 42,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
    borderWidth: 1,
    borderColor: "#4f46e5",
    borderRadius: 8,
    backgroundColor: "#fff",
  },
  settingsButtonDark: { borderColor: "#818cf8", backgroundColor: "#171c26" },
  settingsButtonText: { color: "#4f46e5", fontSize: 11, fontWeight: "700" },
  settingsButtonTextDark: { color: "#c7d2fe" },
  buttonPressed: { opacity: 0.65 },
  status: { color: "#166534", fontSize: 12 },
  statusDark: { color: FEEDBACK_COLORS.dark.success },
  error: { color: "#b91c1c", fontSize: 12 },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  disabled: { opacity: 0.55 },
});
