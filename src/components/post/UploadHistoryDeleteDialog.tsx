import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { canDeleteUploadedImage } from "@/functions/upload/deleteUploadedImage";
import type { UploadHistoryEntry } from "@/functions/upload/uploadHistory";
import { getUploadHistoryDisplayTitle } from "@/functions/upload/uploadHistoryTitle";
import type { UploadSettings } from "@/functions/upload/uploadSettings";
import { uploadHistoryStyles as styles } from "./uploadHistoryStyles";

export type UploadHistoryDeleteRequest = { kind: "all" } | { entries: UploadHistoryEntry[]; kind: "entries" };

type Props = {
  request: UploadHistoryDeleteRequest;
  history: readonly UploadHistoryEntry[];
  settings: UploadSettings;
  isDark: boolean;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 対象の履歴を一度調べ、リモート画像も削除される件数と端末だけで完了する理由を返す。 */
function describeDeletion(entries: readonly UploadHistoryEntry[], settings: UploadSettings) {
  let remoteCount = 0;
  let hasImported = false;
  let hasGyazo = false;
  for (const entry of entries) {
    if (canDeleteUploadedImage(entry, settings)) remoteCount += 1;
    hasImported ||= entry.retentionUnknown === true;
    hasGyazo ||= entry.serviceId === "gyazo";
  }

  if (remoteCount > 0)
    return `対応するGyazo画像${remoteCount}件をアップロード先から削除します。未対応サービスは履歴だけを削除します。`;
  if (hasImported) return "インポートした画像はアップロード先から削除せず、端末内の履歴だけを削除します。";
  if (!settings.deleteRemoteOnHistoryDelete)
    return "設定がOFFのため、端末内の履歴だけを削除します。アップロード先のファイルは残ります。";
  if (hasGyazo) return "GyazoのAccess Tokenまたは画像IDがないため、端末内の履歴だけを削除します。";
  return "この履歴のアップロード先は実ファイル削除に対応していないため、端末内の履歴だけを削除します。";
}

/** 削除確認を開いた時点の対象と認証設定から、端末履歴とリモート画像への影響を示す。 */
export function UploadHistoryDeleteDialog({
  request,
  history,
  settings,
  isDark,
  deleting,
  onCancel,
  onConfirm,
}: Props) {
  const popupLayout = usePopupLayout();
  const pendingDeleteEntries = request.kind === "entries" ? request.entries : history;
  return (
    <View style={[styles.confirmOverlay, popupLayout.overlayStyle]}>
      <View accessibilityViewIsModal style={[styles.confirmBox, isDark && styles.confirmBoxDark]}>
        <Text style={[styles.confirmTitle, isDark && styles.textDark]}>
          {request.kind === "all"
            ? "アップロード履歴をすべて削除しますか？"
            : request.entries.length === 1
              ? "このアップロード履歴を削除しますか？"
              : `選択したアップロード履歴${request.entries.length}件を削除しますか？`}
        </Text>
        {request.kind === "entries" && request.entries.length === 1 ? (
          <Text numberOfLines={2} style={[styles.confirmFileName, isDark && styles.secondaryTextDark]}>
            {request.entries[0] ? getUploadHistoryDisplayTitle(request.entries[0]) : ""}
          </Text>
        ) : null}
        <Text style={[styles.confirmDetail, isDark && styles.secondaryTextDark]}>
          {describeDeletion(pendingDeleteEntries, settings)}
        </Text>
        <View style={styles.confirmActions}>
          <Pressable
            accessibilityRole="button"
            disabled={deleting}
            onPress={onCancel}
            style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
          >
            <Text style={[styles.cancelButtonText, isDark && styles.secondaryTextDark]}>キャンセル</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={deleting}
            onPress={onConfirm}
            style={[styles.confirmDeleteButton, deleting && styles.disabled]}
          >
            {deleting ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.confirmDeleteText}>削除</Text>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}
