/** キャッシュ削除の成否を種類ごとにまとめ、部分失敗を利用者へ通知する。 */
type CacheClearOperation = { label: string; run: () => Promise<unknown> | unknown };
type CacheClearFailure = Readonly<{ label: string; cause: unknown }>;

/** 削除後もディレクトリが残る場合は、voidを返すSDKでも成功扱いにしない。 */
export function clearCacheDirectory(directory: { readonly exists: boolean; delete(): void }, label: string) {
  if (!directory.exists) return;
  directory.delete();
  if (directory.exists) throw new Error(`${label}のディレクトリを削除できませんでした`);
}

/** 一括削除が完了しなかった種類と元の失敗理由を保持する。 */
export class MediaCacheClearError extends Error {
  constructor(readonly failures: readonly CacheClearFailure[]) {
    super(`一部のキャッシュを削除できませんでした: ${failures.map(({ label }) => label).join("・")}`);
    this.name = "MediaCacheClearError";
  }
}

/** 全処理を実行し、例外またはSDKのfalseがあれば、成功扱いにせずまとめて通知する。 */
export async function runCacheClearOperations(operations: readonly CacheClearOperation[]): Promise<void> {
  const results = await Promise.allSettled(
    operations.map(async ({ run }) => {
      if ((await run()) === false) throw new Error("キャッシュ削除APIが失敗を返しました");
    }),
  );
  const failures: CacheClearFailure[] = [];
  results.forEach((result, index) => {
    if (result.status === "rejected") failures.push({ label: operations[index].label, cause: result.reason });
  });
  if (failures.length) throw new MediaCacheClearError(failures);
}

/** 再生中の制約を共通の案内へ変換し、それ以外は削除処理の説明を表示する。 */
export function getMediaCacheErrorMessage(reason: unknown, fallback = "キャッシュ操作に失敗しました") {
  if (reason instanceof Error && /active players/i.test(reason.message)) {
    return "動画の再生・サムネイル生成が終わってから、もう一度お試しください。";
  }
  return reason instanceof Error ? reason.message : fallback;
}
