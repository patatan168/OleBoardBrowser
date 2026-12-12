/** 画像の一括保存に必要な選択・進捗・二重実行防止を、プレビュー表示と分離する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { loadImgurAlbumPreviewUrl } from "@/functions/media/imgurAlbum";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { MediaLink } from "@/functions/media/mediaUrl";
import { type SaveMediaBatchResult, saveMediaBatch } from "@/functions/media/saveMedia";

/** Imgurアルバムは先頭画像の直接URLへ解決し、一括保存可能なメディアへ変換する。 */
async function resolveBatchDownloadMedia(media: MediaLink) {
  if (media.previewResolver !== "imgurAlbum") return media;
  const previewUrl = await loadImgurAlbumPreviewUrl(media.url);
  if (!previewUrl) throw new Error("アルバム画像を取得できませんでした");
  return { ...media, previewUrl, previewResolver: undefined, openInApp: true } satisfies MediaLink;
}

/** 一括保存の結果を利用者向けの短い文言へ整形する。 */
function formatBatchSaveResult(result: SaveMediaBatchResult, additionalFailures: number) {
  const failed = result.failed + additionalFailures;
  const messages: string[] = [];
  if (result.saved > 0) messages.push(`${result.saved}件保存しました`);
  if (result.opened > 0) messages.push(`${result.opened}件をブラウザで開きました`);
  if (failed > 0) messages.push(`${failed}件は保存できませんでした`);
  return messages.join("。") || "画像を保存できませんでした";
}

type BatchScope = { mediaLinks: readonly MediaLink[] };
type BatchStatus = "idle" | "saving" | "saving-previous-list";

/**
 * 一括保存を一件ずつ実行し、進捗と結果を開始元の一覧にだけ表示する。
 * @param mediaLinks 現在のサムネイル列。差し替え時は選択と結果を初期化する。
 * @param settings 開始時に使用する保存先の設定。
 * @returns 現在の一覧の保存状態と、保存処理全体の稼働状態。
 */
export function useMediaBatchDownload(
  mediaLinks: readonly MediaLink[],
  settings: Pick<MediaDisplaySettings, "saveMediaImmediately" | "saveDirectoryUri">,
) {
  const [batchSelectionVisible, setBatchSelectionVisible] = useState(false);
  const [batchStatus, setBatchStatus] = useState<BatchStatus>("idle");
  const [batchCompletedCount, setBatchCompletedCount] = useState(0);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const runningRef = useRef(false);
  const scopeRef = useRef<BatchScope | null>(null);
  const previousMediaLinksRef = useRef(mediaLinks);
  useLayoutEffect(() => {
    scopeRef.current = { mediaLinks };
    if (previousMediaLinksRef.current !== mediaLinks) {
      previousMediaLinksRef.current = mediaLinks;
      setBatchSelectionVisible(false);
      setBatchStatus((current) => (current === "saving" ? "saving-previous-list" : current));
      setBatchCompletedCount(0);
      setBatchMessage(null);
    }
    return () => {
      scopeRef.current = null;
    };
  }, [mediaLinks]);

  /**
   * 選択画像を直接URLへ解決し、保存先を一度だけ確認して順番に保存する。
   * @param selectedImages 現在の一覧で利用者が選んだ画像。
   */
  const downloadImages = useCallback(
    async (selectedImages: readonly MediaLink[]) => {
      const scope = scopeRef.current;
      if (!scope || scope.mediaLinks !== mediaLinks || runningRef.current || selectedImages.length === 0) return;
      const isCurrent = () => scopeRef.current === scope;
      runningRef.current = true;
      setBatchStatus("saving");
      setBatchCompletedCount(0);
      setBatchMessage(null);
      try {
        const resolvedImages: MediaLink[] = [];
        let resolutionFailures = 0;
        for (const media of selectedImages) {
          try {
            resolvedImages.push(await resolveBatchDownloadMedia(media));
          } catch {
            resolutionFailures += 1;
          }
        }
        const result = await saveMediaBatch(
          resolvedImages,
          {
            saveImmediately: settings.saveMediaImmediately,
            directoryUri: settings.saveDirectoryUri,
          },
          (completed) => {
            if (isCurrent()) setBatchCompletedCount(completed + resolutionFailures);
          },
        );
        if (!isCurrent() || result.cancelled) return;
        setBatchCompletedCount(selectedImages.length);
        setBatchMessage(formatBatchSaveResult(result, resolutionFailures));
        setBatchSelectionVisible(false);
      } catch {
        if (isCurrent()) setBatchMessage("画像を保存できませんでした");
      } finally {
        runningRef.current = false;
        if (scopeRef.current) setBatchStatus("idle");
      }
    },
    [mediaLinks, settings.saveDirectoryUri, settings.saveMediaImmediately],
  );

  return {
    batchSelectionVisible,
    setBatchSelectionVisible,
    batchBusy: batchStatus !== "idle",
    batchSaving: batchStatus === "saving",
    batchCompletedCount,
    batchMessage,
    setBatchMessage,
    downloadImages,
  };
}
