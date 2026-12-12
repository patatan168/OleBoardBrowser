/** Androidの戻る操作を現在の画面の優先順で処理する。 */

import type { Dispatch, SetStateAction } from "react";
import { useEffect } from "react";
import { BackHandler, Platform } from "react-native";
import type { NextThreadSearchTarget, OpenedThread } from "@/components/home/homeScreenTypes";
import type { ThreadActionTarget } from "@/components/thread/ThreadListActionMenu";
import type { Board } from "@/functions/board/fetchBoards";
import type { BbsSource } from "@/functions/source/sourceStorage";

type Dependencies = {
  managerVisible: boolean;
  sources: BbsSource[];
  setManagerVisible: Dispatch<SetStateAction<boolean>>;
  ngManagerVisible: boolean;
  closeNgSettings: () => void;
  aliasManagerVisible: boolean;
  closeAliasSettings: () => void;
  disclaimerMenuVisible: boolean;
  setDisclaimerMenuVisible: Dispatch<SetStateAction<boolean>>;
  licenseMenuVisible: boolean;
  setLicenseMenuVisible: Dispatch<SetStateAction<boolean>>;
  userPolicyMenuVisible: boolean;
  setUserPolicyMenuVisible: Dispatch<SetStateAction<boolean>>;
  boardActionTarget: Board | null;
  setBoardActionTarget: Dispatch<SetStateAction<Board | null>>;
  threadActionTarget: ThreadActionTarget | null;
  threadActionBusy: boolean;
  setThreadActionTarget: Dispatch<SetStateAction<ThreadActionTarget | null>>;
  nextThreadSearchTarget: NextThreadSearchTarget | null;
  setNextThreadSearchTarget: Dispatch<SetStateAction<NextThreadSearchTarget | null>>;
  uploadHistoryVisible: boolean;
  setUploadHistoryVisible: Dispatch<SetStateAction<boolean>>;
  memoPadVisible: boolean;
  setMemoPadVisible: Dispatch<SetStateAction<boolean>>;
  archiveVisible: boolean;
  setArchiveVisible: Dispatch<SetStateAction<boolean>>;
  boardResponseSearchVisible: boolean;
  setBoardResponseSearchVisible: Dispatch<SetStateAction<boolean>>;
  boardScreenActionMenuVisible: boolean;
  setBoardScreenActionMenuVisible: Dispatch<SetStateAction<boolean>>;
  menuVisible: boolean;
  setMenuVisible: Dispatch<SetStateAction<boolean>>;
  composerVisible: boolean;
  setComposerVisible: Dispatch<SetStateAction<boolean>>;
  searchVisible: boolean;
  setSearchVisible: Dispatch<SetStateAction<boolean>>;
  setQuery: Dispatch<SetStateAction<string>>;
  historySelectionMode: boolean;
  cancelHistorySelection: () => void;
  thread: OpenedThread | null;
  board: Board | null;
  showBoardList: () => void;
};
/** Androidの戻る操作を現在の画面の優先順で処理する。 */
export function useHomeBackHandler({
  managerVisible,
  sources,
  setManagerVisible,
  ngManagerVisible,
  closeNgSettings,
  aliasManagerVisible,
  closeAliasSettings,
  disclaimerMenuVisible,
  setDisclaimerMenuVisible,
  licenseMenuVisible,
  setLicenseMenuVisible,
  userPolicyMenuVisible,
  setUserPolicyMenuVisible,
  boardActionTarget,
  setBoardActionTarget,
  threadActionTarget,
  threadActionBusy,
  setThreadActionTarget,
  nextThreadSearchTarget,
  setNextThreadSearchTarget,
  uploadHistoryVisible,
  setUploadHistoryVisible,
  memoPadVisible,
  setMemoPadVisible,
  archiveVisible,
  setArchiveVisible,
  boardResponseSearchVisible,
  setBoardResponseSearchVisible,
  boardScreenActionMenuVisible,
  setBoardScreenActionMenuVisible,
  menuVisible,
  setMenuVisible,
  composerVisible,
  setComposerVisible,
  searchVisible,
  setSearchVisible,
  setQuery,
  historySelectionMode,
  cancelHistorySelection,
  thread,
  board,
  showBoardList,
}: Dependencies) {
  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (managerVisible) {
        if (sources.length === 0) return true;
        setManagerVisible(false);
        return true;
      }
      if (ngManagerVisible) {
        closeNgSettings();
        return true;
      }
      if (aliasManagerVisible) {
        closeAliasSettings();
        return true;
      }
      if (disclaimerMenuVisible) {
        setDisclaimerMenuVisible(false);
        return true;
      }
      if (licenseMenuVisible) {
        setLicenseMenuVisible(false);
        return true;
      }
      if (userPolicyMenuVisible) {
        setUserPolicyMenuVisible(false);
        return true;
      }
      if (boardActionTarget) {
        setBoardActionTarget(null);
        return true;
      }
      if (threadActionTarget) {
        if (!threadActionBusy) setThreadActionTarget(null);
        return true;
      }
      if (nextThreadSearchTarget) {
        setNextThreadSearchTarget(null);
        return true;
      }
      if (uploadHistoryVisible) {
        setUploadHistoryVisible(false);
        return true;
      }
      if (memoPadVisible) {
        setMemoPadVisible(false);
        return true;
      }
      if (archiveVisible) {
        setArchiveVisible(false);
        return true;
      }
      if (boardResponseSearchVisible) {
        setBoardResponseSearchVisible(false);
        return true;
      }
      if (boardScreenActionMenuVisible) {
        setBoardScreenActionMenuVisible(false);
        return true;
      }
      if (menuVisible) {
        setMenuVisible(false);
        return true;
      }
      // スレッド表示中の戻る操作は、検索や投稿欄を知るスレッド側に渡す。
      if (thread) return false;
      if (composerVisible) {
        setComposerVisible(false);
        return true;
      }
      if (searchVisible) {
        setSearchVisible(false);
        setQuery("");
        return true;
      }
      if (historySelectionMode) {
        cancelHistorySelection();
        return true;
      }
      if (board) {
        showBoardList();
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [
    board,
    archiveVisible,
    boardResponseSearchVisible,
    boardScreenActionMenuVisible,
    cancelHistorySelection,
    boardActionTarget,
    aliasManagerVisible,
    closeAliasSettings,
    closeNgSettings,
    composerVisible,
    disclaimerMenuVisible,
    licenseMenuVisible,
    userPolicyMenuVisible,
    managerVisible,
    memoPadVisible,
    menuVisible,
    ngManagerVisible,
    nextThreadSearchTarget,
    historySelectionMode,
    searchVisible,
    showBoardList,
    sources.length,
    threadActionBusy,
    threadActionTarget,
    thread,
    uploadHistoryVisible,
    setMemoPadVisible,
    setManagerVisible,
    setMenuVisible,
    setUserPolicyMenuVisible,
    setLicenseMenuVisible,
    setBoardResponseSearchVisible,
    setUploadHistoryVisible,
    setDisclaimerMenuVisible,
    setBoardScreenActionMenuVisible,
    setArchiveVisible,
    setSearchVisible,
    setComposerVisible,
    setThreadActionTarget,
    setQuery,
    setNextThreadSearchTarget,
    setBoardActionTarget,
  ]);
}
