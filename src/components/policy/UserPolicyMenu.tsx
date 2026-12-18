/** 利用ルールとデータの取扱いをサイドメニューから表示する。 */
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { POLICY_PAGES, PolicyPageView } from "@/components/policy/PolicyPageView";
import { UserPolicyContent } from "@/components/policy/UserPolicyContent";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

import { LINK_COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * 利用ルールとデータの取扱いをサイドメニューから全画面表示する。
 * @param props 表示状態と終了処理。
 * @returns 利用ルール・データ・報告画面。
 */
export function UserPolicyMenu({ visible, onClose }: Props) {
  const { isDark } = useAppTheme();

  const [showReport, setShowReport] = useState(false);
  useEffect(() => {
    if (!visible) setShowReport(false);
  }, [visible]);

  return (
    <FullScreenModal
      visible={visible}
      title={showReport ? POLICY_PAGES.childSafety.title : "利用ルール・データ・報告"}
      closeLabel={showReport ? "利用ルール・データ・報告に戻る" : "利用ルール・データ・報告を閉じる"}
      onClose={showReport ? () => setShowReport(false) : onClose}
    >
      {showReport ? (
        <PolicyPageView page={POLICY_PAGES.childSafety} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.notice, isDark && styles.noticeDark]}>
            投稿または外部サービスへのアップロードを初めて行う前に、この内容への同意を求めます。
          </Text>
          <Pressable accessibilityRole="button" onPress={() => setShowReport(true)} style={styles.reportButton}>
            <Text style={[styles.reportLink, isDark && styles.reportLinkDark]}>
              {POLICY_PAGES.childSafety.title}　›
            </Text>
          </Pressable>
          <UserPolicyContent />
        </ScrollView>
      )}
    </FullScreenModal>
  );
}

const styles = StyleSheet.create({
  reportButton: { minHeight: 44, justifyContent: "center" },
  reportLink: { color: LINK_COLORS.light, fontSize: 16, fontWeight: "600" },
  reportLinkDark: { color: LINK_COLORS.dark },
  content: { padding: 20, paddingBottom: 48, gap: 20 },
  notice: { color: "#1e3a8a", backgroundColor: "#dbeafe", borderRadius: 10, padding: 12, lineHeight: 20 },
  noticeDark: { color: "#bfdbfe", backgroundColor: "#172554" },
});
