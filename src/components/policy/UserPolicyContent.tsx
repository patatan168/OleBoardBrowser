import { StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

type PolicySection = {
  title: string;
  paragraphs: readonly string[];
};

const POLICY_SECTIONS: readonly PolicySection[] = [
  {
    title: "利用上の責任",
    paragraphs: [
      "このアプリは外部掲示板を閲覧・投稿するためのクライアントです。投稿は各掲示板へ直接送信され、各掲示板の利用規約と削除・通報手続きが適用されます。",
      "違法行為、脅迫・嫌がらせ、差別や憎悪をあおる内容、個人情報の無断掲載、スパム、権利侵害、同意のない性的内容を投稿・アップロードしないでください。児童の性的搾取・虐待に関する内容は厳禁です。",
    ],
  },
  {
    title: "不適切な投稿を見つけた場合",
    paragraphs: [
      "アプリのNG設定で本文・名前・識別子などを端末内で非表示にできます。投稿自体の削除依頼は対象掲示板の窓口を利用してください。子どもの安全に関する問題は、メニューの「利用ルール・データ・報告」内にある「子どもの安全基準・報告」からアプリ運営者に報告できます。",
      "生命や身体への差し迫った危険、犯罪、児童の安全に関する内容は、掲示板への申告だけでなく警察など適切な機関へ連絡してください。",
    ],
  },
  {
    title: "成人向け掲示板",
    paragraphs: [
      "18歳未満の方は成人向け掲示板へアクセスしたり、その内容を投稿・アップロードしたりしないでください。表示先の内容と年齢条件は各掲示板が定めます。",
    ],
  },
  {
    title: "データの取扱い",
    paragraphs: [
      "名前・メール欄・本文は投稿先掲示板へ送信されます。選択した画像・動画は、設定した外部アップロードサービスへ送信されます。送信先の規約とプライバシーポリシーも確認してください。",
      "通信先では、IPアドレスやアプリのUser-Agentに含まれるAndroidバージョン・端末モデルなどが処理される場合があります。",
      "投稿者情報、Cookie、アップロード履歴、書き込み履歴、レスメモ、NG設定などは主に端末内へ保存されます。認証Cookieなどの機密情報は端末の保護領域へ保存します。アプリ開発者が掲示板への投稿を受信・削除する仕組みはありません。",
    ],
  },
];

/** アプリ内で確認できる利用ルールとデータ取扱いの現行文面を表示する。 */
export function UserPolicyContent() {
  const { isDark } = useAppTheme();
  return (
    <View style={styles.content}>
      {POLICY_SECTIONS.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={[styles.title, isDark && styles.textDark]}>{section.title}</Text>
          {section.paragraphs.map((paragraph) => (
            <Text key={paragraph} style={[styles.paragraph, isDark && styles.secondaryTextDark]}>
              {paragraph}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20 },
  section: { gap: 8 },
  title: { color: "#0f172a", fontSize: 17, fontWeight: "700" },
  paragraph: { color: "#475569", fontSize: 14, lineHeight: 22 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
});
