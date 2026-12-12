/** 一覧とスレッドに共通のメニューと補助ダイアログを描画する。 */
import type { ComponentProps } from "react";
import { ResponseMemoModal } from "@/components/memo/ResponseMemoModal";
import { DisclaimerMenu } from "@/components/navigation/DisclaimerMenu";
import { HamburgerMenu } from "@/components/navigation/HamburgerMenu";
import { LicenseMenu } from "@/components/navigation/LicenseMenu";
import { UserPolicyMenu } from "@/components/policy/UserPolicyMenu";
import { UploadHistoryModal } from "@/components/post/UploadHistoryModal";
import { ArchiveManagerModal } from "@/components/thread/ArchiveManagerModal";
import type { useHomeDialogs } from "./useHomeDialogs";

type HomeCommonDialogsProps = {
  active: boolean;
  dialogs: Pick<
    ReturnType<typeof useHomeDialogs>,
    | "menuVisible"
    | "setMenuVisible"
    | "openSettings"
    | "openWordMarkerSettings"
    | "openNgSettings"
    | "openAliasSettings"
    | "openMemoPad"
    | "openUploadHistory"
    | "openArchives"
    | "openDisclaimer"
    | "openLicenses"
    | "openUserPolicy"
    | "memoPadVisible"
    | "setMemoPadVisible"
    | "uploadHistoryVisible"
    | "setUploadHistoryVisible"
    | "archiveVisible"
    | "setArchiveVisible"
    | "disclaimerMenuVisible"
    | "setDisclaimerMenuVisible"
    | "licenseMenuVisible"
    | "setLicenseMenuVisible"
    | "userPolicyMenuVisible"
    | "setUserPolicyMenuVisible"
  >;
  uploadSettings: ComponentProps<typeof UploadHistoryModal>["settings"];
  mediaSettings: ComponentProps<typeof UploadHistoryModal>["mediaSettings"];
  onOpenArchivedThread: ComponentProps<typeof ArchiveManagerModal>["onOpenThread"];
};

/**
 * 一覧とスレッドの表示層へ共通ダイアログを配置する。
 * @param props 開閉状態、操作とダイアログへ渡す設定。
 * @remarks 前面にいる層だけダイアログを表示する。背面では各ダイアログの表示を閉じる。
 */
export function HomeCommonDialogs({
  active,
  dialogs,
  uploadSettings,
  mediaSettings,
  onOpenArchivedThread,
}: HomeCommonDialogsProps) {
  const {
    menuVisible,
    setMenuVisible,
    openSettings,
    openWordMarkerSettings,
    openNgSettings,
    openAliasSettings,
    openMemoPad,
    openUploadHistory,
    openArchives,
    openDisclaimer,
    openLicenses,
    openUserPolicy,
    memoPadVisible,
    setMemoPadVisible,
    uploadHistoryVisible,
    setUploadHistoryVisible,
    archiveVisible,
    setArchiveVisible,
    disclaimerMenuVisible,
    setDisclaimerMenuVisible,
    licenseMenuVisible,
    setLicenseMenuVisible,
    userPolicyMenuVisible,
    setUserPolicyMenuVisible,
  } = dialogs;
  return (
    <>
      <HamburgerMenu
        visible={active && menuVisible}
        onClose={() => setMenuVisible(false)}
        onOpenSettings={openSettings}
        onOpenWordMarkerSettings={openWordMarkerSettings}
        onOpenNgSettings={openNgSettings}
        onOpenAliasSettings={openAliasSettings}
        onOpenMemoPad={openMemoPad}
        onOpenUploadHistory={openUploadHistory}
        onOpenArchives={openArchives}
        onOpenDisclaimer={openDisclaimer}
        onOpenLicenses={openLicenses}
        onOpenUserPolicy={openUserPolicy}
      />
      <ResponseMemoModal visible={active && memoPadVisible} onClose={() => setMemoPadVisible(false)} />
      <UploadHistoryModal
        visible={active && uploadHistoryVisible}
        settings={uploadSettings}
        mediaSettings={mediaSettings}
        onClose={() => setUploadHistoryVisible(false)}
      />
      <ArchiveManagerModal
        visible={active && archiveVisible}
        onClose={() => setArchiveVisible(false)}
        onOpenThread={onOpenArchivedThread}
      />
      <DisclaimerMenu visible={active && disclaimerMenuVisible} onClose={() => setDisclaimerMenuVisible(false)} />
      <LicenseMenu visible={active && licenseMenuVisible} onClose={() => setLicenseMenuVisible(false)} />
      <UserPolicyMenu visible={active && userPolicyMenuVisible} onClose={() => setUserPolicyMenuVisible(false)} />
    </>
  );
}
