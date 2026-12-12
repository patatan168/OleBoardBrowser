import { useCallback, useReducer, useState } from "react";
import { Keyboard, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { HomeBoardLists } from "@/components/home/HomeBoardLists";
import { AppHeader } from "@/components/navigation/AppHeader";
import { FooterMenu } from "@/components/navigation/FooterMenu";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { ThreadInteractionTimingProvider } from "@/components/thread/ThreadInteractionTimingContext";
import ThreadScreen from "@/components/thread/ThreadScreen";
import { DEFAULT_MEDIA_DISPLAY_SETTINGS } from "@/functions/media/mediaSettings";
import { DEFAULT_UPLOAD_SETTINGS } from "@/functions/upload/uploadSettings";
import { TutorialHint } from "./TutorialHint";
import { TutorialPreferences } from "./TutorialPreferences";
import type { TutorialSettingsBinding } from "./TutorialProvider";
import {
  createTutorialPostSession,
  TUTORIAL_BOARD,
  TUTORIAL_DAT,
  TUTORIAL_INTERACTION_SETTINGS,
  TUTORIAL_THREADS,
} from "./tutorialData";
import { advanceTutorial, type TutorialEvent } from "./tutorialFlow";

type Props = {
  saving: boolean;
  error: string | null;
  onDismiss: () => void;
  settingsBinding: TutorialSettingsBinding | null;
};
const noop = () => {};
const noSave = async () => {};

/** 本番と共通の一覧・レス・返信画面を一時データで動かし、操作に応じて案内を進める。 */
export function TutorialPractice({ saving, error, onDismiss, settingsBinding }: Props) {
  const { palette } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [step, dispatch] = useReducer(advanceTutorial, "welcome");
  const [screen, setScreen] = useState<"boards" | "threads" | "responses">("boards");
  const PracticeRoot = screen === "responses" ? View : SafeAreaView;
  const [preferences, setPreferences] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(false);
  const [post] = useState(createTutorialPostSession);
  const onEvent = useCallback((event: TutorialEvent) => dispatch(event), []);
  const backToThreads = () => {
    setScreen("threads");
    dispatch("backToThreads");
  };
  if (preferences)
    return <TutorialPreferences binding={settingsBinding} saving={saving} error={error} onDismiss={onDismiss} />;
  return (
    <PracticeRoot style={[styles.root, { backgroundColor: palette.background }]}>
      <View
        style={
          screen === "responses"
            ? [styles.floatingHint, step === "posted" ? { top: insets.top + 58 } : { bottom: insets.bottom + 60 }]
            : undefined
        }
      >
        <TutorialHint
          step={step}
          saving={saving}
          error={error}
          onDismiss={onDismiss}
          onStart={() => dispatch("start")}
          onPreferences={() => {
            Keyboard.dismiss();
            setPreferences(true);
          }}
        />
      </View>
      <View style={styles.screen} pointerEvents={step === "welcome" ? "none" : "auto"}>
        {screen === "responses" ? (
          <ThreadInteractionTimingProvider delayMs={TUTORIAL_INTERACTION_SETTINGS.threadActionLongPressDelay}>
            <ThreadScreen
              title="返信の練習"
              url={TUTORIAL_THREADS[0].url}
              boardUrl={TUTORIAL_BOARD.url}
              boardName={TUTORIAL_BOARD.name}
              offlineDatText={TUTORIAL_DAT}
              layoutTestRefreshDat={post.readDat}
              layoutTestPost={post}
              tutorial={{ step, onEvent }}
              ephemeral
              mediaSettings={{ ...DEFAULT_MEDIA_DISPLAY_SETTINGS, deferThumbnailsOnCellular: false }}
              interactionSettings={TUTORIAL_INTERACTION_SETTINGS}
              uploadSettings={DEFAULT_UPLOAD_SETTINGS}
              ngRules={[]}
              responseAliases={[]}
              knownBoardUrls={[]}
              onBack={backToThreads}
              onSwitchBoard={backToThreads}
              onOpenMenu={noop}
              onOpenBoardResponseSearch={noop}
              onOpenBoardSettings={noop}
              onOpenBoardNgSettings={noop}
              onOpenBoardAliasSettings={noop}
              onOpenBoardUrl={noop}
              onOpenNgSettings={noop}
              onOpenAliasSettings={noop}
              onSaveUploadSettings={noSave}
              onResponseCountChange={noop}
            />
          </ThreadInteractionTimingProvider>
        ) : (
          <>
            <AppHeader
              title={screen === "boards" ? "Ole Board Browser · 練習" : TUTORIAL_BOARD.name}
              onOpenMenu={noop}
              menuEnabled={false}
              onBack={
                screen === "threads"
                  ? () => {
                      setScreen("boards");
                      setQuery("");
                      setSearch(false);
                      dispatch("backToBoards");
                    }
                  : undefined
              }
              searchEnabled={screen === "threads"}
              searchActive={search}
              highlightSearch={step === "search"}
              onToggleSearch={() => {
                setSearch(!search);
                dispatch(search ? "searchClosed" : "searchOpened");
              }}
            />
            {search ? (
              <TextInput
                accessibilityLabel="スレッドを検索"
                autoFocus
                value={query}
                placeholder="スレッドを検索"
                placeholderTextColor={palette.secondaryText}
                onChangeText={(value) => {
                  setQuery(value);
                  if (value.trim() === "練習") {
                    Keyboard.dismiss();
                    dispatch("queryEntered");
                  }
                }}
                style={[
                  styles.input,
                  { color: palette.text, backgroundColor: palette.surface, borderColor: palette.link },
                ]}
              />
            ) : null}
            <View
              style={[
                styles.screen,
                (step === "board" || step === "thread") && { borderWidth: 2, borderColor: palette.link },
              ]}
            >
              <HomeBoardLists
                activeSource={{ id: "tutorial" }}
                board={screen === "threads" ? TUTORIAL_BOARD : null}
                boardListView="source"
                favoriteBoards={[]}
                filteredBoardItems={[
                  { type: "category", key: "tutorial", name: "チュートリアル" },
                  { type: "board", key: "practice", board: TUTORIAL_BOARD },
                ]}
                filteredFavoriteBoards={[]}
                filteredThreads={TUTORIAL_THREADS.filter((thread) => thread.title.includes(query.trim()))}
                interactionSettings={TUTORIAL_INTERACTION_SETTINGS}
                loading={false}
                query={query}
                refreshing={false}
                searchOrMode={false}
                threadHistoryByUrl={new Map()}
                backgroundDatTargetThreadUrls={new Set()}
                threadMomentumNow={0}
                threadSortDirection="descending"
                threadSortMode="default"
                visitedBoardKeys={new Set()}
                onOpenBoard={() => {
                  setScreen("threads");
                  dispatch("boardOpened");
                }}
                onOpenBoardAction={noop}
                onOpenThread={(thread) => {
                  if (step !== "thread" || thread.key !== "1") return;
                  Keyboard.dismiss();
                  setScreen("responses");
                  dispatch("threadOpened");
                }}
                onOpenThreadAction={noop}
                onRefreshBoards={noop}
                onRefreshThreads={noop}
                onToggleThreadSortDirection={noop}
                onUpdateThreadSortMode={noop}
              />
            </View>
            <FooterMenu actions={[{ key: "refresh", label: "更新", icon: "refresh", onPress: noop }]} />
          </>
        )}
      </View>
    </PracticeRoot>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  floatingHint: { position: "absolute", left: 8, right: 8, zIndex: 100 },
  screen: { flex: 1, minHeight: 0 },
  input: { borderWidth: 2, borderRadius: 8, minHeight: 48, margin: 10, paddingHorizontal: 12, fontSize: 16 },
});
