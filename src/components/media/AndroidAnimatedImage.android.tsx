/** 原本キャッシュとサムネイルを使って、Androidのアニメーション画像Viewを表示する。 */
import { Image, type ImageSource } from "expo-image";
import { requireNativeViewManager } from "expo-modules-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { type NativeSyntheticEvent, StyleSheet, View, type ViewProps } from "react-native";
import {
  getAnimatedImageOriginalCacheTargetUri,
  getCachedAnimatedImageOriginalFileUri,
} from "@/functions/media/animatedImageOriginalDiskCache";
import { getAnimatedImagePlaceholderSource } from "@/functions/media/animatedImageThumbnail";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
import type { AndroidAnimatedImageProps } from "./AndroidAnimatedImage.types";

import { ImageLoadingOverlay } from "./ImageLoadingOverlay";

export type { AndroidAnimatedImageProps } from "./AndroidAnimatedImage.types";

type NativeLoadEvent = {
  decodeDurationMs: number;
  height: number;
  width: number;
};

type NativeErrorEvent = {
  message: string;
};

type NativeProps = ViewProps & {
  autoplay: boolean;
  cacheUri?: string | null;
  onError: (event: NativeSyntheticEvent<NativeErrorEvent>) => void;
  onLoad: (event: NativeSyntheticEvent<NativeLoadEvent>) => void;
  mediaType: string;
  remoteUri?: string | null;
  sourceUri?: string | null;
  userAgent?: string;
};

const NativeAndroidAnimatedImage = requireNativeViewManager<NativeProps>("AndroidAnimatedImage");
const THUMBNAIL_HEAD_START_MS = 1_200;

/** 実画像の初回表示まで読込中を保ち、再生開始後は通信待ちが起きても表示状態を戻さない。 */
export function AndroidAnimatedImage({
  autoplay = true,
  format,
  imageStyle,
  onError,
  style,
  url,
}: AndroidAnimatedImageProps) {
  const cachedSourceUri = useMemo(() => getCachedAnimatedImageOriginalFileUri(url), [url]);
  const [placeholderState, setPlaceholderState] = useState<{ source: ImageSource | null; url: string }>({
    source: null,
    url,
  });
  const [revealedUrl, setRevealedUrl] = useState<string | null>(null);
  const [streamStartedUrl, setStreamStartedUrl] = useState<string | null>(null);
  const [cacheTargetState, setCacheTargetState] = useState<{
    resolved: boolean;
    uri: string | null;
    url: string;
  }>({ resolved: cachedSourceUri !== null, uri: null, url });
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const remoteSource = getMediaImageSource(url);
  const requestUri = typeof remoteSource === "string" ? remoteSource : (remoteSource.uri ?? url);
  // 端末内の検証素材も、HTTP識別子へのアクセスを原本ファイルで置き換える既存の再生経路へ渡す。
  const remoteUri = cachedSourceUri && requestUri.startsWith("file://") ? url : requestUri;
  const userAgent = typeof remoteSource === "string" ? undefined : remoteSource.headers?.["User-Agent"];

  useEffect(() => {
    let active = true;
    setPlaceholderState({ source: null, url });
    setRevealedUrl(null);
    setStreamStartedUrl(null);
    if (cachedSourceUri) {
      setCacheTargetState({ resolved: true, uri: null, url });
      if (format === "gif") {
        void getAnimatedImagePlaceholderSource(url)
          .catch(() => null)
          .then((source) => {
            if (active) setPlaceholderState({ source, url });
          });
      }
      return () => {
        active = false;
      };
    }
    let cacheTargetUri: string | null = null;
    try {
      cacheTargetUri = getAnimatedImageOriginalCacheTargetUri(url);
    } catch {
      // キャッシュ保存先を作れなくても、従来どおりリモート再生は続ける。
    }
    setCacheTargetState({ resolved: true, uri: cacheTargetUri, url });
    if (format !== "gif") {
      setStreamStartedUrl(url);
      return () => {
        active = false;
      };
    }
    const streamStartTimer = setTimeout(() => {
      if (active) setStreamStartedUrl(url);
    }, THUMBNAIL_HEAD_START_MS);
    void getAnimatedImagePlaceholderSource(url)
      .then((source) => {
        if (!active) return;
        setPlaceholderState({ source, url });
        setStreamStartedUrl(url);
      })
      .catch((reason) => {
        if (!active) return;
        clearTimeout(streamStartTimer);
        if (shouldStopMediaAutoRetry(reason)) {
          rememberMediaPreviewFailure(url, true);
          onErrorRef.current?.();
        } else setStreamStartedUrl(url);
      });
    return () => {
      active = false;
      clearTimeout(streamStartTimer);
    };
  }, [cachedSourceUri, format, url]);

  const placeholderSource = placeholderState.url === url ? placeholderState.source : null;
  const cacheTarget = cacheTargetState.url === url && cacheTargetState.resolved ? cacheTargetState.uri : null;
  const cacheTargetResolved = cacheTargetState.url === url && cacheTargetState.resolved;
  const revealed = revealedUrl === url;
  return (
    <View style={[styles.container, style]}>
      {placeholderSource ? (
        <Image
          autoplay={false}
          cachePolicy="memory-disk"
          contentFit="contain"
          priority="high"
          source={placeholderSource}
          style={[StyleSheet.absoluteFill, imageStyle]}
        />
      ) : null}
      <NativeAndroidAnimatedImage
        autoplay={autoplay}
        cacheUri={cacheTarget}
        mediaType={format}
        onError={({ nativeEvent }) => {
          if (shouldStopMediaAutoRetry(nativeEvent)) rememberMediaPreviewFailure(url, true);
          onErrorRef.current?.();
        }}
        onLoad={() => setRevealedUrl(url)}
        remoteUri={cachedSourceUri || (cacheTargetResolved && streamStartedUrl === url) ? remoteUri : null}
        sourceUri={cachedSourceUri}
        userAgent={userAgent}
        style={[StyleSheet.absoluteFill, imageStyle, revealed ? undefined : styles.streamHidden]}
      />
      {!revealed ? <ImageLoadingOverlay /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#000",
    overflow: "hidden",
  },
  streamHidden: {
    opacity: 0,
  },
});
