/** 投稿結果のURLを本文と共通の規則で区切り、元の日本語・絵文字を保持して表示する。 */
import type { ReactNode } from "react";
import { StyleSheet, Text } from "react-native";
import { LINK_COLORS } from "@/constants/theme";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { matchHttpUrls, normalizeIncompleteHttpUrl } from "@/functions/url/httpUrl";

/** Text内の案内にURLリンクを挿入し、遷移時だけ省略スキームを補う。 */
export function PostMessageText({ message, isDark = false }: { message: string; isDark?: boolean }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of matchHttpUrls(message)) {
    const url = match[0];
    if (match.index > cursor) parts.push(message.slice(cursor, match.index));
    parts.push(
      <Text
        accessibilityRole="link"
        key={`${url}-${match.index}`}
        onPress={() => void openExternalUrl(normalizeIncompleteHttpUrl(url))}
        style={[styles.link, isDark && styles.linkDark]}
      >
        {url}
      </Text>,
    );
    cursor = match.index + url.length;
  }
  if (cursor < message.length) parts.push(message.slice(cursor));
  return <Text>{parts}</Text>;
}
const styles = StyleSheet.create({
  link: { color: "#2563eb", textDecorationLine: "underline" },
  linkDark: { color: LINK_COLORS.dark },
});
