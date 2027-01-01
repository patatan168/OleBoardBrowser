import type { ImageSource } from "expo-image";
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { hiddenImageReason, type SafetyResult } from "@/functions/media/imageSafety";
import { inspectThumbnail, prepareImageSafety } from "@/functions/media/imageSafetyNative";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { MediaPreviewPressContext } from "./MediaPreviewPressable";

type Props = {
  settings: MediaDisplaySettings;
  video?: boolean;
  allowedImages?: Set<string>;
  mediaUrl: string;
  url: string;
  children: (concealed: boolean, loaded: (source: string | ImageSource) => void) => ReactNode;
};

/** URLごとに再マウントし、判定が終わるまで画像だけを透明にして取得状況を残す。 */
export function ImageSafetyGate({ settings, url, children, allowedImages, mediaUrl, video }: Props) {
  useEffect(prepareImageSafety, []);
  const register = useContext(MediaPreviewPressContext);
  const { hideGore } = settings;
  const [decision, setDecision] = useState<{ hideGore: boolean; value: SafetyResult | null }>();
  const [revealed, setRevealed] = useState(false);
  const result = revealed || decision?.hideGore === hideGore ? decision?.value : undefined;
  const [started, setStarted] = useState(false);
  const request = useRef<{ controller: AbortController; source: string | ImageSource; hideGore: boolean } | null>(null);
  const reason = result === undefined ? null : hiddenImageReason(result, settings);
  const hidden = !revealed && !!reason;
  const visible = result !== undefined && !hidden;
  useLayoutEffect(() => {
    if (!visible || !allowedImages) return;
    allowedImages.add(mediaUrl);
    return () => {
      allowedImages.delete(mediaUrl);
    };
  }, [visible, allowedImages, mediaUrl]);
  useLayoutEffect(
    () => () => {
      request.current?.controller.abort();
      request.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    if (!register || result === undefined) return;
    return register({
      label: hidden ? reason : video ? "動画を開く" : "画像を開く",
      hint: hidden ? "タップして表示" : "長押しで再取得",
      onPress: hidden ? () => setRevealed(true) : undefined,
    });
  }, [register, hidden, result, reason, video]);

  const loaded = useCallback(
    (source: string | ImageSource) => {
      if (revealed || request.current?.hideGore === hideGore) return;
      request.current?.controller.abort();
      const controller = new AbortController();
      request.current = { controller, source, hideGore };
      setStarted(true);
      setDecision(undefined);
      void inspectThumbnail(source, url, controller.signal, video, hideGore).then((value) => {
        if (!controller.signal.aborted) setDecision({ hideGore, value });
      });
    },
    [hideGore, revealed, url, video],
  );
  // 途中で打ち切った結果を、非表示理由の優先順位が違う設定に流用しない。
  useLayoutEffect(() => {
    if (request.current && request.current.hideGore !== hideGore) loaded(request.current.source);
  }, [hideGore, loaded]);
  return (
    <>
      {children(result === undefined || hidden, loaded)}
      {(hidden || (started && result === undefined)) && (
        <View pointerEvents="none" style={styles.cover}>
          <Text style={styles.label}>{hidden ? reason : "画像を判定中…"}</Text>
          {hidden && <Text style={styles.hint}>タップして表示</Text>}
        </View>
      )}
    </>
  );
}
const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "#283445",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  label: { color: "#fff", fontSize: 12, textAlign: "center", fontWeight: "700" },
  hint: { color: "#dce4ed", fontSize: 11 },
});
