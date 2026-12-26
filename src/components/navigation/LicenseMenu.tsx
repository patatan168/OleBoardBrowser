/** アプリの権利表示と、同梱するソフトウェアのライセンスを表示する。 */
import Constants from "expo-constants";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FullScreenModal } from "@/components/common/FullScreenModal";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { POLICY_PAGES, PolicyPageView } from "@/components/policy/PolicyPageView";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import type { ThirdPartyLicenseEntry } from "@/constants/thirdPartyLicenses";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { createSearchQueryMatcher } from "@/functions/common/searchQuery";

type Props = {
  visible: boolean;
  onClose: () => void;
};

type LicenseCatalog = typeof import("@/constants/thirdPartyLicenses");

const appLicense: ThirdPartyLicenseEntry = {
  name: "Ole Board Browser",
  version: Constants.expoConfig?.version ?? "不明",
  license: "GPL-3.0-only",
  repositoryUrl: "https://github.com/patatan168/OleBoardBrowser",
};

/** 外部リンクを開けなかった場合は、操作したリンクの直下にだけエラーを表示する。 */
function RepositoryLink({ entry }: { entry: ThirdPartyLicenseEntry }) {
  const { isDark } = useAppTheme();
  const [failed, setFailed] = useState(false);
  const isApp = entry === appLicense;
  const url = entry.repositoryUrl;
  if (!url) return null;

  return (
    <>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={isApp ? "GitHubでソースコードを見る" : "配布元ページを開く"}
        onPress={() => {
          setFailed(false);
          void openExternalUrl(url).catch(() => setFailed(true));
        }}
        style={({ pressed }) => [
          isApp ? styles.listBackButton : styles.repositoryButton,
          pressed && styles.linkPressed,
        ]}
      >
        {isApp ? (
          <Text style={[styles.listBackText, isDark && styles.linkTextDark]}>GitHubでソースコードを見る ↗</Text>
        ) : (
          <Text style={styles.repositoryText}>配布元ページを開く</Text>
        )}
      </Pressable>
      {failed ? (
        <Text accessibilityRole="alert" style={[styles.errorText, isDark && styles.errorTextDark]}>
          {isApp ? "GitHubを開けませんでした" : "配布元ページを開けませんでした"}
        </Text>
      ) : null}
    </>
  );
}

/** パッケージ名、バージョン、ライセンス名を検索用文字列へまとめる。 */
function getSearchText(item: ThirdPartyLicenseEntry) {
  return `${item.name} ${item.version} ${item.license}`.toLocaleLowerCase();
}

/**
 * アプリ本体の権利表示と、同梱する第三者ソフトウェアのライセンス一覧を表示する。
 * @param props 表示状態と終了処理。
 * @returns 全画面のライセンスメニュー。
 */
export function LicenseMenu({ visible, onClose }: Props) {
  const { isDark } = useAppTheme();
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOrMode, setSearchOrMode] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<ThirdPartyLicenseEntry | null>(null);
  const [catalog, setCatalog] = useState<LicenseCatalog | null>(null);
  const [catalogLoadError, setCatalogLoadError] = useState(false);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredEntries = useMemo(() => {
    const entries = catalog?.THIRD_PARTY_LICENSES ?? [];
    if (!normalizedQuery) return entries;
    const matches = createSearchQueryMatcher(query, searchOrMode);
    return entries.filter((item) => matches(getSearchText(item)));
  }, [catalog, normalizedQuery, query, searchOrMode]);
  const selectedLicenseText =
    selectedEntry === appLicense
      ? catalog?.APP_LICENSE_TEXT
      : selectedEntry?.licenseTextKey
        ? catalog?.THIRD_PARTY_LICENSE_TEXTS[selectedEntry.licenseTextKey]
        : undefined;

  useEffect(() => {
    if (!visible || catalog) return;
    let cancelled = false;
    setCatalogLoadError(false);
    import("@/constants/thirdPartyLicenses")
      .then((loadedCatalog) => {
        if (!cancelled) setCatalog(loadedCatalog);
      })
      .catch(() => {
        if (!cancelled) setCatalogLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [catalog, visible]);

  useEffect(() => {
    if (visible) return;
    setShowPrivacy(false);
    setQuery("");
    setSelectedEntry(null);
  }, [visible]);

  /** Androidの戻る操作では、詳細から一覧へ一段ずつ戻る。 */
  const handleRequestClose = () => {
    if (showPrivacy) {
      setShowPrivacy(false);
      return;
    }
    if (selectedEntry) {
      setSelectedEntry(null);
      return;
    }
    onClose();
  };

  return (
    <FullScreenModal
      visible={visible}
      title={showPrivacy ? POLICY_PAGES.privacy.title : (selectedEntry?.name ?? "ライセンス")}
      closeLabel={showPrivacy ? "ライセンス一覧へ戻る" : "ライセンスを閉じる"}
      onClose={showPrivacy ? handleRequestClose : onClose}
      onRequestClose={handleRequestClose}
      showClosePressedState={false}
    >
      {showPrivacy ? (
        <PolicyPageView page={POLICY_PAGES.privacy} />
      ) : selectedEntry ? (
        <ScrollView contentContainerStyle={styles.detailContent}>
          <Pressable accessibilityRole="button" onPress={handleRequestClose} style={styles.listBackButton}>
            <Text style={[styles.listBackText, isDark && styles.linkTextDark]}>‹ ライセンス一覧へ戻る</Text>
          </Pressable>
          <Text selectable style={[styles.packageName, isDark && styles.primaryTextDark]}>
            {selectedEntry.name}
          </Text>
          <Text selectable style={[styles.packageMeta, isDark && styles.secondaryTextDark]}>
            バージョン {selectedEntry.version}　{selectedEntry.license}
          </Text>
          {selectedEntry.repositoryUrl ? <RepositoryLink entry={selectedEntry} /> : null}
          <Text selectable style={[styles.licenseText, isDark && styles.primaryTextDark]}>
            {selectedLicenseText ??
              `パッケージの配布情報では「${selectedEntry.license}」とされています。同梱ファイル内に個別のライセンス本文がないため、詳細は配布元の情報をご確認ください。`}
          </Text>
        </ScrollView>
      ) : catalog ? (
        <FlatList
          data={filteredEntries}
          keyExtractor={(item) => `${item.name}@${item.version}`}
          initialNumToRender={18}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              <View style={[styles.appNotice, isDark && styles.appNoticeDark]}>
                <Text style={[styles.appName, isDark && styles.primaryTextDark]}>Ole Board Browser</Text>
                <Text style={[styles.appVersion, isDark && styles.secondaryTextDark]}>
                  バージョン {Constants.expoConfig?.version ?? "不明"}
                </Text>
                <Text style={[styles.licenseTitle, isDark && styles.primaryTextDark]}>
                  GNU General Public License 第3版（GPL-3.0-only）
                </Text>
                <Text style={[styles.noticeText, isDark && styles.secondaryTextDark]}>
                  アプリ本体はGPL第3版の条件に従って複製、改変、再配布できます。適用法令で認められる範囲で無保証です。
                </Text>
                <Text style={[styles.copyright, isDark && styles.secondaryTextDark]}>Copyright © 2026 patatan</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.listBackButton}
                  onPress={() => setSelectedEntry(appLicense)}
                >
                  <Text style={[styles.listBackText, isDark && styles.linkTextDark]}>GPL第3版の全文を読む</Text>
                </Pressable>
                <RepositoryLink entry={appLicense} />
                <Pressable
                  accessibilityRole="button"
                  style={styles.listBackButton}
                  onPress={() => setShowPrivacy(true)}
                >
                  <Text style={[styles.listBackText, isDark && styles.linkTextDark]}>{POLICY_PAGES.privacy.title}</Text>
                </Pressable>
              </View>
              <Text style={[styles.sectionTitle, isDark && styles.primaryTextDark]}>第三者ライセンス</Text>
              <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                本アプリの依存関係に含まれる第三者ソフトウェアです。各ソフトウェアには、アプリ本体とは別にそれぞれのライセンスが適用されます。
              </Text>
              <View style={styles.searchRow}>
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="ライブラリ名・ライセンスを検索"
                  placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  style={[styles.search, isDark && styles.searchDark]}
                />
                <SearchOrModeToggle enabled={searchOrMode} onChange={setSearchOrMode} />
              </View>
              <Text style={[styles.count, isDark && styles.secondaryTextDark]}>
                {filteredEntries.length.toLocaleString("ja-JP")}件
              </Text>
            </View>
          }
          ListEmptyComponent={
            <Text style={[styles.emptyText, isDark && styles.secondaryTextDark]}>一致するライブラリがありません。</Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.name} ${item.version}、${item.license}`}
              onPress={() => setSelectedEntry(item)}
              style={({ pressed }) => [
                styles.libraryRow,
                isDark && styles.libraryRowDark,
                pressed && styles.rowPressed,
                isDark && pressed && styles.rowPressedDark,
              ]}
            >
              <View style={styles.libraryCopy}>
                <Text numberOfLines={1} style={[styles.libraryName, isDark && styles.primaryTextDark]}>
                  {item.name}
                </Text>
                <Text style={[styles.libraryMeta, isDark && styles.secondaryTextDark]}>
                  {item.version}　{item.license}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
          windowSize={7}
        />
      ) : catalogLoadError ? (
        <Text style={[styles.errorState, isDark && styles.errorTextDark]}>ライセンス情報を読み込めませんでした。</Text>
      ) : (
        <ActivityIndicator accessibilityLabel="ライセンスを読み込み中" size="large" style={styles.loading} />
      )}
    </FullScreenModal>
  );
}

const styles = StyleSheet.create({
  primaryTextDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  linkTextDark: { color: LINK_COLORS.dark },
  appNotice: {
    margin: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  appNoticeDark: { borderColor: "#3b4657", backgroundColor: "#171c26" },
  appName: { color: "#0f172a", fontSize: 18, fontWeight: "700" },
  appVersion: { marginTop: 2, color: "#64748b", fontSize: 12 },
  licenseTitle: { marginTop: 16, color: "#0f172a", fontSize: 15, fontWeight: "700" },
  noticeText: { marginTop: 6, color: "#475569", fontSize: 13, lineHeight: 20 },
  copyright: { marginTop: 12, color: "#334155", fontSize: 12, fontWeight: "600" },
  sectionTitle: { marginHorizontal: 16, color: "#0f172a", fontSize: 17, fontWeight: "700" },
  description: { marginHorizontal: 16, marginTop: 6, color: "#64748b", fontSize: 12, lineHeight: 18 },
  search: {
    flex: 1,
    height: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  searchRow: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 14, gap: 8 },
  searchDark: { borderColor: "#475569", color: "#f1f5f9", backgroundColor: "#171c26" },
  count: { marginHorizontal: 16, paddingVertical: 10, color: "#64748b", fontSize: 11 },
  libraryRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  libraryRowDark: { borderTopColor: "#303846" },
  rowPressed: { backgroundColor: "#e2e8f0" },
  rowPressedDark: { backgroundColor: "#252c38" },
  libraryCopy: { flex: 1, minWidth: 0 },
  libraryName: { color: "#0f172a", fontSize: 14, fontWeight: "600" },
  libraryMeta: { marginTop: 3, color: "#64748b", fontSize: 11 },
  chevron: { marginLeft: 8, color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 24 },
  emptyText: { padding: 24, color: "#64748b", textAlign: "center" },
  errorState: { margin: 24, color: "#b91c1c", textAlign: "center" },
  loading: { flex: 1 },
  detailContent: { padding: 18, paddingBottom: 48 },
  listBackButton: { alignSelf: "flex-start", minHeight: 40, justifyContent: "center", marginBottom: 8 },
  listBackText: { color: "#2563eb", fontSize: 14, fontWeight: "700" },
  packageName: { color: "#0f172a", fontSize: 20, fontWeight: "700" },
  packageMeta: { marginTop: 5, color: "#64748b", fontSize: 12 },
  repositoryButton: {
    alignSelf: "flex-start",
    marginTop: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: "#dbeafe",
  },
  repositoryText: { color: "#1d4ed8", fontSize: 13, fontWeight: "700" },
  linkPressed: { opacity: 0.65 },
  errorText: { marginTop: 8, color: "#b91c1c", fontSize: 12 },
  errorTextDark: { color: FEEDBACK_COLORS.dark.error },
  licenseText: { marginTop: 20, color: "#1e293b", fontFamily: "monospace", fontSize: 12, lineHeight: 18 },
});
