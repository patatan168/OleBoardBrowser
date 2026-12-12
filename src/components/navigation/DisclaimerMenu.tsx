/** アプリの免責事項を全画面で表示する。 */
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * 本アプリを利用する際の免責事項を全画面で表示する。
 * @param props 表示状態と終了処理。
 * @returns 免責事項メニュー。
 */
export function DisclaimerMenu({ visible, onClose }: Props) {
  const { isDark } = useAppTheme();

  return (
    <FullScreenModal visible={visible} title="免責事項" closeLabel="免責事項を閉じる" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.notice, isDark && styles.noticeDark]}>
          <Text style={[styles.noticeTitle, isDark && styles.noticeTitleDark]}>ご利用前にご確認ください</Text>
          <Text selectable style={[styles.lead, isDark && styles.primaryTextDark]}>
            本アプリは、利用者ご自身の判断と責任においてご利用ください。
          </Text>
        </View>

        <Text style={[styles.sectionTitle, isDark && styles.primaryTextDark]}>損害に関する免責</Text>
        <Text selectable style={[styles.body, isDark && styles.secondaryTextDark]}>
          本アプリの利用、または本アプリを利用できなかったことによって生じたいかなる損害についても、法令上認められる範囲で、開発者は一切の責任を負いません。
        </Text>
        <Text selectable style={[styles.body, isDark && styles.secondaryTextDark]}>
          これには、データの消失・破損、端末の不具合、通信料金、投稿や閲覧に伴うトラブル、その他の直接的または間接的な損害を含みます。
        </Text>

        <Text style={[styles.sectionTitle, styles.nextSection, isDark && styles.primaryTextDark]}>
          情報とサービスについて
        </Text>
        <Text selectable style={[styles.body, isDark && styles.secondaryTextDark]}>
          本アプリで表示される情報の正確性、完全性、安全性、および継続的な利用を保証するものではありません。掲示板など外部サービスの内容や運営について、本アプリの開発者は関与せず、責任を負いません。
        </Text>

        <Text style={[styles.sectionTitle, styles.nextSection, isDark && styles.primaryTextDark]}>仕様の変更</Text>
        <Text selectable style={[styles.body, isDark && styles.secondaryTextDark]}>
          本アプリの機能や提供内容は、予告なく変更または終了する場合があります。
        </Text>
      </ScrollView>
    </FullScreenModal>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  notice: {
    padding: 16,
    borderWidth: 1,
    borderColor: "#f59e0b",
    borderRadius: 14,
    backgroundColor: "#fffbeb",
  },
  noticeDark: { borderColor: "#a16207", backgroundColor: "#2a2113" },
  noticeTitle: { color: "#92400e", fontSize: 16, fontWeight: "700" },
  noticeTitleDark: { color: "#fcd34d" },
  lead: { marginTop: 8, color: "#0f172a", fontSize: 14, lineHeight: 22 },
  sectionTitle: { marginTop: 24, color: "#0f172a", fontSize: 17, fontWeight: "700" },
  nextSection: { marginTop: 28 },
  body: { marginTop: 8, color: "#475569", fontSize: 14, lineHeight: 23 },
  primaryTextDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
});
