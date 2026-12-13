/** 投稿下書き、添付、投稿先の確認と送信結果を管理する投稿フォーム。 */
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BoardEncodingPicker } from "@/components/common/BoardEncodingPicker";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { ResponseMemoModal } from "@/components/memo/ResponseMemoModal";
import { createFooterActions } from "@/components/navigation/createFooterActions";
import { FooterMenu } from "@/components/navigation/FooterMenu";
import { UserPolicyConsent } from "@/components/policy/UserPolicyConsent";
import {
  BrowserPostFrame,
  ExternalBrowserPostPanel,
  openExternalBrowserPost,
} from "@/components/post/BrowserPostPanels";
import { EditableSelectInput } from "@/components/post/EditableSelectInput";
import { HaruhiAuthPanel } from "@/components/post/HaruhiAuthPanel";
import { ImageUploadPanel, type ImageUploadPanelHandle } from "@/components/post/ImageUploadPanel";
import { PostMessageText } from "@/components/post/PostMessageText";
import { PostRetryDialog } from "@/components/post/PostRetryDialog";
import { UploadSettingsPanel } from "@/components/settings/UploadSettingsPanel";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { getHaruhiOfficialPostUrl } from "@/functions/board/haruhi";
import { getShitarabaBoardLocation } from "@/functions/board/shitaraba";
import type { EncodingHint } from "@/functions/common/boardEncoding";
import { preloadSensitiveValue } from "@/functions/common/sensitiveStorage";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { acceptUserPolicy, hasAcceptedUserPolicy } from "@/functions/policy/userPolicy";
import { getBbsCookieStorageKey } from "@/functions/post/bbsCookie";
import { loadBoardPostEncoding, saveBoardPostEncoding } from "@/functions/post/boardPostEncodingPreference";
import { fetchSnsForPaste } from "@/functions/post/fetchSnsPaste";
import {
  type HaruhiAuthSession,
  preloadHaruhiAuthSession,
  saveHaruhiAuthSession,
} from "@/functions/post/haruhiAuthStorage";
import { recordKakikomiEntry } from "@/functions/post/kakikomiLog";
import { recordOwnPostCandidate } from "@/functions/post/ownPostStorage";
import { type PostResult, postBbs } from "@/functions/post/postBbs";
import { loadBoardPostIdentity, recordPostIdentity } from "@/functions/post/postIdentityStorage";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { UploadMediaKind, UploadSettings } from "@/functions/upload/uploadSettings";
import { type PostMessageInsertion, type PostThreadDraft, usePostComposerDraft } from "./usePostComposerDraft";
import { usePostRichContentPaste } from "./usePostRichContentPaste";

type Props = {
  /** 開発者検証だけ、実送信と履歴保存をせず入力を一時DATへ渡す。 */
  simulatePost?: (input: { name: string; mail: string; message: string }) => void;
  /** 通信しない操作練習で、入力欄の直前に表示する案内。 */
  practiceHint?: string;
  visible: boolean;
  boardUrl: string;
  boardName: string;
  threadUrl?: string;
  threadTitle?: string;
  baselineResponseCount?: number;
  messageInsertion?: PostMessageInsertion | null;
  initialThreadDraft?: PostThreadDraft | null;
  uploadSettings: UploadSettings;
  mediaSettings: MediaDisplaySettings;
  interactionSettings: InteractionSettings;
  onSaveUploadSettings: (settings: UploadSettings) => Promise<void>;
  onClose: () => void;
  onPosted: (persistence: Promise<void>) => void;
};

type PostComposerSession = {
  target: object;
  controller: AbortController;
  startedAt?: number;
  completed?: boolean;
  pasting?: boolean;
  auth?: { request: NonNullable<PostResult["haruhiAuth"]>; saving: boolean };
};

/**
 * レス投稿または新規スレッド作成フォームを表示する。
 * @param props 表示状態、投稿先、本文への追加文字、スレッド下書き、画像・操作設定、終了処理、投稿成功時処理。
 * @returns 投稿フォームのモーダル。
 */
export function PostComposer({
  simulatePost,
  practiceHint,
  visible,
  boardUrl,
  boardName,
  threadUrl,
  threadTitle,
  baselineResponseCount = 0,
  messageInsertion,
  initialThreadDraft,
  uploadSettings,
  mediaSettings,
  interactionSettings,
  onSaveUploadSettings,
  onClose,
  onPosted,
}: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const { width } = useWindowDimensions();
  const isWide = width >= 600;
  const [encodingChoice, setEncodingChoice] = useState<{ boardUrl: string; value: EncodingHint } | null>(null);
  const encoding = encodingChoice?.boardUrl === boardUrl ? encodingChoice.value : "auto";
  const encodingRead = useRef<Promise<EncodingHint> | null>(null);
  const manualEncodingAvailable =
    !simulatePost &&
    !!boardUrl &&
    !getShitarabaBoardLocation(boardUrl) &&
    !getHaruhiOfficialPostUrl(boardUrl, threadUrl) &&
    !/^https?:\/\/[^/]*\.jpnkn\.com(?::\d+)?(?:\/|$)/i.test(boardUrl);
  const [name, setName] = useState("");
  const [mail, setMail] = useState("");
  const [savedNames, setSavedNames] = useState<string[]>([]);
  const [savedMails, setSavedMails] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMediaKind, setUploadingMediaKind] = useState<UploadMediaKind | null>(null);
  const [pastingSns, setPastingSns] = useState(false);
  const [uploadSettingsVisible, setUploadSettingsVisible] = useState(false);
  const [memoPadVisible, setMemoPadVisible] = useState(false);
  const [result, setResult] = useState<PostResult | null>(null);
  const [policyAccepted, setPolicyAccepted] = useState<boolean | null>(null);
  const [acceptingPolicy, setAcceptingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const imageUploadRef = useRef<ImageUploadPanelHandle>(null);
  const messageInputRef = useRef<TextInput>(null);
  const submittingRef = useRef(false);
  const draftId = initialThreadDraft?.id;
  const target = useMemo(
    () => ({ visible, boardUrl, threadUrl, draftId, simulatePost }),
    [visible, boardUrl, threadUrl, draftId, simulatePost],
  );
  const sessionRef = useRef<PostComposerSession | null>(null);
  const uploadingMedia = uploadingMediaKind !== null;

  useEffect(() => {
    if (!visible) setUploadSettingsVisible(false);
  }, [visible]);

  useLayoutEffect(() => {
    const session = target.visible ? { target, controller: new AbortController() } : null;
    sessionRef.current = session;
    setPastingSns(false);
    setUploadingMediaKind(null);
    setMemoPadVisible(false);
    setResult(null);
    return () => {
      sessionRef.current = null;
      session?.controller.abort();
    };
  }, [target]);

  /** 表示中の投稿先から発行された操作にだけ、現在のセッションを返す。 */
  const getSession = () => {
    const session = sessionRef.current;
    return session?.target === target ? session : null;
  };

  useEffect(() => {
    if (!visible) return;
    if (simulatePost) {
      setPolicyAccepted(true);
      return;
    }
    let active = true;
    setPolicyAccepted(null);
    setPolicyError(null);
    hasAcceptedUserPolicy()
      .then((accepted) => {
        if (active) setPolicyAccepted(accepted);
      })
      .catch(() => {
        if (!active) return;
        setPolicyAccepted(false);
        setPolicyError("同意状態を読み込めませんでした。もう一度お試しください。");
      });
    return () => {
      active = false;
    };
  }, [visible, simulatePost]);

  const attachMessageInputRichContentPaste = usePostRichContentPaste({
    enabled: visible && policyAccepted === true,
    disabled: Boolean(simulatePost),
    messageInputRef,
    imageUploadRef,
  });

  useEffect(() => {
    if (Platform.OS !== "android" || !visible || simulatePost) return;
    if (getHaruhiOfficialPostUrl(boardUrl, threadUrl)) return preloadHaruhiAuthSession(boardUrl);
    return preloadSensitiveValue(getBbsCookieStorageKey(new URL(boardUrl)));
  }, [boardUrl, threadUrl, visible, simulatePost]);

  useEffect(() => {
    if (!visible || !manualEncodingAvailable) return;
    const pending = loadBoardPostEncoding(boardUrl).catch(() => "auto" as const);
    encodingRead.current = pending;
    void pending.then((value) => {
      if (encodingRead.current === pending) {
        setEncodingChoice({ boardUrl, value });
      }
    });
    return () => {
      encodingRead.current = null;
    };
  }, [visible, manualEncodingAvailable, boardUrl]);

  /** 現在の板の指定を直ちに反映し、遅い初期読み込みによる巻き戻りを防ぐ。 */
  function selectEncoding(value: EncodingHint) {
    encodingRead.current = null;
    setEncodingChoice({ boardUrl, value });
    void saveBoardPostEncoding(boardUrl, value).catch(() => {
      if (sessionRef.current?.target === target)
        setResult({ ok: false, message: "投稿文字コードを保存できませんでした", siteUrl: boardUrl });
    });
  }

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setSavedNames([]);
    setSavedMails([]);
    setName("");
    setMail("");
    if (simulatePost) return;
    loadBoardPostIdentity(boardUrl)
      .then((identity) => {
        if (!active) return;
        setSavedNames(identity.names);
        setSavedMails(identity.mails);
        setName(identity.lastName);
        setMail(identity.lastMail);
      })
      .catch(() => {
        // 保存済み情報を読めなくても、空欄から投稿できる状態を維持する。
      });
    return () => {
      active = false;
    };
  }, [boardUrl, visible, simulatePost]);

  const clearResult = useCallback(() => setResult(null), []);
  const { subject, setSubject, message, selection, setMessage, setSelection, appendText, insertTextBlocks } =
    usePostComposerDraft({ visible, messageInsertion, initialThreadDraft, onDraftModeChange: clearResult });

  /** クリップボードのSNS・動画URLを取得し、掲示板向け形式で本文末尾へ追加する。 */
  const pasteSns = async () => {
    const session = getSession();
    if (!session || session.pasting) return;
    session.pasting = true;
    setPastingSns(true);
    try {
      const value = await Clipboard.getStringAsync();
      if (getSession() !== session) return;
      const pastedText = await fetchSnsForPaste(value);
      if (getSession() !== session) return;
      appendText(pastedText);
      setResult(null);
    } catch (reason) {
      if (getSession() !== session) return;
      Alert.alert(
        "SNS・動画情報を貼り付けられません",
        reason instanceof Error ? reason.message : "SNS・動画情報を取得できませんでした",
      );
    } finally {
      if (getSession() === session) {
        session.pasting = false;
        setPastingSns(false);
      }
    }
  };

  /** 現行利用ルールへの同意を保存し、投稿・アップロード操作を解放する。 */
  const acceptCurrentUserPolicy = async () => {
    if (acceptingPolicy) return;
    setAcceptingPolicy(true);
    setPolicyError(null);
    try {
      await acceptUserPolicy();
      setPolicyAccepted(true);
    } catch {
      setPolicyError("同意状態を保存できませんでした。端末の空き容量を確認して、もう一度お試しください。");
    } finally {
      setAcceptingPolicy(false);
    }
  };

  /**
   * 投稿成功時は画面を直ちに閉じ、入力値の端末保存をバックグラウンドで続ける。
   * @param details ブラウザ経由の送信で記録した投稿前レス数と開始時刻。
   */
  const completeSuccessfulPost = (details?: { baselineResponseCount: number; startedAt: number }) => {
    const session = getSession();
    if (!session || session.completed) return;
    session.completed = true;
    const completedAt = Date.now();
    const persistence = simulatePost
      ? Promise.resolve()
      : Promise.all([
          recordPostIdentity(boardUrl, name, mail, boardName),
          recordKakikomiEntry({
            postedAt: completedAt,
            subject: threadUrl ? (threadTitle ?? "") : subject.trim(),
            url: threadUrl ?? boardUrl,
            name: name.trim(),
            mail: mail.trim(),
            body: message.trim(),
          }),
          threadUrl
            ? recordOwnPostCandidate(threadUrl, {
                name,
                mail,
                body: message,
                baselineResponseCount: details?.baselineResponseCount ?? baselineResponseCount,
                startedAt: details?.startedAt ?? session.startedAt ?? completedAt,
                completedAt,
              })
            : Promise.resolve(),
        ])
          .then(() => undefined)
          .catch(() => {
            // 投稿自体は成功しているため、端末保存の失敗で完了処理を止めない。
          });
    setMessage("");
    setSubject("");
    setResult(null);
    onPosted(persistence);
  };

  /**
   * 入力値を検証し、掲示板ごとの投稿処理へ渡す。
   * @param retry 同意確認済みの投稿を再送する処理。省略時は画面の入力値から新規送信する。
   */
  const submit = async (retry?: PostResult["retry"]) => {
    if (submittingRef.current) return;
    const session = getSession();
    if (!session || session.completed) return;
    if (!message.trim())
      return setResult({ ok: false, message: "本文を入力してください", siteUrl: threadUrl ?? boardUrl });
    if (!threadUrl && !subject.trim())
      return setResult({ ok: false, message: "スレッドタイトルを入力してください", siteUrl: boardUrl });

    Keyboard.dismiss();
    submittingRef.current = true;
    setSubmitting(true);
    session.startedAt = Date.now();
    session.auth = undefined;
    setResult(null);
    try {
      if (simulatePost) {
        simulatePost({ name, mail, message });
        completeSuccessfulPost();
        return;
      }
      const selectedEncoding =
        manualEncodingAvailable && encodingChoice?.boardUrl !== boardUrl && encodingRead.current
          ? await encodingRead.current
          : encoding;
      if (getSession() !== session) return;
      const nextResult = await (retry
        ? retry()
        : postBbs({
            ...(selectedEncoding === "auto" ? {} : { encoding: selectedEncoding }),
            boardUrl,
            threadUrl,
            subject: subject.trim(),
            name: name.trim(),
            mail: mail.trim(),
            message: message.trim(),
            signal: session.controller.signal,
          }));
      if (getSession() !== session) return;
      if (nextResult.haruhiAuth) session.auth = { request: nextResult.haruhiAuth, saving: false };
      setResult(nextResult);
      if (nextResult.externalBrowserPost) {
        await openExternalBrowserPost(nextResult.externalBrowserPost).catch(() => undefined);
      }
      if (nextResult.ok && getSession() === session) {
        completeSuccessfulPost();
      }
    } catch (reason) {
      if (getSession() !== session) return;
      setResult({
        ok: false,
        message: reason instanceof Error ? reason.message : "投稿に失敗しました",
        siteUrl: threadUrl ?? boardUrl,
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  /**
   * 初回認証で取得した同意鍵を保存し、WebViewを閉じて元の投稿を自動再送信する。
   * @param auth 認証画面から得たセッション。
   */
  const handleHaruhiAuthenticated = async (auth: HaruhiAuthSession) => {
    const session = getSession();
    const operation = session?.auth;
    if (!session || !operation || operation.request !== result?.haruhiAuth || operation.saving) return;
    operation.saving = true;
    const isCurrent = () => getSession() === session && session.auth === operation;
    try {
      await saveHaruhiAuthSession(boardUrl, auth);
      if (!isCurrent()) return;
      setResult(null);
      await submit();
    } catch (reason) {
      if (!isCurrent()) return;
      session.auth = undefined;
      setResult({
        ok: false,
        message: reason instanceof Error ? reason.message : "はるひ板の認証情報を保存できませんでした",
        siteUrl: threadUrl ?? boardUrl,
      });
    }
  };

  /** 認証パネルを閉じ、認証情報の保存待ちでも自動送信を取り消す。 */
  const cancelHaruhiAuthentication = () => {
    const session = getSession();
    if (!session?.auth || session.auth.request !== result?.haruhiAuth) return;
    session.auth = undefined;
    setResult(null);
  };

  const composerFooterActions = createFooterActions(
    interactionSettings.composerFooterActions,
    interactionSettings.composerFooterActionWeights,
    (action) => {
      switch (action) {
        case "video":
          return {
            label: "動画",
            accessibilityLabel: "動画を選ぶ（最大100MB・1件）",
            icon: "video",
            tone: "video",
            loading: uploadingMediaKind === "video",
            disabled: submitting || uploadingMedia,
            onPress: () => imageUploadRef.current?.selectAndUploadVideo(),
          };
        case "image":
          return {
            label: "画像",
            accessibilityLabel: "画像を選ぶ（最大20枚）",
            icon: "image",
            tone: "image",
            loading: uploadingMediaKind === "image",
            disabled: submitting || uploadingMedia,
            onPress: () => imageUploadRef.current?.selectAndUpload(),
          };
        case "uploadHistory":
          return {
            label: "履歴",
            accessibilityLabel: "アップロード履歴を開く",
            icon: "history",
            disabled: submitting || uploadingMedia,
            onPress: () => imageUploadRef.current?.openHistory(),
          };
        case "memo":
          if (practiceHint) return undefined;
          return {
            label: "メモ帳",
            icon: "memo",
            disabled: submitting || uploadingMedia || pastingSns,
            onPress: () => setMemoPadVisible(true),
          };
        case "submit":
          return {
            label: practiceHint ? "練習投稿" : simulatePost ? "投稿を再現" : threadUrl ? "書き込む" : "スレッドを作成",
            icon: "send",
            primary: true,
            loading: submitting,
            disabled: submitting || uploadingMedia || pastingSns,
            onPress: () => void submit(),
          };
      }
    },
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isWide ? "fade" : "slide"}
      onShow={policyAccepted === true ? attachMessageInputRichContentPaste : undefined}
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={[styles.overlay, isWide ? styles.centeredOverlay : styles.bottomOverlay, popupLayout.overlayStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="投稿画面を閉じる"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.dialog,
              isDark && styles.dialogDark,
              isWide ? styles.centeredDialog : styles.bottomSheet,
              policyAccepted !== true && styles.policyDialog,
              popupLayout.panelStyle,
            ]}
          >
            {!isWide && <View style={styles.handle} />}
            {policyAccepted === true ? (
              <>
                <View
                  style={[
                    styles.header,
                    popupLayout.isLandscape && styles.landscapeHeader,
                    isDark && styles.surfaceDark,
                  ]}
                >
                  <Text onPress={onClose} style={[styles.link, isDark && styles.linkDark]}>
                    キャンセル
                  </Text>
                  <Text
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1.2}
                    minimumFontScale={0.7}
                    numberOfLines={1}
                    style={[styles.title, isDark && styles.textDark]}
                  >
                    {practiceHint ? "返信の練習" : threadUrl ? "レスを書き込む" : "スレッド作成"}
                  </Text>
                  {!practiceHint ? (
                    <Pressable
                      accessibilityLabel="クリップボードのSNS投稿・動画情報を本文へ貼り付ける"
                      accessibilityRole="button"
                      disabled={submitting || pastingSns}
                      onPress={() => void pasteSns()}
                      style={({ pressed }) => [
                        styles.snsPasteButton,
                        isDark && styles.snsPasteButtonDark,
                        pressed && styles.snsPasteButtonPressed,
                        (submitting || pastingSns) && styles.disabled,
                      ]}
                    >
                      {pastingSns ? (
                        <ActivityIndicator color={isDark ? "#0b0f16" : "#fff"} size="small" />
                      ) : (
                        <Text style={[styles.snsPasteButtonText, isDark && styles.snsPasteButtonTextDark]}>
                          SNS貼付
                        </Text>
                      )}
                    </Pressable>
                  ) : null}
                </View>
                <ScrollView
                  contentContainerStyle={[styles.form, popupLayout.isLandscape && styles.landscapeForm]}
                  keyboardDismissMode="on-drag"
                  keyboardShouldPersistTaps="handled"
                  style={styles.formScroller}
                >
                  {manualEncodingAvailable && (
                    <BoardEncodingPicker
                      label="投稿文字コード"
                      value={encoding}
                      disabled={submitting}
                      onChange={selectEncoding}
                    />
                  )}
                  {!threadUrl && (
                    <TextInput
                      autoFocus={Boolean(initialThreadDraft)}
                      value={subject}
                      onChangeText={setSubject}
                      placeholder="スレッドタイトル"
                      placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
                      style={[styles.input, isDark && styles.inputDark]}
                    />
                  )}
                  <EditableSelectInput
                    value={name}
                    options={savedNames}
                    onChangeText={setName}
                    placeholder="名前（省略可）"
                    accessibilityLabel="名前"
                  />
                  <EditableSelectInput
                    value={mail}
                    options={savedMails}
                    onChangeText={setMail}
                    placeholder="メール・認証情報（必要な場合）"
                    accessibilityLabel="メール・認証情報"
                    autoCapitalize="none"
                  />
                  {practiceHint ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[{ fontSize: 14, lineHeight: 22, paddingVertical: 8 }, isDark && styles.textDark]}
                    >
                      {practiceHint}
                    </Text>
                  ) : null}
                  <TextInput
                    accessibilityLabel="投稿本文"
                    ref={messageInputRef}
                    onLayout={attachMessageInputRichContentPaste}
                    autoFocus={Boolean(messageInsertion)}
                    value={message}
                    onChangeText={setMessage}
                    selection={selection}
                    onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
                    placeholder="本文"
                    placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
                    multiline
                    scrollEnabled
                    textAlignVertical="top"
                    style={[
                      styles.input,
                      isDark && styles.inputDark,
                      styles.message,
                      practiceHint && { borderWidth: 2, borderColor: isDark ? LINK_COLORS.dark : LINK_COLORS.light },
                    ]}
                  />
                  {!practiceHint ? (
                    <ImageUploadPanel
                      ref={imageUploadRef}
                      visible={visible}
                      formKey={target}
                      settings={uploadSettings}
                      mediaSettings={mediaSettings}
                      onInsertUrls={insertTextBlocks}
                      onOpenSettings={() => setUploadSettingsVisible(true)}
                      onUploadingChange={(nextUploading, mediaKind) =>
                        setUploadingMediaKind(nextUploading ? mediaKind : null)
                      }
                      showUploadButton={false}
                    />
                  ) : null}
                  {result && !result.retry && (
                    <View
                      style={[
                        styles.result,
                        result.browserPost || result.externalBrowserPost || result.haruhiAuth
                          ? styles.info
                          : result.ok
                            ? styles.success
                            : styles.failure,
                        isDark &&
                          (result.browserPost || result.externalBrowserPost || result.haruhiAuth
                            ? styles.infoDark
                            : result.ok
                              ? styles.successDark
                              : styles.failureDark),
                      ]}
                    >
                      <Text
                        selectable={!result.ok}
                        style={[
                          result.browserPost || result.externalBrowserPost || result.haruhiAuth
                            ? styles.infoText
                            : result.ok
                              ? styles.successText
                              : styles.failureText,
                          isDark &&
                            (result.browserPost || result.externalBrowserPost || result.haruhiAuth
                              ? styles.infoTextDark
                              : result.ok
                                ? styles.successTextDark
                                : styles.failureTextDark),
                        ]}
                      >
                        {result.ok ? result.message : <PostMessageText message={result.message} isDark={isDark} />}
                      </Text>
                    </View>
                  )}
                </ScrollView>
                <FooterMenu
                  actions={composerFooterActions}
                  displayMode={interactionSettings.footerDisplayMode}
                  dense={popupLayout.isLandscape}
                />
                {result?.browserPost && (
                  <BrowserPostFrame
                    request={result.browserPost}
                    onBack={() => setResult(null)}
                    onComplete={(details) => void completeSuccessfulPost(details)}
                  />
                )}
                {result?.externalBrowserPost && (
                  <ExternalBrowserPostPanel
                    request={result.externalBrowserPost}
                    onBack={() => setResult(null)}
                    onComplete={() => void completeSuccessfulPost()}
                  />
                )}
                {result?.haruhiAuth && (
                  <HaruhiAuthPanel
                    url={result.haruhiAuth.url}
                    onCancel={cancelHaruhiAuthentication}
                    onAuthenticated={(session) => void handleHaruhiAuthenticated(session)}
                  />
                )}
              </>
            ) : (
              <UserPolicyConsent
                accepting={acceptingPolicy}
                error={policyError}
                loading={policyAccepted === null}
                onAccept={() => void acceptCurrentUserPolicy()}
                onDecline={onClose}
              />
            )}
          </View>
        </KeyboardAvoidingView>
        {result?.retry && visible && (
          <PostRetryDialog onClose={() => setResult(null)} onRetry={() => void submit(result.retry)}>
            {<PostMessageText message={result.message} isDark={isDark} />}
          </PostRetryDialog>
        )}
        <Modal
          animationType="slide"
          onRequestClose={() => setUploadSettingsVisible(false)}
          visible={visible && uploadSettingsVisible}
        >
          <SafeAreaView style={[styles.uploadSettingsScreen, isDark && styles.dialogDark]}>
            <View style={[styles.uploadSettingsHeader, isDark && styles.surfaceDark]}>
              <Pressable
                accessibilityLabel="画像アップロード設定を閉じる"
                accessibilityRole="button"
                onPress={() => setUploadSettingsVisible(false)}
                style={styles.uploadSettingsCloseButton}
              >
                <Text allowFontScaling={false} style={[styles.uploadSettingsCloseIcon, isDark && styles.linkDark]}>
                  ‹
                </Text>
              </Pressable>
              <Text
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                minimumFontScale={0.7}
                numberOfLines={1}
                style={[styles.uploadSettingsTitle, isDark && styles.textDark]}
              >
                画像アップロード設定
              </Text>
              <View style={styles.uploadSettingsHeaderSpacer} />
            </View>
            <UploadSettingsPanel settings={uploadSettings} onSave={onSaveUploadSettings} />
          </SafeAreaView>
        </Modal>
        {memoPadVisible && visible ? (
          <ResponseMemoModal
            visible
            onClose={() => setMemoPadVisible(false)}
            onSelectBody={(body) => insertTextBlocks([body])}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  overlay: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.5)" },
  centeredOverlay: { alignItems: "center", justifyContent: "center", padding: 24 },
  bottomOverlay: { justifyContent: "flex-end" },
  dialog: { position: "relative", overflow: "hidden", backgroundColor: "#f8fafc" },
  // 同意画面の本文にスクロール領域を割り当て、操作ボタンを最大高さの内側に保つ。
  policyDialog: { height: "100%" },
  dialogDark: { backgroundColor: "#0b0f16" },
  surfaceDark: { borderColor: "#303846", backgroundColor: "#171c26" },
  inputDark: { color: "#f1f5f9", borderColor: "#475569", backgroundColor: "#202631" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  centeredDialog: { width: "100%", maxWidth: 640, maxHeight: "86%", borderRadius: 16 },
  bottomSheet: { width: "100%", maxHeight: "92%", borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  handle: {
    alignSelf: "center",
    width: 42,
    height: 5,
    marginTop: 8,
    marginBottom: 2,
    borderRadius: 3,
    backgroundColor: "#cbd5e1",
  },
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    backgroundColor: "#fff",
  },
  landscapeHeader: { minHeight: 44 },
  link: { width: 80, color: "#2563eb", fontWeight: "600" },
  linkDark: { color: LINK_COLORS.dark },
  title: { flex: 1, minWidth: 0, color: "#0f172a", textAlign: "center", fontSize: 19, fontWeight: "700" },
  snsPasteButton: {
    width: 80,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#0b0f16",
    borderRadius: 18,
    backgroundColor: "#0b0f16",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 4,
    elevation: 2,
  },
  snsPasteButtonDark: { borderColor: "#fff", backgroundColor: "#fff" },
  snsPasteButtonPressed: { opacity: 0.78, transform: [{ scale: 0.97 }] },
  snsPasteButtonText: { color: "#fff", fontSize: 13, fontWeight: "800", letterSpacing: 0.2 },
  snsPasteButtonTextDark: { color: "#0b0f16" },
  formScroller: { flexShrink: 1 },
  form: { padding: 16, gap: 12 },
  landscapeForm: { paddingVertical: 6, gap: 8 },
  input: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  message: { height: 180 },
  result: { padding: 12, gap: 10, borderRadius: 8 },
  success: { backgroundColor: "#dcfce7" },
  successDark: { backgroundColor: "#12351f" },
  failure: { backgroundColor: "#fee2e2" },
  failureDark: { backgroundColor: "#450a0a" },
  info: { backgroundColor: "#dbeafe" },
  infoDark: { backgroundColor: "#172554" },
  successText: { color: "#166534" },
  successTextDark: { color: FEEDBACK_COLORS.dark.success },
  failureText: { color: "#991b1b" },
  failureTextDark: { color: FEEDBACK_COLORS.dark.error },
  infoText: { color: "#1e40af" },
  infoTextDark: { color: LINK_COLORS.dark },
  disabled: { opacity: 0.55 },
  uploadSettingsScreen: { flex: 1, backgroundColor: "#f8fafc" },
  uploadSettingsHeader: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#dbe3ec",
    backgroundColor: "#fff",
  },
  uploadSettingsCloseButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  uploadSettingsCloseIcon: { color: "#2563eb", fontSize: 34, lineHeight: 38 },
  uploadSettingsTitle: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 18, fontWeight: "700" },
  uploadSettingsHeaderSpacer: { width: 64 },
});
