/** アップロード履歴の検索・表示と、固有の保存操作を構成する。 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { FavoriteResponseSearchList, SearchBookmarkButton } from "@/components/common/ResponseSearchControls";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { useFavoriteSearches } from "@/components/common/useFavoriteSearches";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useHistoryCollection } from "@/components/history/useHistoryCollection";
import { useHistoryNotice } from "@/components/history/useHistoryNotice";
import { useHistoryOperationScope } from "@/components/history/useHistoryOperationScope";
import { useHistorySelection } from "@/components/history/useHistorySelection";
import { useHistoryTitleEditor } from "@/components/history/useHistoryTitleEditor";
import { CachedMediaImage } from "@/components/media/CachedMediaImage";
import { MediaPreviewPressable } from "@/components/media/MediaPreviewPressable";
import { MediaViewerModal } from "@/components/media/MediaViewerModal";
import { VideoThumbnailPreview } from "@/components/media/VideoThumbnailPreview";
import { UploadHistoryActionMenu } from "@/components/post/UploadHistoryActionMenu";
import { UploadHistoryDateRangeFields } from "@/components/post/UploadHistoryDateRangeFields";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { copyTextToClipboard } from "@/functions/common/copyTextToClipboard";
import type { FavoriteResponseSearch } from "@/functions/common/favoriteSearch";
import { getAnimatedImageThumbnailSource } from "@/functions/media/animatedImageThumbnail";
import { getMediaImageSizePolicy, type MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { isAnimatedImageUrl, type MediaLink } from "@/functions/media/mediaUrl";
import { canDeleteUploadedImage, deleteUploadedImage } from "@/functions/upload/deleteUploadedImage";
import {
  loadUploadHistory,
  removeUploadHistoryEntries,
  type UploadHistoryEntry,
  updateUploadHistoryTitle,
} from "@/functions/upload/uploadHistory";
import {
  loadUploadHistoryFavoriteSearches,
  setUploadHistoryFavoriteSearch,
} from "@/functions/upload/uploadHistoryFavoriteSearch";
import { getUploadHistoryGridMetrics } from "@/functions/upload/uploadHistoryGrid";
import { filterUploadHistoryEntriesByDateRange } from "@/functions/upload/uploadHistoryPeriod";
import { filterUploadHistoryEntries } from "@/functions/upload/uploadHistorySearch";
import { getUploadHistoryDisplayTitle } from "@/functions/upload/uploadHistoryTitle";
import { getUploadService, type UploadSettings } from "@/functions/upload/uploadSettings";
import { UploadHistoryDeleteDialog, type UploadHistoryDeleteRequest } from "./UploadHistoryDeleteDialog";
import { UploadHistoryImportDialog } from "./UploadHistoryImportDialog";
import { uploadHistoryStyles as styles } from "./uploadHistoryStyles";

const SHORT_NOTICE_DURATION_MS = 2_500;

/** 保存先の識別子を編集状態へ渡す。 */
const getEntryKey = (entry: UploadHistoryEntry) => entry.url;

type Props = {
  visible: boolean;
  settings: UploadSettings;
  mediaSettings: MediaDisplaySettings;
  onClose: () => void;
  onSelectUrl?: (url: string) => void;
};

/** アップロード履歴を端末幅へ追従する全画面ギャラリーとして表示・管理する。 */
export function UploadHistoryModal({ visible, settings, mediaSettings, onClose, onSelectUrl }: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const grid = useMemo(
    () => getUploadHistoryGridMetrics(windowWidth - insets.left - insets.right),
    [insets.left, insets.right, windowWidth],
  );
  const imageSizePolicy = useMemo(() => getMediaImageSizePolicy(mediaSettings), [mediaSettings]);
  const scope = useHistoryOperationScope(visible);
  const { notice, showNotice, dismissNotice } = useHistoryNotice(visible);
  const {
    entries: history,
    loading,
    commitEntries: setHistory,
  } = useHistoryCollection(visible, loadUploadHistory, "アップロード履歴を読み込めませんでした", showNotice);
  const [deleteRequest, setDeleteRequest] = useState<UploadHistoryDeleteRequest | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [importVisible, setImportVisible] = useState(false);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOrMode, setSearchOrMode] = useState(false);
  const [actionEntry, setActionEntry] = useState<UploadHistoryEntry | null>(null);
  const [viewerEntryUrl, setViewerEntryUrl] = useState<string | null>(null);
  const { favoriteSearches, favoriteSearchDisabled, favoriteSearchSaving, searchBookmarked, toggleFavoriteSearch } =
    useFavoriteSearches({
      load: visible ? loadUploadHistoryFavoriteSearches : null,
      save: setUploadHistoryFavoriteSearch,
      query,
      orMode: searchOrMode,
      onError: showNotice,
      onSaved: (saved) =>
        showNotice(saved ? "検索条件をお気に入りへ追加しました" : "検索条件をお気に入りから削除しました", "neutral"),
      saveError: "検索条件を保存できませんでした",
    });

  const filteredHistory = useMemo(
    () => filterUploadHistoryEntries(history, query, searchOrMode),
    [history, query, searchOrMode],
  );
  const historyKeys = useMemo(() => history.map((entry) => entry.url), [history]);
  const filteredKeys = useMemo(() => filteredHistory.map((entry) => entry.url), [filteredHistory]);
  const {
    selectionMode,
    setSelectionMode,
    selectedKeys: selectedUrls,
    setSelectedKeys: setSelectedUrls,
    periodVisible,
    setPeriodVisible,
    periodFrom,
    setPeriodFrom,
    periodTo,
    setPeriodTo,
    allFilteredSelected,
    toggleSelection,
    toggleSelectAllFiltered,
  } = useHistorySelection(visible, historyKeys, filteredKeys);
  const {
    titleEditEntry,
    titleDraft,
    savingTitle,
    openTitleEditor: beginTitleEdit,
    closeTitleEditor,
    setTitleDraft,
    saveTitle: handleSaveTitle,
  } = useHistoryTitleEditor({
    visible,
    entries: history,
    getKey: getEntryKey,
    scope,
    save: updateUploadHistoryTitle,
    onSaved: setHistory,
    onSuccess: (title) => showNotice(title.trim() ? "タイトルを変更しました" : "タイトルを削除しました", "neutral"),
    onError: () => showNotice("タイトルを変更できませんでした", "error"),
  });

  useEffect(() => {
    if (!visible) {
      setDeleteRequest(null);
      setImportVisible(false);
      setQuery("");
      setSearchOrMode(false);
      setActionEntry(null);
      setViewerEntryUrl(null);
      setDeletingHistory(false);
      return;
    }
  }, [visible]);

  /** 投稿画面ではURLを挿入し、単独表示ではクリップボードへコピーする。 */
  const handleSelect = useCallback(
    async (entry: UploadHistoryEntry) => {
      if (onSelectUrl) {
        onSelectUrl(entry.url);
        onClose();
        return;
      }
      const operation = scope.begin("copy");
      if (!operation) return;
      try {
        await copyTextToClipboard(entry.url);
        if (!operation.isCurrent()) return;
        showNotice("URLをコピーしました", "neutral", SHORT_NOTICE_DURATION_MS);
      } catch {
        if (operation.isCurrent()) showNotice("URLをコピーできませんでした", "error");
      } finally {
        operation.finish();
      }
    },
    [onClose, onSelectUrl, showNotice, scope.begin],
  );

  /** 確認中の1件・選択件・全件を端末履歴から削除し、対応時はアップロード先からも消す。 */
  const handleDeleteHistory = useCallback(async () => {
    if (!deleteRequest) return;
    const operation = scope.begin("delete");
    if (!operation) return;
    setDeletingHistory(true);
    try {
      const targets = deleteRequest.kind === "all" ? history : deleteRequest.entries;
      const removedUrls: string[] = [];
      let remoteDeleteCount = 0;
      let failedRemoteDeleteCount = 0;
      for (const entry of targets) {
        if (!canDeleteUploadedImage(entry, settings)) {
          removedUrls.push(entry.url);
          continue;
        }
        try {
          await deleteUploadedImage(entry, settings);
          removedUrls.push(entry.url);
          remoteDeleteCount += 1;
        } catch {
          failedRemoteDeleteCount += 1;
        }
      }
      const next = await removeUploadHistoryEntries(removedUrls);
      if (!operation.isCurrent()) return;
      setHistory(next);
      setSelectedUrls((current) => new Set([...current].filter((url) => !removedUrls.includes(url))));
      if (failedRemoteDeleteCount > 0) {
        showNotice(`画像${failedRemoteDeleteCount}件を削除できませんでした。\nその画像の履歴は残しています`, "error");
      } else {
        if (targets.length === 1) {
          showNotice(
            remoteDeleteCount > 0 ? "アップロード先の画像と履歴を削除しました" : "アップロード履歴を1件削除しました",
            "warning",
          );
        } else {
          showNotice(
            remoteDeleteCount > 0
              ? `アップロード先の画像${remoteDeleteCount}件と履歴${removedUrls.length}件を削除しました`
              : `アップロード履歴を${removedUrls.length}件削除しました`,
            "warning",
          );
        }
      }
      setDeleteRequest(null);
    } catch {
      if (operation.isCurrent()) showNotice("アップロード履歴を削除できませんでした", "error");
    } finally {
      if (operation.isCurrent()) setDeletingHistory(false);
      operation.finish();
    }
  }, [deleteRequest, history, settings, showNotice, setSelectedUrls, scope.begin, setHistory]);

  /** 指定日付範囲内の履歴を削除対象として選択する。 */
  const handleSelectDateRange = useCallback(() => {
    try {
      const targets = filterUploadHistoryEntriesByDateRange(history, periodFrom, periodTo);
      setSelectedUrls(new Set(targets.map((entry) => entry.url)));
      setPeriodVisible(false);
      if (targets.length === 0) {
        showNotice("この期間の履歴はありません", "neutral");
      } else {
        showNotice(`履歴を${targets.length}件選択しました`, "neutral", SHORT_NOTICE_DURATION_MS);
      }
    } catch (reason) {
      showNotice(reason instanceof Error ? reason.message : "期間を指定できませんでした", "error");
    }
  }, [history, periodFrom, periodTo, showNotice, setPeriodVisible, setSelectedUrls]);

  /** 保存済みのお気に入り検索を検索欄へ適用する。 */
  const applyFavoriteSearch = useCallback((favorite: FavoriteResponseSearch) => {
    setQuery(favorite.query);
    setSearchOrMode(favorite.orMode);
  }, []);

  /** Androidの戻る操作では入力・削除確認を履歴画面より先に閉じる。 */
  const closeHistory = useCallback(() => {
    if (titleEditEntry) {
      if (!savingTitle) {
        closeTitleEditor();
      }
      return;
    }
    if (periodVisible) {
      setPeriodVisible(false);
      return;
    }
    if (actionEntry) {
      setActionEntry(null);
      return;
    }
    if (importVisible) {
      if (!importing) {
        setImportVisible(false);
      }
      return;
    }
    if (deleteRequest) {
      if (!deletingHistory) {
        setDeleteRequest(null);
      }
      return;
    }
    if (selectionMode) {
      setSelectionMode(false);
      setSelectedUrls(new Set());
      return;
    }
    onClose();
  }, [
    actionEntry,
    deleteRequest,
    deletingHistory,
    importVisible,
    importing,
    onClose,
    savingTitle,
    selectionMode,
    periodVisible,
    titleEditEntry,
    setSelectedUrls,
    setSelectionMode,
    setPeriodVisible,
    closeTitleEditor,
  ]);
  const selectedEntries = useMemo(
    () => (selectedUrls.size === 0 ? [] : history.filter((entry) => selectedUrls.has(entry.url))),
    [history, selectedUrls],
  );
  const viewerMediaItems = useMemo<MediaLink[]>(
    () =>
      history.map((entry) => ({
        displayName: getUploadHistoryDisplayTitle(entry),
        url: entry.url,
        previewUrl: entry.url,
        type: entry.mediaKind,
        previewType: entry.mediaKind,
        openInApp: true,
      })),
    [history],
  );
  const viewerIndex = viewerEntryUrl === null ? -1 : viewerMediaItems.findIndex((item) => item.url === viewerEntryUrl);
  const previewSize = grid.itemWidth;

  return (
    <Modal animationType="slide" onRequestClose={closeHistory} visible={visible}>
      <OuterThemedSafeAreaView style={[styles.screen, isDark && styles.screenDark]}>
        <View style={[styles.header, isDark && styles.headerDark]}>
          <Pressable
            accessibilityLabel="アップロード履歴を閉じる"
            accessibilityRole="button"
            hitSlop={8}
            onPress={closeHistory}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <Text allowFontScaling={false} style={[styles.backIcon, isDark && styles.linkTextDark]}>
              ‹
            </Text>
          </Pressable>
          <View style={styles.headerTitleBox}>
            <Text numberOfLines={1} style={[styles.title, isDark && styles.textDark]}>
              アップロード履歴
            </Text>
            <Text numberOfLines={1} style={[styles.subtitle, isDark && styles.secondaryTextDark]}>
              {query.trim() ? `${filteredHistory.length} / ${history.length}件` : `${history.length}件`} ・ タップで
              {selectionMode ? "選択" : onSelectUrl ? "投稿へ追加" : "URLをコピー"}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityLabel="画像URLをアップロード履歴へ追加"
              accessibilityRole="button"
              onPress={() => setImportVisible(true)}
              style={({ pressed }) => [
                styles.importButton,
                isDark && styles.importButtonDark,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.importButtonText, isDark && styles.importButtonTextDark]}>＋追加</Text>
            </Pressable>
            {history.length > 0 ? (
              <Pressable
                accessibilityLabel={selectionMode ? "アップロード履歴の選択削除を終了" : "削除する履歴を選択"}
                accessibilityRole="button"
                onPress={() => {
                  setSelectionMode((current) => !current);
                  setSelectedUrls(new Set());
                }}
                style={({ pressed }) => [
                  styles.clearButton,
                  isDark && styles.clearButtonDark,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.clearButtonText, isDark && styles.deleteTextDark]}>
                  {selectionMode ? "完了" : "選択削除"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {history.length > 0 ? (
          <View style={[styles.searchPanel, isDark && styles.searchAreaDark]}>
            <View style={styles.searchArea}>
              <View style={styles.searchField}>
                <TextInput
                  accessibilityLabel="アップロード履歴を検索"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setQuery}
                  placeholder="ファイル名・URL・サービスを検索"
                  placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
                  returnKeyType="search"
                  style={[styles.searchInput, isDark && styles.searchInputDark]}
                  value={query}
                />
                {query.length > 0 ? (
                  <Pressable
                    accessibilityLabel="検索文字を消去"
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => setQuery("")}
                    style={({ pressed }) => [styles.searchClear, pressed && styles.pressed]}
                  >
                    <Text allowFontScaling={false} style={[styles.searchClearText, isDark && styles.secondaryTextDark]}>
                      ×
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <SearchOrModeToggle enabled={searchOrMode} onChange={setSearchOrMode} />
              <SearchBookmarkButton
                active={searchBookmarked}
                disabled={favoriteSearchDisabled}
                saving={favoriteSearchSaving}
                onPress={() => void toggleFavoriteSearch()}
              />
            </View>
            {favoriteSearches.length > 0 ? (
              <View style={styles.favoriteSearchList}>
                <FavoriteResponseSearchList favorites={favoriteSearches} onSelect={applyFavoriteSearch} />
              </View>
            ) : null}
          </View>
        ) : null}

        {selectionMode ? (
          <View style={[styles.selectionToolbar, isDark && styles.selectionToolbarDark]}>
            <Text style={[styles.selectionCount, isDark && styles.textDark]}>{selectedUrls.size}件選択</Text>
            <View style={styles.selectionActions}>
              <Pressable
                accessibilityRole="button"
                disabled={filteredHistory.length === 0}
                onPress={toggleSelectAllFiltered}
                style={({ pressed }) => [styles.selectionButton, pressed && styles.pressed]}
              >
                <Text style={[styles.selectionButtonText, isDark && styles.linkTextDark]}>
                  {allFilteredSelected ? "全選択解除" : "全選択"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel="期間を指定してアップロード履歴を選択"
                accessibilityRole="button"
                onPress={() => setPeriodVisible(true)}
                style={({ pressed }) => [styles.selectionButton, pressed && styles.pressed]}
              >
                <Text style={[styles.selectionButtonText, isDark && styles.linkTextDark]}>期間指定</Text>
              </Pressable>
              <Pressable
                accessibilityLabel={`選択したアップロード履歴${selectedUrls.size}件を削除`}
                accessibilityRole="button"
                disabled={selectedEntries.length === 0}
                onPress={() => setDeleteRequest({ entries: selectedEntries, kind: "entries" })}
                style={[styles.selectionDeleteButton, selectedEntries.length === 0 && styles.disabled]}
              >
                <Text style={styles.selectionDeleteText}>削除 ({selectedUrls.size})</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="アップロード履歴をすべて削除"
                accessibilityRole="button"
                onPress={() => setDeleteRequest({ kind: "all" })}
                style={styles.selectionDeleteButton}
              >
                <Text style={styles.selectionDeleteText}>全削除</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {loading ? <ActivityIndicator size="large" style={styles.loading} /> : null}
        {!loading && history.length === 0 ? (
          <View style={styles.empty}>
            <View style={[styles.emptyIcon, isDark && styles.emptyIconDark]}>
              <Text allowFontScaling={false} style={styles.emptyIconText}>
                ▧
              </Text>
            </View>
            <Text style={[styles.emptyTitle, isDark && styles.textDark]}>アップロード履歴はまだありません</Text>
            <Text style={[styles.emptyText, isDark && styles.secondaryTextDark]}>
              投稿画面から画像や動画をアップロードすると、ここから再利用できます。
            </Text>
          </View>
        ) : null}

        {!loading && history.length > 0 && filteredHistory.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, isDark && styles.textDark]}>検索結果はありません</Text>
            <Text style={[styles.emptyText, isDark && styles.secondaryTextDark]}>検索語を変えてお試しください。</Text>
          </View>
        ) : null}

        {!loading && filteredHistory.length > 0 ? (
          <View style={styles.gridFrame}>
            <FlatList
              key={`upload-history-${grid.columnCount}`}
              columnWrapperStyle={styles.gridRow}
              contentContainerStyle={[styles.gridContent, { width: grid.contentWidth }]}
              data={filteredHistory}
              extraData={{ selectedUrls, selectionMode }}
              initialNumToRender={grid.columnCount * 4}
              keyExtractor={(entry) => `${entry.id}-${entry.uploadedAt}`}
              maxToRenderPerBatch={grid.columnCount * 3}
              numColumns={grid.columnCount}
              removeClippedSubviews
              renderItem={({ item: entry }) => {
                const serviceName = entry.serviceId === "unknown" ? "外部画像" : getUploadService(entry.serviceId).name;
                const retentionLabel =
                  entry.retentionUnknown || entry.serviceId === "unknown"
                    ? "不明"
                    : getUploadService(entry.serviceId).retention;
                const label = getUploadHistoryDisplayTitle(entry);
                const selected = selectedUrls.has(entry.url);
                return (
                  <View
                    style={[
                      styles.card,
                      { width: grid.itemWidth },
                      isDark && styles.cardDark,
                      selected && styles.cardSelected,
                    ]}
                  >
                    <MediaPreviewPressable
                      accessibilityLabel={
                        selectionMode
                          ? `${label}を削除対象として${selected ? "選択解除" : "選択"}`
                          : `${label}の${onSelectUrl ? "URLを投稿へ追加" : "URLをコピー"}。長押しで操作`
                      }
                      accessibilityRole={selectionMode ? "checkbox" : "button"}
                      accessibilityState={selectionMode ? { checked: selected } : undefined}
                      delayLongPress={500}
                      onLongPress={() => {
                        if (!selectionMode) setActionEntry(entry);
                      }}
                      onPress={() => (selectionMode ? toggleSelection(entry.url) : void handleSelect(entry))}
                      style={({ pressed }) => pressed && styles.cardPressed}
                    >
                      <View
                        style={[
                          styles.preview,
                          { width: previewSize, height: previewSize },
                          isDark && styles.previewDark,
                        ]}
                      >
                        {entry.mediaKind === "video" ? (
                          <VideoThumbnailPreview
                            url={entry.url}
                            width={previewSize}
                            height={previewSize}
                            borderRadius={0}
                            dark={isDark}
                          />
                        ) : (
                          <CachedMediaImage
                            url={entry.url}
                            autoplay={false}
                            contentFit="cover"
                            imageSizePolicy={imageSizePolicy}
                            recyclingKey={entry.url}
                            sourceResolver={isAnimatedImageUrl(entry.url) ? getAnimatedImageThumbnailSource : undefined}
                            style={StyleSheet.absoluteFill}
                          />
                        )}
                        <View pointerEvents="none" style={styles.serviceBadge}>
                          <Text numberOfLines={1} style={styles.serviceBadgeText}>
                            {entry.mediaKind === "video" ? "▶ " : ""}
                            {serviceName}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.cardMeta}>
                        <Text numberOfLines={1} style={[styles.fileName, isDark && styles.textDark]}>
                          {label}
                        </Text>
                        <Text numberOfLines={1} style={[styles.retention, isDark && styles.secondaryTextDark]}>
                          期限：{retentionLabel}
                        </Text>
                      </View>
                    </MediaPreviewPressable>
                    {selectionMode ? (
                      <View pointerEvents="none" style={[styles.cardCheckbox, selected && styles.cardCheckboxSelected]}>
                        {selected ? <Text style={styles.cardCheckmark}>✓</Text> : null}
                      </View>
                    ) : (
                      <Pressable
                        accessibilityLabel={`${label}の履歴を削除`}
                        accessibilityRole="button"
                        hitSlop={4}
                        onPress={() => setDeleteRequest({ entries: [entry], kind: "entries" })}
                        style={({ pressed }) => [styles.cardDelete, pressed && styles.cardDeletePressed]}
                      >
                        <Text allowFontScaling={false} style={styles.cardDeleteIcon}>
                          ×
                        </Text>
                      </Pressable>
                    )}
                  </View>
                );
              }}
              windowSize={5}
            />
          </View>
        ) : null}

        {importVisible ? (
          <UploadHistoryImportDialog
            isDark={isDark}
            importing={importing}
            onBusyChange={setImporting}
            onClose={() => setImportVisible(false)}
            onImported={(entries) => {
              setHistory(entries);
              setImportVisible(false);
              showNotice("画像URLを履歴へ追加しました", "neutral", SHORT_NOTICE_DURATION_MS);
            }}
            onError={(message) => showNotice(message, "error")}
          />
        ) : null}

        {periodVisible ? (
          <View style={[styles.confirmOverlay, popupLayout.overlayStyle]}>
            <View accessibilityViewIsModal style={[styles.confirmBox, isDark && styles.confirmBoxDark]}>
              <Text style={[styles.confirmTitle, isDark && styles.textDark]}>期間を指定して選択</Text>
              <Text style={[styles.importDetail, isDark && styles.secondaryTextDark]}>
                アップロード日時が範囲内の履歴を選択します。開始日または終了日の片方だけでも指定できます。外部URLは履歴へ追加した日時で判定します。
              </Text>
              <UploadHistoryDateRangeFields
                from={periodFrom}
                isDark={isDark}
                onFromChange={setPeriodFrom}
                onToChange={setPeriodTo}
                to={periodTo}
              />
              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPeriodVisible(false)}
                  style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
                >
                  <Text style={[styles.cancelButtonText, isDark && styles.secondaryTextDark]}>キャンセル</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={handleSelectDateRange}
                  style={styles.confirmImportButton}
                >
                  <Text style={styles.confirmDeleteText}>選択</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        {titleEditEntry ? (
          <View style={[styles.confirmOverlay, popupLayout.overlayStyle]}>
            <View accessibilityViewIsModal style={[styles.confirmBox, isDark && styles.confirmBoxDark]}>
              <Text style={[styles.confirmTitle, isDark && styles.textDark]}>タイトルを編集</Text>
              <Text style={[styles.importDetail, isDark && styles.secondaryTextDark]}>
                アップロード履歴と画像ビューに表示するタイトルです。空欄で保存すると元のファイル名に戻ります。
              </Text>
              <TextInput
                accessibilityLabel="アップロード履歴のタイトル"
                autoFocus
                editable={!savingTitle}
                maxLength={120}
                onChangeText={setTitleDraft}
                onSubmitEditing={() => void handleSaveTitle()}
                placeholder={titleEditEntry.fileName || "アップロード画像"}
                placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
                returnKeyType="done"
                selectTextOnFocus
                style={[styles.importInput, isDark && styles.importInputDark]}
                value={titleDraft}
              />
              <View style={styles.confirmActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={savingTitle}
                  onPress={() => {
                    closeTitleEditor();
                  }}
                  style={({ pressed }) => [styles.cancelButton, pressed && styles.pressed]}
                >
                  <Text style={[styles.cancelButtonText, isDark && styles.secondaryTextDark]}>キャンセル</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={savingTitle}
                  onPress={() => void handleSaveTitle()}
                  style={[styles.confirmImportButton, savingTitle && styles.disabled]}
                >
                  {savingTitle ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.confirmDeleteText}>保存</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        {deleteRequest ? (
          <UploadHistoryDeleteDialog
            request={deleteRequest}
            history={history}
            settings={settings}
            isDark={isDark}
            deleting={deletingHistory}
            onCancel={() => setDeleteRequest(null)}
            onConfirm={handleDeleteHistory}
          />
        ) : null}
        <UploadHistoryActionMenu
          entry={actionEntry}
          title={actionEntry ? getUploadHistoryDisplayTitle(actionEntry) : ""}
          useUrlLabel={onSelectUrl ? "URLを投稿へ追加" : "URLをコピー"}
          onClose={() => setActionEntry(null)}
          onDelete={() => {
            if (!actionEntry) return;
            setDeleteRequest({ entries: [actionEntry], kind: "entries" });
            setActionEntry(null);
          }}
          onEditTitle={() => {
            if (!actionEntry) return;
            beginTitleEdit(actionEntry, actionEntry.title ?? getUploadHistoryDisplayTitle(actionEntry));
            setActionEntry(null);
          }}
          onUseUrl={() => {
            if (!actionEntry) return;
            const entry = actionEntry;
            setActionEntry(null);
            void handleSelect(entry);
          }}
          onView={() => {
            if (!actionEntry) return;
            setViewerEntryUrl(actionEntry.url);
            setActionEntry(null);
          }}
        />
        {viewerIndex >= 0 ? (
          <MediaViewerModal
            mediaItems={viewerMediaItems}
            initialIndex={viewerIndex}
            saveImmediately={mediaSettings.saveMediaImmediately}
            saveDirectoryUri={mediaSettings.saveDirectoryUri}
            imageSizePolicy={imageSizePolicy}
            onClose={() => setViewerEntryUrl(null)}
          />
        ) : null}
        {notice ? (
          <TransientErrorBadge
            key={notice.id}
            durationMs={notice.durationMs}
            message={notice.message}
            onDismiss={dismissNotice}
            tone={notice.tone}
          />
        ) : null}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}
