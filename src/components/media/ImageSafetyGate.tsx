import type { ImageSource } from "expo-image";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, Text, View } from "react-native";
import { hiddenImageReason, type SafetyResult } from "@/functions/media/imageSafety";
import { inspectThumbnail, prepareImageSafety } from "@/functions/media/imageSafetyNative";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { MediaPreviewPressContext } from "./MediaPreviewPressable";
import type { PreviewReveals } from "./ThreadPreviewRequests";

const unsubscribeNothing = () => {};
const INSPECTION_NOTICE_DELAY_MS = 300;

type Props = {
  reveals?: PreviewReveals;
  refreshVersion?: number;
  videoPoster?: boolean;
  settings: MediaDisplaySettings;
  video?: boolean;
  allowedImages?: Set<string>;
  mediaUrl: string;
  url: string;
  children: (concealed: boolean, loaded: (source: string | ImageSource) => void) => ReactNode;
};

/** URLごとに再マウントし、判定が終わるまで画像だけを透明にして取得状況を残す。 */
export function ImageSafetyGate({
  settings,
  url,
  children,
  allowedImages,
  mediaUrl,
  video,
  videoPoster,
  reveals,
  refreshVersion = 0,
}: Props) {
  useEffect(prepareImageSafety, []);
  const register = useContext(MediaPreviewPressContext);
  const { hideGore } = settings;
  // 未設定は短い待機、value 未設定は案内を出す長い待機、null は判定不能。
  const [decision, setDecision] = useState<{ hideGore: boolean; value?: SafetyResult | null }>();
  const [revealed, setRevealed] = useState(false);
  const result = revealed || decision?.hideGore === hideGore ? decision?.value : undefined;
  const request = useRef<{ cancel: () => void; source: string | ImageSource; hideGore: boolean } | null>(null);
  const isVideo = video || videoPoster;
  const reason = result === undefined ? null : hiddenImageReason(result, settings, isVideo);
  const subscribe = useCallback(
    (notify: () => void) => (reason && reveals ? reveals.subscribe(mediaUrl, notify) : unsubscribeNothing),
    [mediaUrl, reason, reveals],
  );
  const snapshot = () => reveals?.get(mediaUrl);
  const previous = useSyncExternalStore(subscribe, snapshot, snapshot);
  // 同じ動画のポスターは表示幅によって配信サイズだけが変わる。
  const revealUrl = videoPoster ? mediaUrl : url;
  const restored = previous?.url === revealUrl && previous.version === refreshVersion && previous.reason === reason;
  const hidden = !revealed && !restored && !!reason;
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
      request.current?.cancel();
      request.current = null;
    },
    [],
  );
  useLayoutEffect(() => {
    if (!register || result === undefined) return;
    return register({
      label: hidden ? reason : isVideo ? "動画を開く" : "画像を開く",
      hint: hidden ? "タップして表示" : "長押しで再取得",
      onPress: hidden
        ? () => {
            reveals?.set(mediaUrl, { url: revealUrl, reason, version: refreshVersion });
            setRevealed(true);
          }
        : undefined,
    });
  }, [register, hidden, result, reason, isVideo, reveals, mediaUrl, revealUrl, refreshVersion]);

  const loaded = useCallback(
    (source: string | ImageSource) => {
      if (revealed || request.current?.hideGore === hideGore) return;
      request.current?.cancel();
      const controller = new AbortController();
      setDecision(undefined);
      // 画像は最初から隠し、再表示時の短い判定では案内の点滅だけを省く。
      const timer = setTimeout(() => {
        if (!controller.signal.aborted) setDecision({ hideGore });
      }, INSPECTION_NOTICE_DELAY_MS);
      request.current = {
        source,
        hideGore,
        cancel: () => {
          clearTimeout(timer);
          controller.abort();
        },
      };
      void inspectThumbnail(source, url, controller.signal, video, hideGore).then((value) => {
        clearTimeout(timer);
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
      {(hidden || (decision?.hideGore === hideGore && result === undefined)) && (
        <View pointerEvents="none" style={styles.cover}>
          <Text style={styles.label}>{hidden ? reason : isVideo ? "動画を判定中…" : "画像を判定中…"}</Text>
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
