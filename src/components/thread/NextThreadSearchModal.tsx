import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import { fetchDat } from "@/functions/dat/fetchDat";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { parseDat } from "@/functions/dat/parseDat";
import { fetchThreads } from "@/functions/thread/fetchThreads";
import {
  findNextThreadCandidates,
  type NextThreadCandidate,
  type ResolvedNextThreadUrl,
} from "@/functions/thread/nextThreadSearch";
import { classifyResponseUrl, createKnownBoardUrlSet } from "@/functions/thread/responseUrl";
import { loadThreadCache, loadThreadParsedCache } from "@/functions/thread/threadCache";

type Props = {
  visible: boolean;
  currentTitle: string;
  currentThreadUrl: string;
  boardUrl: string;
  responses?: readonly typeParseDat[];
  onOpenThread: (candidate: NextThreadCandidate) => void;
  onClose: () => void;
};

/** 一覧からの検索では最新DATを優先し、取得不能時だけ保存済みレスへ戻す。 */
async function loadSearchResponses(threadUrl: string, signal: AbortSignal) {
  const parsedCacheRequest = loadThreadParsedCache(threadUrl).catch(() => null);
  try {
    const datText = await fetchDat(threadUrl, signal);
    return await parseDat(datText, 0, { includeExpensiveMetadata: false, signal });
  } catch (reason) {
    if (signal.aborted) throw reason;
    const parsedCache = await parsedCacheRequest;
    if (parsedCache) return parsedCache;
    const datCache = await loadThreadCache(threadUrl).catch(() => null);
    if (!datCache) return [];
    return parseDat(datCache.datText, 0, { includeExpensiveMetadata: false, signal });
  }
}

/**
 * 現在スレッドのレスと板一覧から次スレ候補を検索し、選択式で表示する。
 * @param props 現在スレッド、検索対象レス、候補の遷移・終了処理。
 * @returns 次スレ候補を表示する全画面モーダル。
 */
export function NextThreadSearchModal({
  visible,
  currentTitle,
  currentThreadUrl,
  boardUrl,
  responses,
  onOpenThread,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  const [candidates, setCandidates] = useState<NextThreadCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchRevision, setSearchRevision] = useState(0);
  const knownBoardUrls = useMemo(() => createKnownBoardUrlSet([boardUrl]), [boardUrl]);
  const searchRequestKey = `${boardUrl}:${searchRevision}`;

  useEffect(() => {
    if (!visible || !searchRequestKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setCandidates([]);

    const responsesRequest = responses
      ? Promise.resolve(responses)
      : loadSearchResponses(currentThreadUrl, controller.signal);
    void Promise.all([fetchThreads(boardUrl, controller.signal), responsesRequest])
      .then(([threads, searchResponses]) => {
        if (controller.signal.aborted) return;
        const resolveThreadUrl = (rawUrl: string): ResolvedNextThreadUrl | null => {
          const destination = classifyResponseUrl(rawUrl, knownBoardUrls).boardDestination;
          return destination?.type === "thread" ? destination : null;
        };
        setCandidates(
          findNextThreadCandidates({
            currentTitle,
            currentThreadUrl,
            boardUrl,
            responses: searchResponses,
            threads,
            resolveThreadUrl,
          }),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("次スレを検索できませんでした。通信状態を確認して、もう一度お試しください。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [boardUrl, currentThreadUrl, currentTitle, knownBoardUrls, responses, searchRequestKey, visible]);

  /** 選択した候補を開く前にモーダルを閉じる。 */
  const handleOpenCandidate = (candidate: NextThreadCandidate) => {
    onClose();
    onOpenThread(candidate);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <OuterThemedSafeAreaView style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.header, isDark && styles.surfaceDark]}>
          <Pressable
            accessibilityLabel="次スレ検索を閉じる"
            accessibilityRole="button"
            onPress={onClose}
            style={styles.closeButton}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.textDark]}>
              ‹
            </Text>
          </Pressable>
          <Text numberOfLines={1} style={[styles.title, isDark && styles.textDark]}>
            次スレを検索
          </Text>
          <Pressable
            accessibilityLabel="次スレを再検索"
            accessibilityRole="button"
            disabled={loading}
            onPress={() => setSearchRevision((current) => current + 1)}
            style={[styles.refreshButton, loading && styles.disabled]}
          >
            <Text style={[styles.refreshText, isDark && styles.refreshTextDark]}>再検索</Text>
          </Pressable>
        </View>
        <Text style={[styles.currentTitle, isDark && styles.secondaryTextDark]} numberOfLines={2}>
          {currentTitle}
        </Text>
        {loading ? (
          <View style={styles.centerContent}>
            <ActivityIndicator color={isDark ? LINK_COLORS.dark : LINK_COLORS.light} size="large" />
            <Text style={[styles.statusText, isDark && styles.secondaryTextDark]}>板のスレッド一覧を検索中…</Text>
          </View>
        ) : error ? (
          <View style={styles.centerContent}>
            <Text style={[styles.errorText, isDark && styles.errorTextDark]}>{error}</Text>
          </View>
        ) : (
          <FlatList
            data={candidates}
            keyExtractor={(candidate) => candidate.url}
            ListEmptyComponent={
              <View style={styles.centerContent}>
                <Text style={[styles.statusText, isDark && styles.secondaryTextDark]}>
                  次スレ候補が見つかりませんでした
                </Text>
                <Text style={[styles.hint, isDark && styles.secondaryTextDark]}>
                  次スレが立った後に再検索するか、レス内に「次スレ」とURLがあるか確認してください。
                </Text>
              </View>
            }
            contentContainerStyle={candidates.length === 0 ? styles.emptyList : undefined}
            renderItem={({ item }) => (
              <Pressable
                accessibilityLabel={`${item.title}を次スレとして開く`}
                accessibilityRole="button"
                onPress={() => handleOpenCandidate(item)}
                style={({ pressed }) => [
                  styles.row,
                  isDark && styles.surfaceDark,
                  pressed && styles.rowPressed,
                  isDark && pressed && styles.rowPressedDark,
                ]}
              >
                <View style={styles.rowContent}>
                  <Text numberOfLines={3} style={[styles.threadTitle, isDark && styles.textDark]}>
                    {item.title}
                  </Text>
                  <Text style={[styles.meta, isDark && styles.secondaryTextDark]}>
                    {item.source === "response"
                      ? `レス ${item.sourceResponseNumber} の次スレURL`
                      : "タイトルが近い現行スレッド"}
                    {item.responseCount === null ? "" : ` ・ ${item.responseCount}レス`}
                  </Text>
                </View>
                <Text allowFontScaling={false} style={styles.chevron}>
                  ›
                </Text>
              </Pressable>
            )}
          />
        )}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  containerDark: { backgroundColor: "#0f131a" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  surfaceDark: { backgroundColor: "#171c26", borderBottomColor: "#303846" },
  closeButton: { width: 64, minHeight: 58, alignItems: "center", justifyContent: "center" },
  closeIcon: { color: "#334155", fontSize: 34, lineHeight: 38 },
  title: { flex: 1, color: "#0f172a", fontSize: 18, fontWeight: "700" },
  refreshButton: { minWidth: 78, minHeight: 58, alignItems: "center", justifyContent: "center" },
  refreshText: { color: LINK_COLORS.light, fontSize: 14, fontWeight: "700" },
  refreshTextDark: { color: LINK_COLORS.dark },
  currentTitle: { paddingHorizontal: 18, paddingVertical: 12, color: "#64748b", fontSize: 13 },
  centerContent: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
  emptyList: { flexGrow: 1 },
  statusText: { color: "#475569", fontSize: 15, textAlign: "center" },
  hint: { color: "#64748b", fontSize: 13, lineHeight: 20, textAlign: "center" },
  errorText: { color: "#b91c1c", fontSize: 14, lineHeight: 21, textAlign: "center" },
  errorTextDark: { color: "#fca5a5" },
  row: {
    minHeight: 96,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
    backgroundColor: "#fff",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  rowPressed: { backgroundColor: "#eff6ff" },
  rowPressedDark: { backgroundColor: "#252c38" },
  rowContent: { flex: 1, gap: 7 },
  threadTitle: { color: "#0f172a", fontSize: 16, fontWeight: "700", lineHeight: 23 },
  meta: { color: "#64748b", fontSize: 12 },
  secondaryTextDark: { color: "#a8b3c4" },
  textDark: { color: "#f1f5f9" },
  chevron: { marginLeft: 12, color: LINK_COLORS.light, fontSize: 28 },
  disabled: { opacity: 0.45 },
});
