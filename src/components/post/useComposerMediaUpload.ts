/** 投稿先ごとに添付の選択・送信・表示を管理し、送信済み結果を履歴に残す。 */
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { useLayoutEffect, useRef, useState } from "react";
import { Keyboard } from "react-native";
import { recordUploads } from "@/functions/upload/uploadHistory";
import {
  type UploadImageInput,
  type UploadImageResult,
  uploadImage,
  uploadVideo,
} from "@/functions/upload/uploadImage";
import {
  getUploadService,
  type UploadMediaKind,
  type UploadSettings,
  validateUploadSettings,
} from "@/functions/upload/uploadSettings";

const MAX_UPLOAD_SELECTION_COUNT = 20;

type Options = {
  visible: boolean;
  formKey: object;
  settings: UploadSettings;
  onInsertUrls: (urls: readonly string[]) => void;
  onUploadingChange?: (uploading: boolean, mediaKind: UploadMediaKind) => void;
};

type UploadScope = { formKey: object; busy: boolean };
type UploadMessage = { text: string; error?: boolean };
type UploadOperation = {
  isCurrent: () => boolean;
  show: (message: UploadMessage) => void;
  publish: (uploads: readonly UploadImageResult[]) => Promise<boolean>;
};

/** ファイル選択結果をアップロードへ渡せる形式に揃え、保存元が名前を返さない場合は補う。 */
function createUploadInput(asset: ImagePicker.ImagePickerAsset, fileName: string, mimeType: string): UploadImageInput {
  return {
    uri: asset.uri,
    file: asset.file ?? null,
    fileName: asset.fileName ?? fileName,
    mimeType: asset.mimeType ?? mimeType,
    fileSize: asset.fileSize,
  };
}

/** 単件送信の利用先・保持期間と、自動切替の有無を結果に添える。 */
function singleUploadMessage(
  upload: UploadImageResult,
  historySaved: boolean,
  success: string,
  historyFailure = "アップロードしましたが、履歴を保存できませんでした",
): UploadMessage {
  if (!historySaved) return { text: historyFailure, error: true };
  const service = getUploadService(upload.serviceId);
  const fallback = upload.failedServices.length > 0 ? "（自動切替）" : "";
  return { text: `${service.name}${fallback}・${service.retention}で${success}` };
}

/**
 * 表示中の投稿先に添付操作を結び付け、画面切替後は送信済み分の履歴保存だけを続ける。
 * @param options 投稿先の識別子、アップロード設定、本文と進捗の反映先。
 * @returns 画像・動画の選択、貼り付け送信、表示中の進捗とメッセージ。
 */
export function useComposerMediaUpload({ visible, formKey, settings, onInsertUrls, onUploadingChange }: Options) {
  const scopeRef = useRef<UploadScope | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<UploadMessage | null>(null);

  useLayoutEffect(() => {
    scopeRef.current = visible ? { formKey, busy: false } : null;
    setUploading(false);
    setMessage(null);
    return () => {
      scopeRef.current = null;
    };
  }, [formKey, visible]);

  /** 現在のフォームで同時に1件を受け付け、画面が変わった後の表示更新を遮断する。 */
  async function runUpload(
    kind: UploadMediaKind,
    errorMessage: string,
    upload: (operation: UploadOperation) => Promise<void>,
    cleanup?: () => Promise<unknown>,
  ) {
    const scope = scopeRef.current;
    const isCurrent = () => scopeRef.current === scope;
    let started = false;
    try {
      if (!scope || scope.formKey !== formKey || scope.busy) return;
      const settingsError = validateUploadSettings(settings, kind);
      if (settingsError) {
        setMessage({ text: settingsError, error: true });
        return;
      }
      scope.busy = true;
      started = true;
      setUploading(true);
      onUploadingChange?.(true, kind);
      setMessage(null);
      await upload({
        isCurrent,
        show(next) {
          if (isCurrent()) setMessage(next);
        },
        async publish(uploads) {
          if (isCurrent()) onInsertUrls(uploads.map(({ url }) => url));
          try {
            await recordUploads(uploads);
            return true;
          } catch {
            return false;
          }
        },
      });
    } catch (reason) {
      if (isCurrent()) setMessage({ text: reason instanceof Error ? reason.message : errorMessage, error: true });
    } finally {
      if (cleanup) await cleanup();
      if (started && scope && isCurrent()) {
        scope.busy = false;
        setUploading(false);
        onUploadingChange?.(false, kind);
      }
    }
  }

  /** 画像を選択順に送信し、部分失敗時も成功分を履歴へ登録する。 */
  function selectAndUpload() {
    return runUpload("image", "画像をアップロードできませんでした", async ({ isCurrent, show, publish }) => {
      Keyboard.dismiss();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        // AndroidでGIFの全フレームを維持するには、編集なし・原品質で選択する必要がある。
        allowsEditing: false,
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: MAX_UPLOAD_SELECTION_COUNT,
        quality: 1,
      });
      if (result.canceled || !isCurrent()) return;
      const { assets } = result;
      if (assets.length === 0) throw new Error("画像を選択できませんでした");
      if (assets.length > MAX_UPLOAD_SELECTION_COUNT) {
        throw new Error(`一度に選べる画像は${MAX_UPLOAD_SELECTION_COUNT}枚までです`);
      }

      const uploaded: UploadImageResult[] = [];
      const failures: string[] = [];
      for (const [index, asset] of assets.entries()) {
        if (!isCurrent()) break;
        show({ text: `画像をアップロード中 ${index + 1}/${assets.length}` });
        try {
          uploaded.push(
            await uploadImage(
              createUploadInput(asset, `image-${Date.now()}-${index + 1}.jpg`, "image/jpeg"),
              settings,
              isCurrent,
            ),
          );
        } catch (reason) {
          failures.push(reason instanceof Error ? reason.message : "画像をアップロードできませんでした");
        }
      }
      if (uploaded.length === 0) {
        if (isCurrent()) throw new Error(failures.at(-1) ?? "画像をアップロードできませんでした");
        return;
      }

      const historySaved = await publish(uploaded);
      if (assets.length === 1) {
        show(singleUploadMessage(uploaded[0], historySaved, "アップロードしました"));
        return;
      }
      const details = [`${uploaded.length}/${assets.length}件をアップロードしました`];
      if (failures.length > 0) details.push(`${failures.length}件は失敗しました`);
      if (!historySaved) details.push("履歴を保存できませんでした");
      show({ text: details.join("。"), error: failures.length > 0 || !historySaved });
    });
  }

  /** 動画を1件選択し、対応サービスの上限と形式を検証してから送る。 */
  function selectAndUploadVideo() {
    return runUpload("video", "動画をアップロードできませんでした", async ({ isCurrent, show, publish }) => {
      Keyboard.dismiss();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["videos"],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 1,
        videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
      });
      if (result.canceled || !isCurrent()) return;
      if (result.assets.length !== 1) throw new Error("動画は1件だけ選択してください");
      show({ text: "動画をアップロード中" });
      const input = createUploadInput(result.assets[0], `video-${Date.now()}.mp4`, "video/mp4");
      const uploaded = await uploadVideo(input, settings, isCurrent);
      const historySaved = await publish([uploaded]);
      show(
        singleUploadMessage(
          uploaded,
          historySaved,
          "動画をアップロードしました",
          "動画をアップロードしましたが、履歴を保存できませんでした",
        ),
      );
    });
  }

  /** 画像貼り付けの一時ファイルは、送信を受け付けなかった場合も削除する。 */
  function uploadPastedImage(input: UploadImageInput) {
    return runUpload(
      "image",
      "貼り付けた画像をアップロードできませんでした",
      async ({ isCurrent, show, publish }) => {
        show({ text: "貼り付けた画像をアップロード中" });
        const uploaded = await uploadImage(input, settings, isCurrent);
        const historySaved = await publish([uploaded]);
        show(singleUploadMessage(uploaded, historySaved, "貼り付けた画像をアップロードしました"));
      },
      () => FileSystem.deleteAsync(input.uri, { idempotent: true }).catch(() => undefined),
    );
  }

  /** 履歴で選択したURLを現在の本文に挿入する。 */
  function insertHistoryUrl(url: string) {
    if (scopeRef.current?.formKey !== formKey) return;
    onInsertUrls([url]);
    setMessage({ text: "履歴のURLを追加しました" });
  }

  return { uploading, message, selectAndUpload, selectAndUploadVideo, uploadPastedImage, insertHistoryUrl };
}
