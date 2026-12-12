import { useEffect, useState } from "react";
import { createFastMediaPreparation } from "@/functions/thread/fastMediaPreparation";

/** 高速移動で通過する画像処理を待たせ、画面破棄時に待機タイマーを回収する。 */
export function useFastMediaPreparation() {
  const [deferred, setDeferred] = useState(false);
  const [scheduler] = useState(() =>
    createFastMediaPreparation({ schedule: setTimeout, cancel: clearTimeout, commit: setDeferred }),
  );
  useEffect(() => () => scheduler.cancel(), [scheduler]);
  return { deferred, observe: scheduler.observe };
}
