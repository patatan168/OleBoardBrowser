/** URL追加の入力状態と非同期保存の寿命を、履歴一覧から分離する。 */
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { importUploadHistoryUrl, type UploadHistoryEntry } from "@/functions/upload/uploadHistory";
import { uploadHistoryStyles as styles } from "./uploadHistoryStyles";

type Props = {
  isDark: boolean;
  importing: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
  onImported: (entries: UploadHistoryEntry[]) => void;
  onError: (message: string) => void;
};

/** 開いている間だけ入力を保持し、閉じたダイアログへ保存結果を反映しない。 */
export function UploadHistoryImportDialog({ isDark, importing, onBusyChange, onClose, onImported, onError }: Props) {
  const popupLayout = usePopupLayout();
  const [importUrl, setImportUrl] = useState("");
  const [importTitle, setImportTitle] = useState("");
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      onBusyChange(false);
    };
  }, [onBusyChange]);

  /** 二重送信を防ぎ、保存結果は現在の編集画面だけへ通知する。 */
  const handleImportUrl = async () => {
    if (submitting.current) return;
    submitting.current = true;
    onBusyChange(true);
    try {
      const entries = await importUploadHistoryUrl(importUrl, importTitle);
      if (active.current) onImported(entries);
    } catch (reason) {
      if (active.current) onError(reason instanceof Error ? reason.message : "画像URLを追加できませんでした");
    } finally {
      submitting.current = false;
      if (active.current) onBusyChange(false);
    }
  };
  return (
    <View style={[styles.confirmOverlay, popupLayout.overlayStyle]}>
      <View accessibilityViewIsModal style={[styles.confirmBox, isDark && styles.confirmBoxDark]}>
        <Text style={[styles.confirmTitle, isDark && styles.textDark]}>画像URLを追加</Text>
        <Text style={[styles.importDetail, isDark && styles.secondaryTextDark]}>
          他の人が公開した画像のHTTPS
          URLを入力します。元のアップロード日時を確認できないため、期限は不明として保存します。
        </Text>
        <TextInput
          accessibilityLabel="追加する画像URL"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          editable={!importing}
          keyboardType="url"
          onChangeText={setImportUrl}
          placeholder="https://example.com/image.jpg"
          placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
          returnKeyType="next"
          selectTextOnFocus
          style={[styles.importInput, isDark && styles.importInputDark]}
          value={importUrl}
        />
        <TextInput
          accessibilityLabel="追加する画像のタイトル"
          autoCorrect={false}
          editable={!importing}
          maxLength={120}
          onChangeText={setImportTitle}
          onSubmitEditing={() => void handleImportUrl()}
          placeholder="タイトル（任意）"
          placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
          returnKeyType="done"
          selectTextOnFocus
          style={[styles.importInput, isDark && styles.importInputDark]}
          value={importTitle}
        />
        <View style={styles.confirmActions}>
          <Pressable
            accessibilityRole="button"
            disabled={importing}
            onPress={onClose}
            style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
          >
            <Text style={[styles.cancelButtonText, isDark && styles.secondaryTextDark]}>キャンセル</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={importing || importUrl.trim().length === 0}
            onPress={() => void handleImportUrl()}
            style={[styles.confirmImportButton, (importing || importUrl.trim().length === 0) && styles.disabled]}
          >
            {importing ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.confirmDeleteText}>追加</Text>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}
