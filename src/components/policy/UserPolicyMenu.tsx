/** 利用ルールとデータの取扱いをサイドメニューから表示する。 */
import { ScrollView, StyleSheet, Text } from "react-native";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { UserPolicyContent } from "@/components/policy/UserPolicyContent";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * 利用ルールとデータの取扱いをサイドメニューから全画面表示する。
 * @param props 表示状態と終了処理。
 * @returns 利用ルール・データ画面。
 */
export function UserPolicyMenu({ visible, onClose }: Props) {
  const { isDark } = useAppTheme();

  return (
    <FullScreenModal
      visible={visible}
      title="利用ルール・データ"
      closeLabel="利用ルール・データを閉じる"
      onClose={onClose}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.notice, isDark && styles.noticeDark]}>
          投稿または外部サービスへのアップロードを初めて行う前に、この内容への同意を求めます。
        </Text>
        <UserPolicyContent />
      </ScrollView>
    </FullScreenModal>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 48, gap: 20 },
  notice: { color: "#1e3a8a", backgroundColor: "#dbeafe", borderRadius: 10, padding: 12, lineHeight: 20 },
  noticeDark: { color: "#bfdbfe", backgroundColor: "#172554" },
});
