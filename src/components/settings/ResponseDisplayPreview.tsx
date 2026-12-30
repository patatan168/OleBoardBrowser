import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import { ResponseItem } from "@/components/thread/ResponseItem";
import { getThreadBodyTopMargin } from "@/components/thread/responseBodyStyle";
import { getResponseContentWidth } from "@/components/thread/responseCellLayout";
import { createResponseRenderTheme } from "@/components/thread/responseRenderTheme";
import { DEFAULT_MEDIA_DISPLAY_SETTINGS } from "@/functions/media/mediaSettings";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { formatResponseBodyForDisplay } from "@/functions/thread/formatResponseBodyForDisplay";
import { tokenizeResponseBody } from "@/functions/thread/responseBodyTokens";
import { estimateResponseBodyHeight } from "@/functions/thread/responseHeightEstimate";
import { getResponseDisplayName } from "@/functions/thread/responseIdentity";

const EMPTY_SET: ReadonlySet<string> = new Set();
const SAMPLES: readonly TreeResponse[] = [
  {
    index: 1,
    name: "名無しさん",
    body: "文字の大きさ・行間・余白を確認できます。\n折り返したときの読みやすさも確認してみてください。\n\n\n\n連続する空行の後の本文です。   \n\n",
    date: "2026/09/09(水) 12:00:00",
    id: "Sample01",
    secondaryId: "",
    hash: "response-display-preview-1",
    mail: "",
    wacchoi: "",
    donguri: "",
  },
  {
    index: 2,
    name: "サンプルの固定名",
    body: ">>1\n固定名は「名無しを省略」がONでも表示されます。",
    date: "2026/09/09(水) 12:01:00",
    id: "Sample02",
    secondaryId: "",
    hash: "response-display-preview-2",
    mail: "",
    wacchoi: "",
    donguri: "",
  },
];

/** サンプル内のレス操作は実行しない。 */
function ignorePreviewAction() {}

/** 実際のレス描画を使い、変更中の表示設定を固定領域へ即時反映する。 */
export function ResponseDisplayPreview({ settings }: { settings: InteractionSettings }) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const { responseSurfaceOpacity } = useAppThemeSurfaceSettings();
  const { width, height } = useWindowDimensions();
  const [viewportWidth, setViewportWidth] = useState(width);
  const contentWidth = getResponseContentWidth(viewportWidth, 0, settings.responseHorizontalPadding);
  const renderTheme = useMemo(
    () =>
      createResponseRenderTheme({
        backgroundImageVisible,
        customColorsEnabled,
        isDark,
        palette,
        responseSurfaceOpacity,
        searchHighlightColor: settings.searchHighlightColor,
      }),
    [
      backgroundImageVisible,
      customColorsEnabled,
      isDark,
      palette,
      responseSurfaceOpacity,
      settings.searchHighlightColor,
    ],
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: palette.background, borderBottomColor: isDark ? "#303846" : "#cbd5e1" },
      ]}
    >
      <View style={styles.heading}>
        <Text style={[styles.title, { color: isDark ? "#f1f5f9" : "#0f172a" }]}>プレビュー</Text>
        <Text style={[styles.hint, { color: isDark ? "#a8b3c4" : "#64748b" }]}>サンプル2件・上下にスクロール</Text>
      </View>
      <ScrollView
        style={{ height: Math.min(220, height * 0.28) }}
        onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
      >
        <View pointerEvents="none">
          {SAMPLES.map((item) => {
            const displayBody = formatResponseBodyForDisplay(item.body, settings, false);
            return (
              <ResponseItem
                key={item.hash}
                item={item}
                renderTheme={renderTheme}
                interactionSettings={settings}
                displayName={getResponseDisplayName(item, settings.hideDefaultResponseName, "名無しさん")}
                displayBody={displayBody}
                responseBodyWidth={contentWidth}
                bodyTokenChunks={[tokenizeResponseBody(displayBody, EMPTY_SET, EMPTY_SET)]}
                estimatedBodyHeight={estimateResponseBodyHeight(
                  displayBody,
                  contentWidth,
                  false,
                  undefined,
                  settings.responseBodyFontSize,
                  settings.responseBodyLineHeight,
                  getThreadBodyTopMargin(settings),
                )}
                mediaSettings={DEFAULT_MEDIA_DISPLAY_SETTINGS}
                mediaLinks={[]}
                deferMediaPreviews={false}
                revealedWarningMediaUrls={EMPTY_SET}
                warningCount={0}
                referenceCount={settings.simpleResponseDisplay && item.index === 1 ? 1 : 0}
                tapTargets={settings.simpleResponseDisplay && item.index === 1 ? 1 : null}
                isOwnPost={false}
                isReplyToOwnPost={false}
                searchQuery=""
                searchOrMode={false}
                searchRegexMode={false}
                onPress={ignorePreviewAction}
                onIdentityPress={ignorePreviewAction}
                onUrlPress={ignorePreviewAction}
                onUrlLongPress={ignorePreviewAction}
                onRevealWarningMedia={ignorePreviewAction}
                onLongPress={ignorePreviewAction}
                onLongPressMove={ignorePreviewAction}
                onLongPressEnd={ignorePreviewAction}
                onLongPressCancel={ignorePreviewAction}
                onRevealNg={ignorePreviewAction}
                onContentReady={ignorePreviewAction}
                onBodyLayout={ignorePreviewAction}
              />
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderBottomWidth: 1 },
  heading: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: { fontSize: 13, fontWeight: "700" },
  hint: { fontSize: 11, flexShrink: 1 },
});
