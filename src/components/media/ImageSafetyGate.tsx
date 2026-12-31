import type { ImageSource } from "expo-image";
import { type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { hiddenImageReason, type SafetyResult } from "@/functions/media/imageSafety";
import { inspectThumbnail } from "@/functions/media/imageSafetyNative";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { MediaPreviewPressContext } from "./MediaPreviewPressable";

type Props = {
  settings: MediaDisplaySettings;
  video?: boolean;
  allowedImages?: Set<string>;
  mediaUrl: string;
  warnings: number;
  url: string;
  children: (concealed: boolean, loaded: (source: string | ImageSource) => void) => ReactNode;
};

/** URLごとに再マウントし、判定が終わるまで画像だけを透明にして取得状況を残す。 */
export function ImageSafetyGate({ settings, warnings, url, children, allowedImages, mediaUrl, video }: Props) {
  const register = useContext(MediaPreviewPressContext);
  const [result, setResult] = useState<SafetyResult | null>();
  const [revealed, setRevealed] = useState(false);
  const [started, setStarted] = useState(false);
  const request = useRef<AbortController | null>(null);
  const reason = result === undefined ? null : hiddenImageReason(result, settings, warnings);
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
      request.current?.abort();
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

  const loaded = (source: string | ImageSource) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStarted(true);
    void inspectThumbnail(source, url, controller.signal, video).then((value) => {
      if (!controller.signal.aborted) setResult(value);
    });
  };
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
