/** 保存済み閲覧位置・保存待ち・既読境界を画面インスタンス内で所有する。 */
import { useRef, useState } from "react";
import type { InitialListPosition, PendingReadPosition, StoredReadPosition } from "./threadReadRestore";

/** 保存済み閲覧位置・保存待ち・既読境界を初期化し、再描画間で同じrefを保持する。 */
export function useThreadReadPositionState() {
  const [storedReadPosition, setStoredReadPosition] = useState<StoredReadPosition | null>(null);
  const storedReadPositionRef = useRef<StoredReadPosition | null>(null);
  const [refreshedReadBoundaryResponseNumber, setRefreshedReadBoundaryResponseNumber] = useState<number | null>(null);
  const [initialListPosition, setInitialListPosition] = useState<InitialListPosition | null>(null);
  const restoreCompletedRef = useRef(false);
  const pendingReadPositionRef = useRef<PendingReadPosition | null>(null);
  const readMarkerResponseNumberRef = useRef<number | null>(null);
  const readBoundaryResponseNumberRef = useRef<number | null>(null);
  const readBoundaryMarkerLayoutRef = useRef<{ url: string; responseNumber: number; height: number } | null>(null);
  return {
    storedReadPosition,
    setStoredReadPosition,
    storedReadPositionRef,
    refreshedReadBoundaryResponseNumber,
    setRefreshedReadBoundaryResponseNumber,
    initialListPosition,
    setInitialListPosition,
    restoreCompletedRef,
    pendingReadPositionRef,
    readMarkerResponseNumberRef,
    readBoundaryResponseNumberRef,
    readBoundaryMarkerLayoutRef,
  };
}
