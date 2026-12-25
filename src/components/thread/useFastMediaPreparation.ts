import { useEffect, useState } from "react";
import { createFastMediaPreparation } from "@/functions/thread/fastMediaPreparation";

/** 高速移動で通過する動画フレーム生成とアルバム解決を待たせ、画面破棄時に待機タイマーを回収する。 */
export function useFastMediaPreparation(setDeferred: (value: boolean) => void) {
  const [scheduler] = useState(() =>
    createFastMediaPreparation({ schedule: setTimeout, cancel: clearTimeout, commit: setDeferred }),
  );
  useEffect(() => () => scheduler.cancel(), [scheduler]);
  return scheduler.observe;
}
