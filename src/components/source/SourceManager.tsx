/** 設定カテゴリの一覧と詳細画面、掲示板の管理を表示する。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Keyboard, Modal, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { useTransientErrorState } from "@/components/common/useTransientErrorState";
import { MediaSettingsPanel } from "@/components/media/MediaSettingsPanel";
import { PostIdentityManager } from "@/components/post/PostIdentityManager";
import { BackgroundDatSettingsPanel } from "@/components/settings/BackgroundDatSettingsPanel";
import { DeveloperSettingsPanel } from "@/components/settings/DeveloperSettingsPanel";
import { DonguriSettingsPanel } from "@/components/settings/DonguriSettingsPanel";
import { FooterSettingsPanel } from "@/components/settings/FooterSettingsPanel";
import { GestureFlickSettingsPanel } from "@/components/settings/GestureFlickSettingsPanel";
import { InteractionSettingsPanel } from "@/components/settings/InteractionSettingsPanel";
import { KakikomiLogPanel } from "@/components/settings/KakikomiLogPanel";
import { ResponseDisplaySettingsPanel } from "@/components/settings/ResponseDisplaySettingsPanel";
import { SettingsBackupPanel } from "@/components/settings/SettingsBackupPanel";
import { ThemeSettingsPanel } from "@/components/settings/ThemeSettingsPanel";
import { UploadSettingsPanel } from "@/components/settings/UploadSettingsPanel";
import { WordMarkerSettingsPanel } from "@/components/settings/WordMarkerSettingsPanel";
import { styles } from "@/components/source/SourceManager.styles";
import { SETTINGS_SECTIONS, type SettingsSection, searchSettings } from "@/components/source/settingsCatalog";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";
import type { BackgroundDatSettings } from "@/functions/backgroundDat/backgroundDatSettings";
import { getBoardUrlKey } from "@/functions/board/boardDisplay";
import { type Board, FEEDBACK_BOARD } from "@/functions/board/fetchBoards";
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { NgRule } from "@/functions/ng/ngRules";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { SettingsBackupSnapshot } from "@/functions/settings/settingsBackup";
import { fetchAutomaticSourceName } from "@/functions/source/fetchAutomaticSourceName";
import type { BbsSource } from "@/functions/source/sourceStorage";
import type { BoardWordMarkerSetting } from "@/functions/thread/boardWordMarkers";
import type { ResponseLayoutTestOptions } from "@/functions/thread/responseLayoutTestData";
import type { ThreadSortMode } from "@/functions/thread/threadListPreferences";
import type { UploadSettings } from "@/functions/upload/uploadSettings";

type Props = {
  visible: boolean;
  initialSection?: SettingsSection | null;
  initialBoardUrl?: string | null;
  sources: BbsSource[];
  boards: readonly Board[];
  favoriteBoards: Board[];
  favoriteBoardsAsTop: boolean;
  mediaSettings: MediaDisplaySettings;
  interactionSettings: InteractionSettings;
  uploadSettings: UploadSettings;
  ngRules: NgRule[];
  wordMarkerSettings: BoardWordMarkerSetting[];
  onSaveWordMarkerSettings: (settings: BoardWordMarkerSetting[], displayed: BoardWordMarkerSetting[]) => Promise<void>;
  threadSortMode: ThreadSortMode;
  requiredSourceSetup?: boolean;
  onSave: (sources: BbsSource[], options?: { refreshActive?: boolean }) => Promise<void>;
  onMoveFavoriteBoard: (boardUrl: string, offset: -1 | 1) => Promise<void>;
  onDeleteFavoriteBoard: (boardUrl: string) => Promise<void>;
  onSaveFavoriteBoardsAsTop: (enabled: boolean) => Promise<void>;
  onSaveMediaSettings: (settings: MediaDisplaySettings) => Promise<void>;
  onSaveInteractionSettings: (settings: InteractionSettings) => Promise<void>;
  onSaveUploadSettings: (settings: UploadSettings) => Promise<void>;
  onImportSettingsBackup: (snapshot: SettingsBackupSnapshot) => Promise<void>;
  onBackgroundDatSettingsChange: (settings: BackgroundDatSettings) => void;
  responseLayoutTestOptions: ResponseLayoutTestOptions;
  onOpenResponseLayoutTest: (options: ResponseLayoutTestOptions) => Promise<void>;
  onClose: () => void;
};

/**
 * 登録済み掲示板、投稿者情報、表示・操作設定を管理する画面を表示する。
 * @param props 表示状態、掲示板一覧、各種設定、保存処理、終了処理。
 * @returns 掲示板管理用のモーダル。
 */
export function SourceManager({
  visible,
  initialSection = null,
  initialBoardUrl = null,
  sources,
  boards,
  favoriteBoards,
  favoriteBoardsAsTop,
  mediaSettings,
  interactionSettings,
  uploadSettings,
  ngRules,
  wordMarkerSettings,
  onSaveWordMarkerSettings,
  threadSortMode,
  requiredSourceSetup = false,
  onSave,
  onMoveFavoriteBoard,
  onDeleteFavoriteBoard,
  onSaveFavoriteBoardsAsTop,
  onSaveMediaSettings,
  onSaveInteractionSettings,
  onSaveUploadSettings,
  onImportSettingsBackup,
  onBackgroundDatSettingsChange,
  responseLayoutTestOptions,
  onOpenResponseLayoutTest,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  const [section, setSection] = useState<SettingsSection | null>(null);
  const [settingsQuery, setSettingsQuery] = useState("");
  const categoryScrollOffset = useRef({ x: 0, y: 0 });
  const [editing, setEditing] = useState<BbsSource | null>(null);
  const [name, setName] = useState("");
  const [menuUrl, setMenuUrl] = useState("");
  const { error, errorSummary, dismissError, reportError } = useTransientErrorState();
  const [pendingDelete, setPendingDelete] = useState<BbsSource | null>(null);
  const [pendingFavoriteDelete, setPendingFavoriteDelete] = useState<Board | null>(null);
  const [savingSource, setSavingSource] = useState(false);
  const [movingSourceId, setMovingSourceId] = useState<string | null>(null);
  const [movingFavoriteBoardUrl, setMovingFavoriteBoardUrl] = useState<string | null>(null);
  const [deletingFavoriteBoard, setDeletingFavoriteBoard] = useState(false);
  const [savingFavoriteTop, setSavingFavoriteTop] = useState(false);

  const normalizedSettingsQuery = settingsQuery.trim().toLocaleLowerCase();
  const settingsSearchResults = useMemo(() => searchSettings(normalizedSettingsQuery), [normalizedSettingsQuery]);
  const selectedSection = SETTINGS_SECTIONS.find((item) => item.id === section);
  const feedbackBoardRegistered = sources.some(
    (source) => getBoardUrlKey(source.menuUrl) === getBoardUrlKey(FEEDBACK_BOARD.url),
  );
  const openedFromShortcut = initialSection !== null;

  useEffect(() => {
    if (!visible) {
      categoryScrollOffset.current = { x: 0, y: 0 };
      return;
    }
    setSection(initialSection);
  }, [initialSection, visible]);

  useEffect(() => {
    if (!visible || !requiredSourceSetup || sources.length > 0 || editing || section === "backup") return;
    setSection("sources");
    setEditing({ id: `${Date.now()}-${Math.random()}`, name: "", menuUrl: "" });
    setName("");
    setMenuUrl("");
    dismissError();
    setPendingDelete(null);
  }, [dismissError, editing, requiredSourceSetup, section, sources.length, visible]);

  /** 編集状態を破棄して設定モーダルを閉じる。 */
  const handleClose = () => {
    if (requiredSourceSetup && sources.length === 0) return;
    setEditing(null);
    setPendingDelete(null);
    setPendingFavoriteDelete(null);
    setSection(null);
    setSettingsQuery("");
    dismissError();
    onClose();
  };

  /** Androidの戻る操作では、内側の確認・編集画面から一段ずつ戻る。 */
  const handleRequestClose = () => {
    if (pendingFavoriteDelete) {
      if (!deletingFavoriteBoard) setPendingFavoriteDelete(null);
      return;
    }
    if (pendingDelete) {
      setPendingDelete(null);
      return;
    }
    if (editing) {
      if (requiredSourceSetup && sources.length === 0) return;
      setEditing(null);
      dismissError();
      return;
    }
    if (section !== null) {
      if (openedFromShortcut) {
        handleClose();
        return;
      }
      setSection(null);
      setSettingsQuery("");
      return;
    }
    handleClose();
  };

  /** 追加または編集フォームを指定した初期値で開く。 */
  const beginEdit = (source?: BbsSource) => {
    setSection("sources");
    setSettingsQuery("");
    setEditing(source ?? { id: `${Date.now()}-${Math.random()}`, name: "", menuUrl: "" });
    setName(source?.name ?? "");
    setMenuUrl(source?.menuUrl ?? "");
    dismissError();
    setPendingDelete(null);
  };

  /** 検索結果に対応するカテゴリへ移動し、通常の設定画面へ戻す。 */
  const openSearchResult = (nextSection: SettingsSection) => {
    Keyboard.dismiss();
    setSection(nextSection);
    setSettingsQuery("");
  };

  /** 入力値を検証し、掲示板設定を追加または更新する。 */
  const commit = async (sourceId: string, urlToSave: string, nameToSave: string) => {
    if (savingSource) return;
    const trimmedUrl = urlToSave.trim();
    if (!parseExternalHttpUrl(trimmedUrl)) {
      return reportError(
        "URLの形式を確認してください",
        "ユーザー名・パスワードを含まないHTTP(S)のURLを入力してください",
      );
    }
    const exists = sources.some((source) => source.id === sourceId);
    const completesInitialSetup = requiredSourceSetup && sources.length === 0 && !exists;
    let resolvedName = nameToSave.trim();
    let resolvingName = !resolvedName;
    setSavingSource(true);
    dismissError();
    try {
      if (!resolvedName) {
        resolvedName = await fetchAutomaticSourceName(trimmedUrl);
        setName(resolvedName);
        resolvingName = false;
      }
      const nextSource = { id: sourceId, name: resolvedName, menuUrl: trimmedUrl };
      await onSave(
        exists ? sources.map((source) => (source.id === sourceId ? nextSource : source)) : [...sources, nextSource],
      );
      setEditing(null);
      if (completesInitialSetup) {
        setSection(null);
        onClose();
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "保存できませんでした";
      reportError(
        resolvingName ? "掲示板名を取得できませんでした" : "掲示板を保存できませんでした",
        resolvingName ? `タイトルを自動取得できませんでした。${message}` : message,
      );
    } finally {
      setSavingSource(false);
    }
  };

  /** 削除確認中の掲示板を保存一覧から取り除く。 */
  const remove = async () => {
    if (!pendingDelete) return;
    await onSave(sources.filter((item) => item.id !== pendingDelete.id));
    setPendingDelete(null);
  };

  /**
   * 登録済み掲示板を一つ上または下へ移動し、表示順を保存する。
   * @param sourceIndex 移動する掲示板の現在位置。
   * @param offset 移動方向。上は-1、下は1。
   */
  const moveSource = async (sourceIndex: number, offset: -1 | 1) => {
    const targetIndex = sourceIndex + offset;
    const source = sources[sourceIndex];
    if (!source || targetIndex < 0 || targetIndex >= sources.length || movingSourceId) return;

    const nextSources = [...sources];
    [nextSources[sourceIndex], nextSources[targetIndex]] = [nextSources[targetIndex], nextSources[sourceIndex]];
    setMovingSourceId(source.id);
    dismissError();
    try {
      await onSave(nextSources, { refreshActive: false });
    } catch (reason) {
      reportError(
        "掲示板の順番を保存できませんでした",
        reason instanceof Error ? reason.message : "掲示板の順番を保存できませんでした",
      );
    } finally {
      setMovingSourceId(null);
    }
  };

  /**
   * お気に入り板を一つ上または下へ移動し、保存が終わるまで重複操作を止める。
   * @param boardUrl 移動対象の板URL。
   * @param offset 移動方向。上は-1、下は1。
   */
  const moveFavoriteBoard = async (boardUrl: string, offset: -1 | 1) => {
    if (movingFavoriteBoardUrl || deletingFavoriteBoard) return;
    setMovingFavoriteBoardUrl(boardUrl);
    dismissError();
    try {
      await onMoveFavoriteBoard(boardUrl, offset);
    } catch (reason) {
      reportError(
        "お気に入り板の順番を保存できませんでした",
        reason instanceof Error ? reason.message : "お気に入り板の順番を保存できませんでした",
      );
    } finally {
      setMovingFavoriteBoardUrl(null);
    }
  };

  /** 確認中の板をお気に入りから削除し、保存中の重複操作を防ぐ。 */
  const deleteFavoriteBoard = async () => {
    if (!pendingFavoriteDelete || deletingFavoriteBoard) return;
    setDeletingFavoriteBoard(true);
    dismissError();
    try {
      await onDeleteFavoriteBoard(pendingFavoriteDelete.url);
      setPendingFavoriteDelete(null);
    } catch (reason) {
      reportError(
        "お気に入り板を削除できませんでした",
        reason instanceof Error ? reason.message : "お気に入り板を削除できませんでした",
      );
    } finally {
      setDeletingFavoriteBoard(false);
    }
  };

  /** お気に入り板一覧を起動時のTOPにする設定を保存する。 */
  const changeFavoriteBoardsAsTop = async (enabled: boolean) => {
    setSavingFavoriteTop(true);
    dismissError();
    try {
      await onSaveFavoriteBoardsAsTop(enabled);
    } catch (reason) {
      reportError(
        "最初に表示する画面を変更できませんでした",
        reason instanceof Error ? reason.message : "最初に表示する画面を変更できませんでした",
      );
    } finally {
      setSavingFavoriteTop(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleRequestClose}>
      <OuterThemedSafeAreaView style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.header, isDark && styles.headerDark]}>
          {requiredSourceSetup && sources.length === 0 && section !== "backup" ? (
            <View style={styles.headerButton} />
          ) : (
            <Pressable
              accessibilityLabel={section === null || openedFromShortcut ? "設定を閉じる" : "設定カテゴリーへ戻る"}
              onPress={handleRequestClose}
              style={styles.headerButton}
            >
              <Text allowFontScaling={false} style={[styles.backIcon, isDark && styles.linkTextDark]}>
                ‹
              </Text>
            </Pressable>
          )}
          <View style={styles.headerHeading}>
            <Text
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.2}
              minimumFontScale={0.7}
              numberOfLines={1}
              style={[styles.title, isDark && styles.primaryTextDark]}
            >
              {requiredSourceSetup && section !== "backup" ? "掲示板の初期設定" : (selectedSection?.label ?? "設定")}
            </Text>
            {!editing && section === "sources" && !feedbackBoardRegistered ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="要望・テスト板を追加"
                disabled={savingSource}
                onPress={() => commit(`${Date.now()}-${Math.random()}`, FEEDBACK_BOARD.url, FEEDBACK_BOARD.name)}
                style={styles.headerAction}
              >
                <Text
                  maxFontSizeMultiplier={1.2}
                  numberOfLines={1}
                  style={[styles.headerActionText, isDark && styles.linkTextDark]}
                >
                  要望・テスト板＋
                </Text>
              </Pressable>
            ) : null}
          </View>
          {!editing && section === "sources" ? (
            <Pressable
              accessibilityLabel="掲示板を追加"
              disabled={savingSource}
              onPress={() => beginEdit()}
              style={styles.headerAction}
            >
              <Text
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                style={[styles.headerActionText, isDark && styles.linkTextDark]}
              >
                追加
              </Text>
            </Pressable>
          ) : (
            <View style={styles.headerAction} />
          )}
        </View>
        {editing ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={isDark && styles.surfaceDark}
            contentContainerStyle={[styles.formScreen, isDark && styles.surfaceDark]}
          >
            {requiredSourceSetup && sources.length === 0 ? (
              <>
                <Text style={[styles.setupDescription, isDark && styles.secondaryTextDark]}>
                  利用する掲示板を登録してください。トップページ、BBSMENU、または板のURLを指定できます。
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setEditing(null);
                    setSection("backup");
                  }}
                  style={[styles.restoreButton, isDark && styles.secondaryButtonDark]}
                >
                  <Text style={[styles.restoreButtonText, isDark && styles.primaryTextDark]}>バックアップから復元</Text>
                </Pressable>
              </>
            ) : null}
            <Text style={[styles.editorTitle, isDark && styles.primaryTextDark]}>
              {sources.some((item) => item.id === editing.id) ? "編集" : "追加"}
            </Text>
            <Text style={[styles.label, isDark && styles.secondaryTextDark]}>トップページ・BBSMENU・板URL</Text>
            <TextInput
              autoFocus
              value={menuUrl}
              onChangeText={setMenuUrl}
              placeholder="例: https://oimo.bbs.patatan.com/"
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              autoCapitalize="none"
              keyboardType="url"
              style={[styles.input, isDark && styles.inputDark]}
            />
            <Text style={[styles.label, isDark && styles.secondaryTextDark]}>タイトル（任意）</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="空欄なら板情報から自動取得します"
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              style={[styles.input, isDark && styles.inputDark]}
            />
            <View style={styles.actions}>
              {requiredSourceSetup && sources.length === 0 ? null : (
                <Pressable
                  onPress={() => setEditing(null)}
                  style={[styles.secondaryButton, isDark && styles.secondaryButtonDark]}
                >
                  <Text style={[styles.secondaryButtonText, isDark && styles.primaryTextDark]}>キャンセル</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityState={{ disabled: savingSource }}
                disabled={savingSource}
                onPress={() => commit(editing.id, menuUrl, name)}
                style={[styles.primaryButton, savingSource && styles.disabledButton]}
              >
                <Text style={styles.primaryText}>{savingSource ? "保存中…" : "保存"}</Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <View style={[styles.content, isDark && styles.containerDark]}>
            {section === null ? (
              <>
                <View style={[styles.searchSurface, isDark && styles.searchSurfaceDark]}>
                  <View style={styles.searchIcon}>
                    <View style={styles.searchIconCircle} />
                    <View style={styles.searchIconHandle} />
                  </View>
                  <TextInput
                    accessibilityLabel="設定を検索"
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={setSettingsQuery}
                    placeholder="設定を検索"
                    placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
                    returnKeyType="search"
                    style={[styles.searchInput, isDark && styles.primaryTextDark]}
                    value={settingsQuery}
                  />
                  {settingsQuery.length > 0 ? (
                    <Pressable
                      accessibilityLabel="検索語を消去"
                      onPress={() => setSettingsQuery("")}
                      style={styles.clearSearch}
                    >
                      <Text style={styles.clearSearchText}>×</Text>
                    </Pressable>
                  ) : null}
                </View>
                {normalizedSettingsQuery ? (
                  <FlatList
                    key="settings-search"
                    contentContainerStyle={styles.searchResults}
                    data={settingsSearchResults}
                    keyboardShouldPersistTaps="handled"
                    keyExtractor={(item) => `${item.section}-${item.title}`}
                    renderItem={({ item }) => (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => openSearchResult(item.section)}
                        style={({ pressed }) => [
                          styles.searchResult,
                          isDark && styles.surfaceDark,
                          pressed && styles.pressedResult,
                          isDark && pressed && styles.pressedResultDark,
                        ]}
                      >
                        <View style={styles.searchResultCopy}>
                          <Text style={[styles.searchResultTitle, isDark && styles.primaryTextDark]}>{item.title}</Text>
                          <Text style={[styles.searchResultDescription, isDark && styles.secondaryTextDark]}>
                            {item.description}
                          </Text>
                          <Text style={[styles.searchResultSection, isDark && styles.linkTextDark]}>
                            {SETTINGS_SECTIONS.find((candidate) => candidate.id === item.section)?.label}
                          </Text>
                        </View>
                        <Text style={styles.chevron}>›</Text>
                      </Pressable>
                    )}
                    ListEmptyComponent={
                      <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>一致する設定がありません。</Text>
                    }
                  />
                ) : (
                  <FlatList
                    key="settings-categories"
                    contentContainerStyle={styles.categoryList}
                    contentOffset={categoryScrollOffset.current}
                    data={SETTINGS_SECTIONS}
                    // 復元先が末尾でも初回レイアウトで届くよう、少数のカテゴリをすべて描画する。
                    initialNumToRender={SETTINGS_SECTIONS.length}
                    onScroll={(event) => {
                      categoryScrollOffset.current = { x: 0, y: Math.max(0, event.nativeEvent.contentOffset.y) };
                    }}
                    scrollEventThrottle={16}
                    keyExtractor={(item) => item.id}
                    renderItem={({ item }) => (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setSection(item.id)}
                        style={({ pressed }) => [
                          styles.categoryRow,
                          isDark && styles.surfaceDark,
                          pressed && styles.pressedResult,
                          isDark && pressed && styles.pressedResultDark,
                        ]}
                      >
                        <View style={[styles.categoryIcon, isDark && styles.categoryIconDark]}>
                          <Text style={[styles.categoryIconText, isDark && styles.linkTextDark]}>{item.icon}</Text>
                        </View>
                        <View style={styles.categoryCopy}>
                          <Text style={[styles.categoryTitle, isDark && styles.primaryTextDark]}>{item.label}</Text>
                          <Text style={[styles.categoryDescription, isDark && styles.secondaryTextDark]}>
                            {item.description}
                          </Text>
                        </View>
                        <Text style={styles.chevron}>›</Text>
                      </Pressable>
                    )}
                  />
                )}
              </>
            ) : section === "theme" ? (
              <ThemeSettingsPanel />
            ) : section === "favorites" ? (
              <View style={styles.list}>
                <View style={[styles.preferenceRow, isDark && styles.surfaceDark]}>
                  <View style={styles.preferenceCopy}>
                    <Text style={[styles.preferenceTitle, isDark && styles.primaryTextDark]}>
                      お気に入り板をTOPにする
                    </Text>
                    <Text style={[styles.preferenceDescription, isDark && styles.secondaryTextDark]}>
                      起動時に、掲示板を横断したお気に入り板一覧を表示します
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="お気に入り板をTOPにする"
                    disabled={savingFavoriteTop}
                    onValueChange={(enabled) => void changeFavoriteBoardsAsTop(enabled)}
                    value={favoriteBoardsAsTop}
                  />
                </View>
                <Text style={[styles.sectionTitle, isDark && styles.linkTextDark]}>お気に入り板の並び順・削除</Text>
                <FlatList
                  contentContainerStyle={styles.sourceList}
                  data={favoriteBoards}
                  keyExtractor={(item) => item.url}
                  renderItem={({ item, index }) => {
                    const moving = movingFavoriteBoardUrl !== null || deletingFavoriteBoard;
                    return (
                      <View style={[styles.sourceRow, isDark && styles.surfaceDark]}>
                        <View style={styles.sourceText}>
                          <Text style={[styles.sourceName, isDark && styles.primaryTextDark]}>{item.name}</Text>
                          <Text numberOfLines={1} style={[styles.url, isDark && styles.secondaryTextDark]}>
                            {item.url}
                          </Text>
                        </View>
                        <View style={styles.sourceActions}>
                          <Pressable
                            accessibilityLabel={`${item.name}を上へ移動`}
                            accessibilityRole="button"
                            disabled={index === 0 || moving}
                            onPress={() => void moveFavoriteBoard(item.url, -1)}
                            style={[styles.orderButton, (index === 0 || moving) && styles.disabledButton]}
                          >
                            <Text style={[styles.orderButtonText, isDark && styles.linkTextDark]}>↑</Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel={`${item.name}を下へ移動`}
                            accessibilityRole="button"
                            disabled={index === favoriteBoards.length - 1 || moving}
                            onPress={() => void moveFavoriteBoard(item.url, 1)}
                            style={[
                              styles.orderButton,
                              (index === favoriteBoards.length - 1 || moving) && styles.disabledButton,
                            ]}
                          >
                            <Text style={[styles.orderButtonText, isDark && styles.linkTextDark]}>↓</Text>
                          </Pressable>
                          <Pressable
                            accessibilityLabel={`${item.name}をお気に入りから削除`}
                            accessibilityRole="button"
                            disabled={moving}
                            onPress={() => setPendingFavoriteDelete(item)}
                            style={[styles.deleteButtonInline, moving && styles.disabledButton]}
                          >
                            <Text style={[styles.delete, isDark && styles.dangerTextDark]}>削除</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  }}
                  ListEmptyComponent={
                    <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>
                      お気に入り板がありません。板一覧の☆から登録できます。
                    </Text>
                  }
                />
              </View>
            ) : section === "sources" ? (
              <View style={styles.list}>
                <Text style={[styles.sectionTitle, isDark && styles.linkTextDark]}>板の管理（↑↓で並べ替え）</Text>
                <FlatList
                  contentContainerStyle={styles.sourceList}
                  data={sources}
                  keyExtractor={(item) => item.id}
                  renderItem={({ item, index }) => (
                    <View style={[styles.sourceRow, isDark && styles.surfaceDark]}>
                      <Pressable style={styles.sourceText} onPress={() => beginEdit(item)}>
                        <Text style={[styles.sourceName, isDark && styles.primaryTextDark]}>{item.name}</Text>
                        <Text numberOfLines={1} style={[styles.url, isDark && styles.secondaryTextDark]}>
                          {item.menuUrl}
                        </Text>
                      </Pressable>
                      <View style={styles.sourceActions}>
                        <Pressable
                          accessibilityLabel={`${item.name}を上へ移動`}
                          accessibilityRole="button"
                          disabled={index === 0 || movingSourceId !== null}
                          onPress={() => void moveSource(index, -1)}
                          style={[
                            styles.orderButton,
                            (index === 0 || movingSourceId !== null) && styles.disabledButton,
                          ]}
                        >
                          <Text style={[styles.orderButtonText, isDark && styles.linkTextDark]}>↑</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel={`${item.name}を下へ移動`}
                          accessibilityRole="button"
                          disabled={index === sources.length - 1 || movingSourceId !== null}
                          onPress={() => void moveSource(index, 1)}
                          style={[
                            styles.orderButton,
                            (index === sources.length - 1 || movingSourceId !== null) && styles.disabledButton,
                          ]}
                        >
                          <Text style={[styles.orderButtonText, isDark && styles.linkTextDark]}>↓</Text>
                        </Pressable>
                        <Pressable
                          accessibilityLabel={`${item.name}を削除`}
                          accessibilityRole="button"
                          onPress={() => setPendingDelete(item)}
                          style={styles.deleteButtonInline}
                        >
                          <Text style={[styles.delete, isDark && styles.dangerTextDark]}>削除</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                  ListEmptyComponent={
                    <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>
                      掲示板がありません。「追加」から登録できます。
                    </Text>
                  }
                />
              </View>
            ) : section === "identities" ? (
              <PostIdentityManager
                boards={boards}
                favoriteBoards={favoriteBoards}
                initialBoardUrl={initialBoardUrl}
                visible={visible}
              />
            ) : section === "wordMarkers" ? (
              <WordMarkerSettingsPanel
                boards={boards}
                initialBoardUrl={initialBoardUrl}
                settings={wordMarkerSettings}
                onSave={onSaveWordMarkerSettings}
              />
            ) : section === "autoFetchNotification" ? (
              <BackgroundDatSettingsPanel
                boards={boards}
                favoriteBoards={favoriteBoards}
                visible={visible}
                onSettingsChange={onBackgroundDatSettingsChange}
              />
            ) : section === "donguri" ? (
              <DonguriSettingsPanel />
            ) : section === "media" ? (
              <MediaSettingsPanel settings={mediaSettings} onSave={onSaveMediaSettings} />
            ) : section === "responseDisplay" ? (
              <ResponseDisplaySettingsPanel settings={interactionSettings} onSave={onSaveInteractionSettings} />
            ) : section === "interaction" ? (
              <InteractionSettingsPanel settings={interactionSettings} onSave={onSaveInteractionSettings} />
            ) : section === "footer" ? (
              <FooterSettingsPanel settings={interactionSettings} onSave={onSaveInteractionSettings} />
            ) : section === "gestureFlick" ? (
              <GestureFlickSettingsPanel settings={interactionSettings} onSave={onSaveInteractionSettings} />
            ) : section === "developer" ? (
              <DeveloperSettingsPanel
                settings={interactionSettings}
                onSave={onSaveInteractionSettings}
                responseLayoutTestOptions={responseLayoutTestOptions}
                onOpenResponseLayoutTest={onOpenResponseLayoutTest}
              />
            ) : section === "kakikomi" ? (
              <KakikomiLogPanel />
            ) : section === "backup" ? (
              <SettingsBackupPanel
                visible={visible}
                favoriteBoards={favoriteBoards}
                favoriteBoardsAsTop={favoriteBoardsAsTop}
                mediaSettings={mediaSettings}
                interactionSettings={interactionSettings}
                uploadSettings={uploadSettings}
                ngRules={ngRules}
                threadSortMode={threadSortMode}
                onImport={onImportSettingsBackup}
              />
            ) : (
              <UploadSettingsPanel settings={uploadSettings} onSave={onSaveUploadSettings} />
            )}
          </View>
        )}
        {pendingDelete && (
          <View style={[styles.editor, isDark && styles.surfaceDark]}>
            <Text style={[styles.editorTitle, isDark && styles.primaryTextDark]}>
              「{pendingDelete.name}」を削除しますか？
            </Text>
            <Text style={[styles.url, isDark && styles.secondaryTextDark]}>
              登録情報のみ削除します。掲示板上のデータは削除されません。
            </Text>
            <View style={styles.actions}>
              <Pressable
                onPress={() => setPendingDelete(null)}
                style={[styles.secondaryButton, isDark && styles.secondaryButtonDark]}
              >
                <Text style={[styles.secondaryButtonText, isDark && styles.primaryTextDark]}>キャンセル</Text>
              </Pressable>
              <Pressable onPress={remove} style={styles.deleteButton}>
                <Text style={styles.primaryText}>削除</Text>
              </Pressable>
            </View>
          </View>
        )}
        {pendingFavoriteDelete && (
          <View style={[styles.editor, isDark && styles.surfaceDark]}>
            <Text style={[styles.editorTitle, isDark && styles.primaryTextDark]}>
              「{pendingFavoriteDelete.name}」をお気に入りから削除しますか？
            </Text>
            <Text style={[styles.url, isDark && styles.secondaryTextDark]}>
              お気に入り登録のみ削除します。板や閲覧データは削除されません。
            </Text>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                disabled={deletingFavoriteBoard}
                onPress={() => setPendingFavoriteDelete(null)}
                style={[
                  styles.secondaryButton,
                  isDark && styles.secondaryButtonDark,
                  deletingFavoriteBoard && styles.disabledButton,
                ]}
              >
                <Text style={[styles.secondaryButtonText, isDark && styles.primaryTextDark]}>キャンセル</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={deletingFavoriteBoard}
                onPress={() => void deleteFavoriteBoard()}
                style={[styles.deleteButton, deletingFavoriteBoard && styles.disabledButton]}
              >
                <Text style={styles.primaryText}>{deletingFavoriteBoard ? "削除中…" : "削除"}</Text>
              </Pressable>
            </View>
          </View>
        )}
        {error ? (
          <TransientErrorBadge message={errorSummary ?? "処理を完了できませんでした"} onDismiss={dismissError} />
        ) : null}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}
