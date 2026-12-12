/** 診断用スレッドの一時データ・設定と媒体の寿命を管理する。 */

import type { Dispatch, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import type { OpenedThread } from "@/components/home/homeScreenTypes";
import type { NgRule } from "@/functions/ng/ngRules";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import { prepareResponseLayoutTestMedia } from "@/functions/thread/prepareResponseLayoutTestMedia";
import type { BoardResponseAlias } from "@/functions/thread/responseAliasStorage";
import {
  createHeaderWrapRefreshDat,
  createResponseLayoutTestAliases,
  createResponseLayoutTestContent,
  createResponseLayoutTestNgRules,
  DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS,
  RESPONSE_LAYOUT_TEST_BOARD_URL,
  type ResponseLayoutTestOptions,
} from "@/functions/thread/responseLayoutTestData";
import { createResponsePostTest } from "@/functions/thread/responsePostTest";
import { setTestThreadLayoutTraceEnabled } from "@/functions/thread/threadLayoutTrace";

type Dependencies = {
  thread: OpenedThread | null;
  setThread: Dispatch<SetStateAction<OpenedThread | null>>;
  setManagerVisible: Dispatch<SetStateAction<boolean>>;
  setMenuVisible: Dispatch<SetStateAction<boolean>>;
  setThreadPresentationReady: Dispatch<SetStateAction<boolean>>;
  interactionSettings: InteractionSettings;
};
/** 診断用スレッドの一時データ・設定と媒体の寿命を管理する。 */
export function useHomeLayoutTest({
  thread,
  setThread,
  setManagerVisible,
  setMenuVisible,
  setThreadPresentationReady,
  interactionSettings,
}: Dependencies) {
  const [responseLayoutTestOptions, setResponseLayoutTestOptions] = useState(DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS);

  const layoutTestReturnThreadRef = useRef<OpenedThread | null>(null);

  const layoutTestMediaCleanupRef = useRef<(() => void) | null>(null);

  const layoutTestActive = thread?.layoutTest !== undefined;

  useEffect(() => {
    if (!layoutTestActive) return;
    return () => {
      setTestThreadLayoutTraceEnabled(false);
      layoutTestMediaCleanupRef.current?.();
      layoutTestMediaCleanupRef.current = null;
    };
  }, [layoutTestActive]);

  /** 検証画面から編集したNGルールを、この一時スレッドにだけ反映する。 */
  const updateLayoutTestNgRules = async (nextRules: NgRule[]) => {
    setThread((current) =>
      current?.layoutTest ? { ...current, layoutTest: { ...current.layoutTest, ngRules: nextRules } } : current,
    );
  };

  /** 検証画面から編集した名付けを、この一時スレッドにだけ反映する。 */
  const updateLayoutTestAliases = async (nextRules: BoardResponseAlias[]) => {
    setThread((current) =>
      current?.layoutTest ? { ...current, layoutTest: { ...current.layoutTest, aliases: nextRules } } : current,
    );
  };

  /** 検証中のレス表示設定を保存領域へ書かず、表示中の一覧へ反映する。 */
  const updateLayoutTestDisplaySettings = async (nextSettings: InteractionSettings) => {
    setThread((current) =>
      current?.layoutTest
        ? { ...current, layoutTest: { ...current.layoutTest, displaySettings: nextSettings } }
        : current,
    );
  };

  /** 検証データだけを一時的に開き、元スレッドと保存済み設定を保持する。 */
  const openResponseLayoutTest = async (options: ResponseLayoutTestOptions) => {
    const content = createResponseLayoutTestContent(options, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    layoutTestMediaCleanupRef.current?.();
    const cleanup = options.includeMedia
      ? await prepareResponseLayoutTestMedia(options.body === "scroll-stress")
      : null;
    if (!thread?.layoutTest) layoutTestReturnThreadRef.current = thread;
    layoutTestMediaCleanupRef.current = cleanup;
    setTestThreadLayoutTraceEnabled(options.layoutTrace !== false);
    setResponseLayoutTestOptions(options);
    setManagerVisible(false);
    setMenuVisible(false);
    setThreadPresentationReady(false);
    let refreshRevision = 0;
    const post = options.simulatePost ? createResponsePostTest(content.datText) : undefined;
    setThread({
      key: content.entry.id,
      title: content.entry.title,
      responseCount: content.entry.responseCount,
      url: `archive://${content.entry.id}`,
      boardUrl: RESPONSE_LAYOUT_TEST_BOARD_URL,
      archivedContent: content,
      layoutTest: {
        refreshDat:
          post?.readDat ??
          (options.refreshHeaderWrap ? () => createHeaderWrapRefreshDat(++refreshRevision) : undefined),
        post,
        aliases: createResponseLayoutTestAliases(options),
        ngRules: createResponseLayoutTestNgRules(options),
        displaySettings: options.displaySettings ?? thread?.layoutTest?.displaySettings ?? interactionSettings,
      },
    });
  };
  return {
    responseLayoutTestOptions,
    layoutTestReturnThreadRef,
    updateLayoutTestNgRules,
    updateLayoutTestAliases,
    updateLayoutTestDisplaySettings,
    openResponseLayoutTest,
  };
}
