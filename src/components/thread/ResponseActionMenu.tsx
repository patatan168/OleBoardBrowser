/** レス長押しからフリック操作と詳細メニューを提供する。 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AccessibilityState,
  BackHandler,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import type { ResponseCopyTarget } from "@/functions/thread/formatResponseForClipboard";
import type {
  ResponseActionFlickAction,
  ResponseActionFlickDirection,
  ResponseActionFlickGesture,
  ResponseActionFlickMapping,
} from "@/functions/thread/responseActionFlick";
import { threadActionMenuStyles } from "./threadActionMenuStyles";

const PALETTE_DIRECTIONS: { direction: ResponseActionFlickDirection; label: string; arrow: string }[] = [
  { direction: "up", label: "上", arrow: "↑" },
  { direction: "left", label: "左", arrow: "←" },
  { direction: "right", label: "右", arrow: "→" },
  { direction: "down", label: "下", arrow: "↓" },
];
const FLOATING_PALETTE_WIDTH = 292;
const FLOATING_PALETTE_HEIGHT = 224;

/** 現在のレス状態を反映した短いパレット表示名を返す。 */
function getPaletteActionLabel(action: ResponseActionFlickAction, asciiArtEnabled: boolean, ownPostMarked: boolean) {
  switch (action) {
    case "asciiArt":
      return `AA ${asciiArtEnabled ? "OFF" : "ON"}`;
    case "ng":
      return "NG";
    case "reply":
      return "返信";
    case "ownPost":
      return ownPostMarked ? "自分レス解除" : "自分レス";
    case "copy":
      return "コピー";
    case "alias":
      return "名前付け";
    case "more":
      return "その他";
  }
}

type ResponseActionRowProps = {
  isDark: boolean;
  title: string;
  description: string;
  accessibilityLabel?: string;
  accessibilityState?: AccessibilityState;
  onPress: () => void;
};

/** コピーとその他の操作で、押下・無効・チェック状態を同じ行レイアウトで表示する。 */
function ResponseActionRow({
  isDark,
  title,
  description,
  accessibilityLabel,
  accessibilityState,
  onPress,
}: ResponseActionRowProps) {
  const disabled = accessibilityState?.disabled;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        isDark && threadActionMenuStyles.borderDark,
        disabled && styles.actionDisabled,
        pressed && styles.actionPressed,
        isDark && pressed && threadActionMenuStyles.actionPressedDark,
      ]}
    >
      <Text style={[styles.actionTitle, isDark && styles.actionTitleDark, disabled && styles.textDisabled]}>
        {title}
      </Text>
      <Text style={[styles.actionDescription, isDark && threadActionMenuStyles.secondaryTextDark]}>{description}</Text>
    </Pressable>
  );
}

type Props = {
  responseNumber: number | null;
  asciiArtEnabled: boolean;
  ownPostMarked: boolean;
  id: string;
  secondaryId: string;
  wacchoi: string;
  wacchoiEnabled: boolean;
  selectableText: string;
  bodyIdentityCount: number;
  aliasAvailable: boolean;
  flickMapping: ResponseActionFlickMapping;
  flickGesture: ResponseActionFlickGesture | null;
  inlineFlickHudEnabled?: boolean;
  embedded?: boolean;
  replyEnabled?: boolean;
  /** 練習では返信だけを許可し、保存や外部操作を防ぐ。 */
  practiceMode?: boolean;
  memoEnabled?: boolean;
  onReply: () => void;
  onCopy: (target: ResponseCopyTarget) => void;
  onSaveMemo: () => void;
  onToggleOwnPost: () => void;
  onAddNgRule: () => void;
  onImportBodyIdentities: () => void;
  onOpenAliasSettings: () => void;
  onToggleAsciiArt: () => void;
  onFlickGestureHandled: () => void;
  onClose: () => void;
};

/** 長押ししたレスに対する返信、コピー、自分レス指定、AA表示切替を端末共通の操作メニューで提供する。 */
export function ResponseActionMenu({
  responseNumber,
  asciiArtEnabled,
  ownPostMarked,
  id,
  secondaryId,
  wacchoi,
  wacchoiEnabled,
  selectableText,
  bodyIdentityCount,
  aliasAvailable,
  flickMapping,
  flickGesture,
  inlineFlickHudEnabled = true,
  embedded = false,
  replyEnabled = true,
  practiceMode = false,
  memoEnabled = true,
  onReply,
  onCopy,
  onSaveMemo,
  onToggleOwnPost,
  onAddNgRule,
  onImportBodyIdentities,
  onOpenAliasSettings,
  onToggleAsciiArt,
  onFlickGestureHandled,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const [view, setView] = useState<"palette" | "more" | "copy" | "selection">("palette");
  const [subviewReturn, setSubviewReturn] = useState<"palette" | "more">("palette");
  const handledCommitIdRef = useRef(0);

  useEffect(() => {
    if (responseNumber !== null) return;
    setView("palette");
    setSubviewReturn("palette");
  }, [responseNumber]);

  /** コピー項目を表示し、戻る操作で指定された起点へ復帰する。 */
  const openCopyMenu = useCallback((returnView: "palette" | "more") => {
    setSubviewReturn(returnView);
    setView("copy");
  }, []);

  /** コピー画面を初期化してから、選択した項目を親画面へ渡す。 */
  const copyAndClose = (target: ResponseCopyTarget) => {
    setView("palette");
    onCopy(target);
  };

  /** 内部のコピー画面も初期化してレス操作メニューを閉じる。 */
  const closeMenu = useCallback(() => {
    setView("palette");
    onFlickGestureHandled();
    onClose();
  }, [onClose, onFlickGestureHandled]);

  /** フリックまたは方向ボタンに割り当てられたレス操作を実行する。 */
  const runPaletteAction = useCallback(
    (action: ResponseActionFlickAction) => {
      if (practiceMode && action !== "reply") return;
      switch (action) {
        case "asciiArt":
          onToggleAsciiArt();
          return;
        case "ng":
          onAddNgRule();
          return;
        case "reply":
          if (replyEnabled) onReply();
          return;
        case "ownPost":
          onToggleOwnPost();
          return;
        case "copy":
          openCopyMenu("palette");
          return;
        case "alias":
          if (aliasAvailable) onOpenAliasSettings();
          return;
        case "more":
          setView("more");
      }
    },
    [
      aliasAvailable,
      onAddNgRule,
      onOpenAliasSettings,
      onReply,
      onToggleAsciiArt,
      onToggleOwnPost,
      openCopyMenu,
      replyEnabled,
      practiceMode,
    ],
  );

  useEffect(() => {
    if (
      flickGesture?.phase !== "committed" ||
      flickGesture.direction === null ||
      handledCommitIdRef.current === flickGesture.commitId
    ) {
      return;
    }
    handledCommitIdRef.current = flickGesture.commitId;
    const action = flickMapping[flickGesture.direction];
    onFlickGestureHandled();
    runPaletteAction(action);
  }, [flickGesture, flickMapping, onFlickGestureHandled, runPaletteAction]);

  const palettePosition = useMemo(() => {
    const horizontalInset = embedded ? 0 : safeAreaInsets.left;
    const verticalInset = embedded ? 0 : safeAreaInsets.top;
    const availableWidth = windowWidth - horizontalInset - (embedded ? 0 : safeAreaInsets.right);
    const availableHeight = windowHeight - verticalInset - (embedded ? 0 : safeAreaInsets.bottom);
    if (flickGesture) {
      return {
        left: flickGesture.paletteLeft - horizontalInset,
        top: flickGesture.paletteTop - verticalInset,
      };
    }
    const originX = windowWidth / 2 - horizontalInset;
    const originY = windowHeight / 2 - verticalInset;
    return {
      left: Math.max(8, Math.min(availableWidth - FLOATING_PALETTE_WIDTH - 8, originX - FLOATING_PALETTE_WIDTH / 2)),
      top: Math.max(8, Math.min(availableHeight - FLOATING_PALETTE_HEIGHT - 8, originY - FLOATING_PALETTE_HEIGHT / 2)),
    };
  }, [
    embedded,
    flickGesture,
    safeAreaInsets.bottom,
    safeAreaInsets.left,
    safeAreaInsets.right,
    safeAreaInsets.top,
    windowHeight,
    windowWidth,
  ]);

  /** パレットより内側では一段戻り、最初の画面だけモーダルを閉じる。 */
  const goBack = useCallback(() => {
    if (view === "palette") closeMenu();
    else if (view === "selection") setView("copy");
    else if (view === "more") closeMenu();
    else setView(subviewReturn);
  }, [closeMenu, subviewReturn, view]);

  const paletteButton = (direction: ResponseActionFlickDirection) => {
    const action = flickMapping[direction];
    const option = PALETTE_DIRECTIONS.find((candidate) => candidate.direction === direction);
    const disabled =
      (practiceMode && action !== "reply") ||
      (action === "reply" && !replyEnabled) ||
      (action === "alias" && !aliasAvailable);
    const active = flickGesture?.phase === "active" && flickGesture.direction === direction;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${option?.label ?? ""}方向、${getPaletteActionLabel(action, asciiArtEnabled, ownPostMarked)}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => runPaletteAction(action)}
        style={({ pressed }) => [
          styles.paletteAction,
          practiceMode &&
            action === "reply" && { borderWidth: 2, borderColor: isDark ? LINK_COLORS.dark : LINK_COLORS.light },
          isDark && styles.paletteActionDark,
          active && styles.paletteActionActive,
          isDark && active && styles.paletteActionActiveDark,
          pressed && styles.actionPressed,
          isDark && pressed && threadActionMenuStyles.actionPressedDark,
          disabled && styles.actionDisabled,
        ]}
      >
        <Text style={[styles.paletteArrow, isDark && threadActionMenuStyles.textDark]}>{option?.arrow}</Text>
        <Text numberOfLines={1} style={[styles.paletteLabel, isDark && threadActionMenuStyles.textDark]}>
          {getPaletteActionLabel(action, asciiArtEnabled, ownPostMarked)}
        </Text>
      </Pressable>
    );
  };

  const flickPalette = (interactive: boolean) => (
    <View pointerEvents={interactive ? "auto" : "none"} style={styles.palette}>
      {paletteButton("up")}
      <View style={styles.paletteMiddleRow}>
        {paletteButton("left")}
        <View pointerEvents="none" style={[styles.paletteCenter, isDark && styles.paletteCenterDark]}>
          <Text
            numberOfLines={1}
            style={[styles.paletteCenterText, isDark && threadActionMenuStyles.secondaryTextDark]}
          >
            {responseNumber ?? ""}
          </Text>
        </View>
        {paletteButton("right")}
      </View>
      {paletteButton("down")}
    </View>
  );
  const inlinePaletteVisible = inlineFlickHudEnabled && responseNumber !== null && flickGesture?.phase === "active";
  const menuVisible = responseNumber !== null && flickGesture?.phase !== "committed";
  const embeddedGestureActive = embedded && flickGesture?.phase === "active";
  const MenuRoot = embedded ? View : SafeAreaView;

  useEffect(() => {
    if (!embedded || !menuVisible || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [embedded, goBack, menuVisible]);

  const menuContent = (
    <MenuRoot
      accessibilityElementsHidden={embeddedGestureActive}
      importantForAccessibility={embeddedGestureActive ? "no-hide-descendants" : "auto"}
      pointerEvents={embeddedGestureActive ? "none" : "auto"}
      style={[
        styles.safeArea,
        embedded && [
          styles.embeddedSafeArea,
          {
            top: -safeAreaInsets.top,
            right: -safeAreaInsets.right,
            bottom: -safeAreaInsets.bottom,
            left: -safeAreaInsets.left,
          },
        ],
        embedded && !embeddedGestureActive && styles.interactiveEmbeddedSafeArea,
        embeddedGestureActive && styles.activeGestureSafeArea,
      ]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={[
          styles.overlay,
          view !== "palette" && popupLayout.overlayStyle,
          view === "palette" && styles.paletteOverlay,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="レス操作メニューを閉じる"
          onPress={closeMenu}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[
            view === "palette" ? styles.floatingMenu : styles.menu,
            view !== "palette" && popupLayout.panelStyle,
            isDark && view !== "palette" && styles.menuDark,
            view === "palette" && palettePosition,
          ]}
        >
          {view !== "palette" ? (
            <View style={[threadActionMenuStyles.heading, isDark && threadActionMenuStyles.headingDark]}>
              <Text style={[threadActionMenuStyles.title, isDark && threadActionMenuStyles.textDark]}>
                レス {responseNumber}
                {view === "copy"
                  ? " をコピー"
                  : view === "selection"
                    ? " を範囲選択"
                    : view === "more"
                      ? " のその他の操作"
                      : ""}
              </Text>
              <Text style={[styles.status, isDark && threadActionMenuStyles.secondaryTextDark]}>
                {view === "selection"
                  ? "ヘッダーまたは本文を長押しして、コピーする範囲を選択してください"
                  : view === "copy"
                    ? "コピーする項目を選択してください"
                    : `現在は${asciiArtEnabled ? "AA表示" : "通常表示"}`}
              </Text>
            </View>
          ) : null}
          <ScrollView
            bounces={false}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            scrollEnabled={view !== "palette"}
          >
            {view === "palette" ? (
              flickPalette(true)
            ) : view === "selection" ? (
              <>
                <View style={[styles.bodySelection, isDark && styles.bodySelectionDark]}>
                  <Text selectable style={[styles.bodySelectionText, isDark && threadActionMenuStyles.textDark]}>
                    {selectableText}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setView("copy")}
                  style={({ pressed }) => [
                    styles.cancel,
                    isDark && threadActionMenuStyles.borderDark,
                    pressed && styles.cancelPressed,
                    isDark && pressed && threadActionMenuStyles.actionPressedDark,
                  ]}
                >
                  <Text style={[styles.cancelText, isDark && threadActionMenuStyles.textDark]}>コピー項目へ戻る</Text>
                </Pressable>
              </>
            ) : view === "copy" ? (
              <>
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} のすべてをコピー`}
                  onPress={() => copyAndClose("all")}
                  title="すべてコピー"
                  description="レス番号・名前・識別子・日時・本文をコピーします"
                />
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} のIDをコピー`}
                  accessibilityState={{ disabled: !id }}
                  onPress={() => copyAndClose("id")}
                  title="IDをコピー"
                  description={id ? "IDの値だけをコピーします" : "このレスにはIDがありません"}
                />
                {secondaryId ? (
                  <ResponseActionRow
                    isDark={isDark}
                    accessibilityLabel={`レス ${responseNumber ?? ""} の第2IDをコピー`}
                    onPress={() => copyAndClose("secondaryId")}
                    title="第2IDをコピー"
                    description="第2IDの値だけをコピーします"
                  />
                ) : null}
                {wacchoiEnabled ? (
                  <ResponseActionRow
                    isDark={isDark}
                    accessibilityLabel={`レス ${responseNumber ?? ""} のワッチョイをコピー`}
                    accessibilityState={{ disabled: !wacchoi }}
                    onPress={() => copyAndClose("wacchoi")}
                    title="ワッチョイをコピー"
                    description={wacchoi ? "ワッチョイの値だけをコピーします" : "このレスにはワッチョイがありません"}
                  />
                ) : null}
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} のURLをコピー`}
                  onPress={() => copyAndClose("url")}
                  title="レスのURLをコピー"
                  description="このレスを直接開くURLをコピーします"
                />
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} の範囲を選択してコピー`}
                  onPress={() => setView("selection")}
                  title="範囲を選択してコピー"
                  description="ヘッダーと本文から必要な範囲だけを選択します"
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setView(subviewReturn)}
                  style={({ pressed }) => [
                    styles.cancel,
                    isDark && threadActionMenuStyles.borderDark,
                    pressed && styles.cancelPressed,
                    isDark && pressed && threadActionMenuStyles.actionPressedDark,
                  ]}
                >
                  <Text style={[styles.cancelText, isDark && threadActionMenuStyles.textDark]}>レス操作へ戻る</Text>
                </Pressable>
              </>
            ) : view === "more" ? (
              <>
                {replyEnabled ? (
                  <ResponseActionRow
                    isDark={isDark}
                    onPress={() => {
                      setView("palette");
                      onReply();
                    }}
                    title="安価で返信"
                    description={`>>${responseNumber ?? ""} を本文へ追加します`}
                  />
                ) : null}
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} のコピー項目を表示`}
                  onPress={() => openCopyMenu("more")}
                  title="コピー"
                  description="すべて・各識別子・レスのURL・範囲選択から選びます"
                />
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} を自分のレス${ownPostMarked ? "から解除" : "としてマーク"}`}
                  accessibilityState={{ checked: ownPostMarked }}
                  onPress={() => {
                    setView("palette");
                    onToggleOwnPost();
                  }}
                  title={ownPostMarked ? "自分のレスから解除" : "自分のレスとしてマーク"}
                  description={
                    ownPostMarked
                      ? "自分のレス表示と自分宛て返信の強調から外します"
                      : "自分のレス表示と自分宛て返信の強調に使います"
                  }
                />
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} をメモ帳に保存`}
                  accessibilityState={{ disabled: !memoEnabled }}
                  onPress={() => {
                    setView("palette");
                    onSaveMemo();
                  }}
                  title="メモ帳に保存"
                  description={
                    memoEnabled
                      ? "本文、ヘッダー、レスURLを端末内へ保存します"
                      : "DATアーカイブのレスは保存元URLを取得できません"
                  }
                />
                {aliasAvailable ? (
                  <ResponseActionRow
                    isDark={isDark}
                    accessibilityLabel={`レス ${responseNumber ?? ""} の識別子に名前を付ける`}
                    onPress={() => {
                      setView("palette");
                      setSubviewReturn("palette");
                      onOpenAliasSettings();
                    }}
                    title="名前を付ける"
                    description="完全一致・部分一致・正規表現で名前付け設定を開きます"
                  />
                ) : null}
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityLabel={`レス ${responseNumber ?? ""} をNGに設定`}
                  onPress={() => {
                    setView("palette");
                    onAddNgRule();
                  }}
                  title="NGに設定"
                  description="名前・ワッチョイ・ID・本文から条件を作成します"
                />
                {bodyIdentityCount > 0 ? (
                  <ResponseActionRow
                    isDark={isDark}
                    accessibilityLabel={`レス ${responseNumber ?? ""} の本文から識別子を一括NGに設定`}
                    onPress={() => {
                      setView("palette");
                      onImportBodyIdentities();
                    }}
                    title="本文の識別子を一括NG"
                    description={`ワッチョイとIDを${bodyIdentityCount}件抽出して確認します`}
                  />
                ) : null}
                <ResponseActionRow
                  isDark={isDark}
                  accessibilityState={{ checked: asciiArtEnabled }}
                  onPress={() => {
                    setView("palette");
                    onToggleAsciiArt();
                  }}
                  title={`AAモードを${asciiArtEnabled ? "OFF" : "ON"}`}
                  description="このレスだけ表示方法を切り替えます"
                />
                <Pressable
                  accessibilityLabel="レス操作メニューを閉じる"
                  accessibilityRole="button"
                  onPress={closeMenu}
                  style={({ pressed }) => [
                    styles.cancel,
                    isDark && threadActionMenuStyles.borderDark,
                    pressed && styles.cancelPressed,
                    isDark && pressed && threadActionMenuStyles.actionPressedDark,
                  ]}
                >
                  <Text style={[styles.menuCloseText, isDark && styles.actionTitleDark]}>閉じる</Text>
                </Pressable>
              </>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </MenuRoot>
  );

  if (embedded) return menuVisible ? menuContent : null;

  return (
    <>
      {inlinePaletteVisible ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={styles.flickHudLayer}
        >
          <View style={[styles.floatingMenu, palettePosition]}>{flickPalette(false)}</View>
        </View>
      ) : null}
      <Modal
        visible={menuVisible && flickGesture?.phase !== "active"}
        transparent
        animationType="fade"
        onRequestClose={goBack}
      >
        {menuContent}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  embeddedSafeArea: {
    position: "absolute",
    zIndex: 100,
  },
  activeGestureSafeArea: { backgroundColor: "transparent" },
  // ネイティブ文字選択も背後のダイアログ（elevation: 12）より前でタッチを受ける。
  // フリック中は元のレスへタッチを渡すため、この持ち上げを適用しない。
  interactiveEmbeddedSafeArea: { elevation: 24 },
  overlay: { flex: 1, justifyContent: "flex-end", padding: 12 },
  paletteOverlay: { justifyContent: "flex-start", padding: 0 },
  flickHudLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    elevation: 100,
  },
  floatingMenu: {
    position: "absolute",
    width: FLOATING_PALETTE_WIDTH,
    height: FLOATING_PALETTE_HEIGHT,
    overflow: "visible",
  },
  menu: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "92%",
    alignSelf: "center",
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: "#fff",
    elevation: 12,
  },
  menuDark: { backgroundColor: "#171c26" },
  status: { marginTop: 3, color: "#64748b", fontSize: 12 },
  palette: { alignItems: "center", gap: 6, padding: 4 },
  paletteMiddleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  paletteAction: {
    width: 103,
    minHeight: 68,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 7,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 34,
    backgroundColor: "#f8fafc",
    elevation: 10,
  },
  paletteActionDark: { borderColor: "#475569", backgroundColor: "#202631" },
  paletteActionActive: { borderColor: "#2563eb", borderWidth: 3, backgroundColor: "#dbeafe" },
  paletteActionActiveDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  paletteArrow: { color: "#334155", fontSize: 22, fontWeight: "800" },
  paletteLabel: { marginTop: 2, color: "#0f172a", fontSize: 14, fontWeight: "800" },
  paletteCenter: {
    width: 66,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 34,
    backgroundColor: "#e2e8f0",
  },
  paletteCenterDark: { backgroundColor: "#303846" },
  paletteCenterText: { color: "#64748b", fontSize: 13, fontWeight: "700" },
  action: {
    minHeight: 68,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  actionPressed: { backgroundColor: "#eff6ff" },
  actionDisabled: { opacity: 0.5 },
  actionTitle: { color: "#1d4ed8", fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  textDisabled: { color: "#64748b" },
  actionDescription: { marginTop: 3, color: "#64748b", fontSize: 12 },
  bodySelection: { padding: 18, backgroundColor: "#fff" },
  bodySelectionDark: { backgroundColor: "#171c26" },
  bodySelectionText: { color: "#0f172a", fontSize: 15, lineHeight: 24 },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
  },
  cancelPressed: { backgroundColor: "#f1f5f9" },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
  menuCloseText: { color: "#2563eb", fontSize: 14, fontWeight: "700" },
});
