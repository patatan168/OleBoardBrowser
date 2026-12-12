import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CachedMediaImage } from "@/components/media/CachedMediaImage";
import { useCachedMediaPreviewUrls } from "@/components/media/MediaPreviewCacheProvider";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { LINK_COLORS } from "@/constants/theme";
import { getMediaFileName } from "@/functions/media/mediaFileName";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import type { MediaLink } from "@/functions/media/mediaUrl";

type Props = {
  items: readonly MediaLink[];
  previewsHidden: boolean;
  deferPreviews: boolean;
  saving: boolean;
  completedCount: number;
  imageSizePolicy: MediaImageSizePolicy;
  onSave: (items: readonly MediaLink[]) => void;
  onClose: () => void;
};

/** レス内画像をすべて選択した状態から、保存対象を個別に解除できるダイアログ。 */
export function MediaBatchDownloadModal({
  items,
  previewsHidden,
  deferPreviews,
  saving,
  completedCount,
  imageSizePolicy,
  onSave,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(() => new Set(items.map((item) => item.url)));
  const selectedItems = useMemo(() => items.filter((item) => selectedUrls.has(item.url)), [items, selectedUrls]);
  const previewUrls = useMemo(() => items.map((item) => item.previewUrl), [items]);
  const cachedPreviewUrls = useCachedMediaPreviewUrls(previewUrls, deferPreviews);

  /** 指定画像の選択状態だけを反転する。 */
  const toggleItem = (url: string) => {
    if (saving) return;
    setSelectedUrls((current) => {
      const next = new Set(current);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  return (
    <Modal visible animationType="fade" onRequestClose={saving ? undefined : onClose}>
      <SafeAreaView style={[styles.safeArea, isDark && styles.safeAreaDark]}>
        <View style={[styles.header, isDark && styles.headerDark]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="画像選択を閉じる"
            disabled={saving}
            onPress={onClose}
            style={[styles.closeButton, saving && styles.disabled]}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.linkTextDark]}>
              ‹
            </Text>
          </Pressable>
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
            minimumFontScale={0.7}
            numberOfLines={1}
            style={[styles.title, isDark && styles.textDark]}
          >
            保存する画像を選択
          </Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.selectionActions}>
          <Text style={[styles.selectionCount, isDark && styles.secondaryTextDark]}>
            {selectedItems.length} / {items.length}件を選択
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => setSelectedUrls(new Set(items.map((item) => item.url)))}
            style={[styles.selectionButton, isDark && styles.selectionButtonDark, saving && styles.disabled]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={[styles.selectionButtonText, isDark && styles.selectionButtonTextDark]}
            >
              すべて選択
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => setSelectedUrls(new Set())}
            style={[styles.selectionButton, isDark && styles.selectionButtonDark, saving && styles.disabled]}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={[styles.selectionButtonText, isDark && styles.selectionButtonTextDark]}
            >
              すべて解除
            </Text>
          </Pressable>
        </View>
        <FlatList
          data={items}
          keyExtractor={(item) => item.url}
          contentContainerStyle={styles.listContent}
          style={styles.list}
          renderItem={({ item, index }) => {
            const selected = selectedUrls.has(item.url);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`画像${index + 1} ${getMediaFileName(item)}`}
                accessibilityState={{ checked: selected, disabled: saving }}
                disabled={saving}
                onPress={() => toggleItem(item.url)}
                style={[styles.item, isDark && styles.itemDark, saving && styles.disabled]}
              >
                {previewsHidden ||
                item.previewResolver === "imgurAlbum" ||
                (deferPreviews && !cachedPreviewUrls.has(item.previewUrl)) ? (
                  <View style={[styles.previewPlaceholder, isDark && styles.previewPlaceholderDark]}>
                    <Text style={[styles.previewPlaceholderText, isDark && styles.secondaryTextDark]}>
                      {item.previewResolver === "imgurAlbum" ? "ALBUM" : "画像"}
                    </Text>
                  </View>
                ) : (
                  <CachedMediaImage
                    url={item.previewUrl}
                    autoplay={false}
                    contentFit="cover"
                    imageSizePolicy={imageSizePolicy}
                    enforceEarlyResizing
                    priority="normal"
                    statusVariant={isDark ? "dark" : "light"}
                    style={styles.preview}
                  />
                )}
                <View style={styles.itemCopy}>
                  <Text numberOfLines={1} style={[styles.fileName, isDark && styles.textDark]}>
                    {getMediaFileName(item)}
                  </Text>
                  <Text numberOfLines={1} style={[styles.url, isDark && styles.secondaryTextDark]}>
                    {item.url}
                  </Text>
                </View>
                <View style={[styles.checkbox, isDark && styles.checkboxDark, selected && styles.checkboxSelected]}>
                  {selected ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
              </Pressable>
            );
          }}
        />
        <View style={[styles.footer, isDark && styles.headerDark]}>
          <Pressable
            accessibilityRole="button"
            disabled={saving || selectedItems.length === 0}
            onPress={() => onSave(selectedItems)}
            style={[styles.saveButton, (saving || selectedItems.length === 0) && styles.disabled]}
          >
            {saving ? (
              <View style={styles.savingRow}>
                <ActivityIndicator color="#fff" size="small" />
                <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={styles.saveButtonText}>
                  保存中 {completedCount}/{selectedItems.length}
                </Text>
              </View>
            ) : (
              <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={1} style={styles.saveButtonText}>
                選択した{selectedItems.length}件を保存
              </Text>
            )}
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#f8fafc" },
  safeAreaDark: { backgroundColor: "#11161f" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#171c26" },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeIcon: { color: "#2563eb", fontSize: 34, lineHeight: 38 },
  title: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 18, fontWeight: "700", textAlign: "center" },
  headerSpacer: { width: 64 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  linkTextDark: { color: LINK_COLORS.dark },
  selectionActions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectionCount: { flexGrow: 1, minWidth: 104, color: "#475569", fontSize: 13 },
  selectionButton: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: "#dbeafe" },
  selectionButtonDark: { backgroundColor: "#172554" },
  selectionButtonText: { color: "#1d4ed8", fontSize: 12, fontWeight: "700" },
  selectionButtonTextDark: { color: "#dbeafe" },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  item: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: "#dbe3ec",
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  itemDark: { borderColor: "#303846", backgroundColor: "#171c26" },
  preview: { width: 80, height: 56, borderRadius: 7, backgroundColor: "#cbd5e1" },
  previewPlaceholder: {
    width: 80,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    backgroundColor: "#e2e8f0",
  },
  previewPlaceholderDark: { backgroundColor: "#303846" },
  previewPlaceholderText: { color: "#64748b", fontSize: 11, fontWeight: "700" },
  itemCopy: { flex: 1, minWidth: 0 },
  fileName: { color: "#0f172a", fontSize: 14, fontWeight: "700" },
  url: { marginTop: 4, color: "#64748b", fontSize: 10 },
  checkbox: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 7,
    backgroundColor: "#fff",
  },
  checkboxDark: { backgroundColor: "#111827" },
  checkboxSelected: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  checkmark: { color: "#fff", fontSize: 18, fontWeight: "800" },
  footer: { padding: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#cbd5e1", backgroundColor: "#fff" },
  saveButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  saveButtonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  savingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  disabled: { opacity: 0.5 },
});
