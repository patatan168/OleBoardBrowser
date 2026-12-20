/** DAT読込・初回表示・取得通知を画面インスタンス内で所有する。 */
import { useRef, useState } from "react";
import type { View } from "react-native";
import type { InitialThreadLoadResolution } from "./threadLoadTypes";

/** DAT読込・初回表示・取得通知を初期化し、再描画間で同じrefを保持する。 */
export function useThreadLoadState() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorSummary, setErrorSummary] = useState<string | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<{ id: number; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [initialThreadLoadResolution, setInitialThreadLoadResolution] = useState<InitialThreadLoadResolution | null>(
    null,
  );
  const [initialRenderReady, setInitialRenderReady] = useState(false);
  const [initialScrollbarPositionReady, setInitialScrollbarPositionReady] = useState(false);
  const initialRenderOverlayRef = useRef<React.ComponentRef<typeof View>>(null);
  const initialContentVisibleUrlRef = useRef<string | null>(null);
  const initialThreadLoadResolvedRef = useRef(false);
  const initialThreadScopeUrlRef = useRef<string | null>(null);
  const loadRequestRef = useRef(0);
  const loadAbortControllerRef = useRef<AbortController | null>(null);
  const displayedDatSourceRef = useRef<{ byteLength: number; url: string } | null>(null);
  const refreshNoticeIdRef = useRef(0);
  const refreshingRef = useRef(false);
  return {
    loading,
    setLoading,
    error,
    setError,
    errorSummary,
    setErrorSummary,
    refreshNotice,
    setRefreshNotice,
    refreshing,
    setRefreshing,
    initialThreadLoadResolution,
    setInitialThreadLoadResolution,
    initialRenderReady,
    setInitialRenderReady,
    initialScrollbarPositionReady,
    setInitialScrollbarPositionReady,
    initialRenderOverlayRef,
    initialContentVisibleUrlRef,
    initialThreadLoadResolvedRef,
    initialThreadScopeUrlRef,
    loadRequestRef,
    loadAbortControllerRef,
    displayedDatSourceRef,
    refreshNoticeIdRef,
    refreshingRef,
  };
}
