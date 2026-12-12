/** ポップアップ・投稿画面・レス操作メニューを画面インスタンス内で所有する。 */

import { useRef, useState } from "react";
import type { ResponseActionFlickGesture } from "@/functions/thread/responseActionFlick";
import type { LinkActionTarget, PopupState, ResponseActionTarget } from "./threadPopupState";

/** ポップアップ・投稿画面・レス操作メニューを初期化し、再描画間で同じrefを保持する。 */
export function useThreadOverlayState() {
  const [popupHistory, setPopupHistory] = useState<PopupState[]>([]);
  const popupState = popupHistory.at(-1) ?? null;
  const [composerVisible, setComposerVisible] = useState(false);
  const [composerMessageInsertion, setComposerMessageInsertion] = useState<{ id: number; text: string } | null>(null);
  const [nextThreadDraft, setNextThreadDraft] = useState<{
    id: number;
    subject: string;
    message: string;
  } | null>(null);
  const [responseActionTarget, setResponseActionTarget] = useState<ResponseActionTarget | null>(null);
  const [responseActionFlickGesture, setResponseActionFlickGesture] = useState<ResponseActionFlickGesture | null>(null);
  const responseActionFlickGestureRef = useRef<ResponseActionFlickGesture | null>(null);
  const responseActionFlickCommitIdRef = useRef(0);
  const [linkActionTarget, setLinkActionTarget] = useState<LinkActionTarget | null>(null);
  const composerInsertionIdRef = useRef(0);
  return {
    popupHistory,
    setPopupHistory,
    popupState,
    composerVisible,
    setComposerVisible,
    composerMessageInsertion,
    setComposerMessageInsertion,
    nextThreadDraft,
    setNextThreadDraft,
    responseActionTarget,
    setResponseActionTarget,
    responseActionFlickGesture,
    setResponseActionFlickGesture,
    responseActionFlickGestureRef,
    responseActionFlickCommitIdRef,
    linkActionTarget,
    setLinkActionTarget,
    composerInsertionIdRef,
  };
}
