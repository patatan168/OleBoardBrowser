/** 公式ブラウザ投稿の表示・フォーム送信を担当し、確認通信の寿命は専用制御へ委ねる。 */
import * as Clipboard from "expo-clipboard";
import { createElement, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { isTrustedHaruhiUrl } from "@/functions/board/haruhi";
import { toLegacyEncodingSafeText } from "@/functions/common/encodeLegacyText";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { type BrowserPostCompletion, createBrowserPostController } from "@/functions/post/browserPostController";
import type { BrowserPostRequest, ExternalBrowserPostRequest } from "@/functions/post/postBbs";

/** はるひ公式画面へ移る前に、入力本文を貼り付け可能な状態へ保持する。 */
export async function openExternalBrowserPost(request: ExternalBrowserPostRequest) {
  if (!isTrustedHaruhiUrl(request.url)) throw new Error("はるひ板の公式投稿URLを開けませんでした");
  await Clipboard.setStringAsync(request.clipboardText);
  await openExternalUrl(request.url);
}

type ExternalBrowserPostPanelProps = {
  request: ExternalBrowserPostRequest;
  onBack: () => void;
  onComplete: () => void;
};

/** 認証と投稿を同一Cookieで完了できる公式ブラウザ画面への導線を表示する。 */
export function ExternalBrowserPostPanel({ request, onBack, onComplete }: ExternalBrowserPostPanelProps) {
  const { isDark } = useAppTheme();
  return (
    <View style={[styles.browserPost, isDark && styles.dialogDark]}>
      <Text style={[styles.browserPostNotice, isDark && styles.textDark]}>
        はるひ板は公式画面内で認証と投稿を行います。本文はクリップボードへコピー済みです。
      </Text>
      <View style={styles.externalBrowserPostActions}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void openExternalBrowserPost(request)}
          style={styles.browserPostButton}
        >
          <Text style={styles.browserPostButtonText}>公式投稿画面を開く</Text>
        </Pressable>
        <Pressable
          onPress={onBack}
          style={[styles.browserPostButton, styles.browserPostBack, isDark && styles.browserPostBackDark]}
        >
          <Text style={[styles.browserPostBackText, isDark && styles.browserPostBackTextDark]}>入力へ戻る</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onComplete} style={styles.browserPostButton}>
          <Text style={styles.browserPostButtonText}>投稿完了</Text>
        </Pressable>
      </View>
    </View>
  );
}

type BrowserPostFrameProps = {
  request: BrowserPostRequest;
  onBack: () => void;
  onComplete: (details?: BrowserPostCompletion) => void;
};

/** 非表示フォームを一度だけ送信し、DOM APIで失敗した場合も追加要素を残さない。 */
function submitBrowserPostForm(request: BrowserPostRequest, target: string) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = request.endpoint;
  form.target = target;
  form.acceptCharset = "Shift_JIS";
  form.enctype = "application/x-www-form-urlencoded";
  form.style.display = "none";
  for (const [name, value] of Object.entries(request.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = toLegacyEncodingSafeText(value, "Shift_JIS");
    form.appendChild(input);
  }
  document.body.appendChild(form);
  try {
    HTMLFormElement.prototype.submit.call(form);
  } finally {
    form.remove();
  }
}

/** jpnknの公式応答を表示し、離脱時は先行読込・確認通信と待機を中断する。 */
export function BrowserPostFrame({ request, onBack, onComplete }: BrowserPostFrameProps) {
  const { isDark } = useAppTheme();
  const frameName = useRef(`ole-board-browser-post-${Date.now()}`).current;
  const callback = useRef(onComplete);
  callback.current = onComplete;
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<{ request: BrowserPostRequest; url: string } | null>(null);
  const [resultVisible, setResultVisible] = useState(false);
  const controller = useMemo(
    () =>
      createBrowserPostController(request, {
        submit: (value) => submitBrowserPostForm(value, frameName),
        onComplete: (details) => callback.current(details),
        onResultLoad: () => setResultVisible(true),
        onUnconfirmed: () => setError("書き込みを確認できませんでした。下の投稿結果を確認してください。"),
      }),
    [request, frameName],
  );
  useLayoutEffect(() => {
    controller.open();
    setError(null);
    setResultVisible(false);
    void controller.prepare().then((url) => {
      if (url && controller.isActive()) setFrame({ request, url });
    });
    return () => controller.close();
  }, [controller, request]);
  return (
    <View style={[styles.browserPost, isDark && styles.dialogDark]}>
      <Text style={[styles.browserPostNotice, isDark && styles.textDark]}>
        認証が必要な場合は画面内で完了してください。発行されたトークンはメール欄へ入力します。
      </Text>
      {error ? <Text style={{ color: isDark ? FEEDBACK_COLORS.dark.error : "#991b1b" }}>{error}</Text> : null}
      {frame?.request === request
        ? createElement("iframe", {
            name: frameName,
            onLoad: () =>
              void controller.load().catch((reason) => {
                if (controller.isActive())
                  setError(reason instanceof Error ? reason.message : "公式投稿画面へ送信できませんでした");
              }),
            src: frame.url,
            style: {
              width: "100%",
              flex: 1,
              minHeight: 320,
              border: 0,
              backgroundColor: "#fff",
              visibility: resultVisible ? "visible" : "hidden",
            },
            title: "jpnkn 投稿結果",
          })
        : null}
      <View style={styles.browserPostActions}>
        <Pressable
          onPress={onBack}
          style={[styles.browserPostButton, styles.browserPostBack, isDark && styles.browserPostBackDark]}
        >
          <Text style={[styles.browserPostBackText, isDark && styles.browserPostBackTextDark]}>
            認証トークンを入力する
          </Text>
        </Pressable>
        <Pressable onPress={() => controller.complete()} style={styles.browserPostButton}>
          <Text style={styles.browserPostButtonText}>投稿完了</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dialogDark: { backgroundColor: "#0b0f16" },
  textDark: { color: "#f1f5f9" },
  browserPost: {
    position: "absolute",
    top: 60,
    right: 0,
    bottom: 0,
    left: 0,
    padding: 12,
    gap: 10,
    backgroundColor: "#f8fafc",
  },
  browserPostNotice: { color: "#334155", fontSize: 12, lineHeight: 18 },
  browserPostActions: { flexDirection: "row", gap: 10 },
  externalBrowserPostActions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  browserPostButton: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: "#2563eb",
  },
  browserPostBack: {
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    backgroundColor: "#fff",
  },
  browserPostBackDark: { borderColor: "#64748b", backgroundColor: "#202631" },
  browserPostButtonText: { color: "#fff", fontWeight: "700" },
  browserPostBackText: { color: "#334155", fontWeight: "700" },
  browserPostBackTextDark: { color: "#e2e8f0" },
});
