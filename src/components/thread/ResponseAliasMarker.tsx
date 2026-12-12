/** 名前マーカーと後続の空白を、継承可能なインラインテキストとして表示する。 */
import { StyleSheet, Text } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

/** 名前付けルールで解決した表示名を、元の名前より前へマーカー風に表示する。 */
export function ResponseAliasMarker({ name }: { name: string }) {
  const { isDark } = useAppTheme();
  return (
    <Text>
      <Text style={[styles.marker, isDark && styles.markerDark]}>{`［${name}］`}</Text>{" "}
    </Text>
  );
}

const styles = StyleSheet.create({
  marker: { color: "#713f12", backgroundColor: "#fef08a", fontWeight: "800" },
  markerDark: { color: "#fef9c3", backgroundColor: "#854d0e" },
});
