/** ホーム画面から開く設定・補助モーダルの表示状態と開閉操作を管理する。 */
import { useCallback, useState } from "react";
import type { NgRuleSeed } from "@/functions/ng/ngRules";
import type { ResponseAliasSeed } from "@/functions/thread/responseAliasStorage";

/** メニューを閉じて補助画面を開き、NG・名付けの初期値をその画面の寿命に合わせて管理する。 */
export function useHomeDialogs() {
  const [managerVisible, setManagerVisible] = useState(false);
  const [managerInitialSection, setManagerInitialSection] = useState<"identities" | "developer" | "wordMarkers" | null>(
    null,
  );
  const [ngManagerVisible, setNgManagerVisible] = useState(false);
  const [ngRuleSeed, setNgRuleSeed] = useState<NgRuleSeed | null>(null);
  const [aliasManagerVisible, setAliasManagerVisible] = useState(false);
  const [responseAliasSeed, setResponseAliasSeed] = useState<ResponseAliasSeed | null>(null);
  const [memoPadVisible, setMemoPadVisible] = useState(false);
  const [uploadHistoryVisible, setUploadHistoryVisible] = useState(false);
  const [archiveVisible, setArchiveVisible] = useState(false);
  const [boardResponseSearchVisible, setBoardResponseSearchVisible] = useState(false);
  const [boardScreenActionMenuVisible, setBoardScreenActionMenuVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [disclaimerMenuVisible, setDisclaimerMenuVisible] = useState(false);
  const [licenseMenuVisible, setLicenseMenuVisible] = useState(false);
  const [userPolicyMenuVisible, setUserPolicyMenuVisible] = useState(false);

  /** メニューを閉じ、指定した設定項目を開く。null は設定のトップを開く。 */
  const openSettingsSection = (section: typeof managerInitialSection) => {
    setMenuVisible(false);
    setManagerInitialSection(section);
    setManagerVisible(true);
  };

  /** ハンバーガーメニューを閉じ、保存したレスメモを開く。 */
  const openMemoPad = () => {
    setMenuVisible(false);
    setMemoPadVisible(true);
  };

  /** ハンバーガーメニューを閉じ、独立したアップロード履歴画面を開く。 */
  const openUploadHistory = () => {
    setMenuVisible(false);
    setUploadHistoryVisible(true);
  };

  /** ハンバーガーメニューを閉じ、アプリと第三者ソフトウェアのライセンスを開く。 */
  const openLicenses = () => {
    setMenuVisible(false);
    setLicenseMenuVisible(true);
  };

  /** ハンバーガーメニューを閉じ、利用ルールとデータの取扱いを開く。 */
  const openUserPolicy = () => {
    setMenuVisible(false);
    setUserPolicyMenuVisible(true);
  };

  /** ハンバーガーメニューを閉じ、免責事項を開く。 */
  const openDisclaimer = () => {
    setMenuVisible(false);
    setDisclaimerMenuVisible(true);
  };

  /** NG設定を開く。メニューからは空、レスからはその内容を初期値にする。 */
  const openNgSettingsWithSeed = (seed: NgRuleSeed | null) => {
    setMenuVisible(false);
    setNgRuleSeed(seed);
    setNgManagerVisible(true);
  };

  /** 名前付け設定を開く。メニューからは空、レスからはその内容を初期値にする。 */
  const openAliasSettingsWithSeed = (seed: ResponseAliasSeed | null) => {
    setMenuVisible(false);
    setResponseAliasSeed(seed);
    setAliasManagerVisible(true);
  };

  /** NG設定画面を閉じ、長押しレスの一時情報を破棄する。 */
  const closeNgSettings = useCallback(() => {
    setNgManagerVisible(false);
    setNgRuleSeed(null);
  }, []);

  /** 名前付け設定画面を閉じ、長押しレスの一時情報を破棄する。 */
  const closeAliasSettings = useCallback(() => {
    setAliasManagerVisible(false);
    setResponseAliasSeed(null);
  }, []);

  /** ハンバーガーメニューを閉じて独立したDATアーカイブ画面を開く。 */
  const openArchives = () => {
    setMenuVisible(false);
    setArchiveVisible(true);
  };

  return {
    managerVisible,
    setManagerVisible,
    managerInitialSection,
    setManagerInitialSection,
    ngManagerVisible,
    setNgManagerVisible,
    ngRuleSeed,
    setNgRuleSeed,
    aliasManagerVisible,
    responseAliasSeed,
    memoPadVisible,
    setMemoPadVisible,
    uploadHistoryVisible,
    setUploadHistoryVisible,
    archiveVisible,
    setArchiveVisible,
    boardResponseSearchVisible,
    setBoardResponseSearchVisible,
    boardScreenActionMenuVisible,
    setBoardScreenActionMenuVisible,
    menuVisible,
    setMenuVisible,
    disclaimerMenuVisible,
    setDisclaimerMenuVisible,
    licenseMenuVisible,
    setLicenseMenuVisible,
    userPolicyMenuVisible,
    setUserPolicyMenuVisible,
    openSettings: () => openSettingsSection(null),
    openBoardSettings: () => openSettingsSection("identities"),
    openWordMarkerSettings: () => openSettingsSection("wordMarkers"),
    openNgSettings: () => openNgSettingsWithSeed(null),
    openAliasSettings: () => openAliasSettingsWithSeed(null),
    openMemoPad,
    openUploadHistory,
    openLicenses,
    openUserPolicy,
    openDisclaimer,
    openNgSettingsForResponse: openNgSettingsWithSeed,
    openAliasSettingsForResponse: openAliasSettingsWithSeed,
    closeNgSettings,
    closeAliasSettings,
    openArchives,
  };
}
