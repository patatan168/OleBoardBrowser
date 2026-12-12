import { StyleSheet, Text } from "react-native";
import { SearchHighlightedText } from "@/components/common/SearchHighlightedText";

type Props = {
  value: string;
  isDark: boolean;
  fontSize?: number;
  query?: string;
  backgroundColor?: string;
  orMode?: boolean;
  regexMode?: boolean;
};

/** 5chの警備員レベルや状態を、表示名と区別できる小さなバッジとして表示する。 */
export function DonguriBadge({
  value,
  isDark,
  fontSize,
  query = "",
  backgroundColor = "#fde68a",
  orMode = false,
  regexMode = false,
}: Props) {
  if (!value) return null;
  return (
    <Text style={[styles.badge, fontSize !== undefined && { fontSize }, isDark && styles.badgeDark]}>
      <SearchHighlightedText
        text={value}
        query={query}
        backgroundColor={backgroundColor}
        orMode={orMode}
        regexMode={regexMode}
      />
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: "#dcfce7",
    borderRadius: 4,
    color: "#166534",
    fontSize: 11,
    fontWeight: "600",
    overflow: "hidden",
    paddingHorizontal: 4,
  },
  badgeDark: {
    backgroundColor: "rgba(22, 101, 52, 0.48)",
    color: "#bbf7d0",
  },
});
