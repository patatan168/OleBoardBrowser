const DEFAULT_POST_USER_AGENT = "Monazilla/1.00 (OleBoardBrowser/1.0)";
const POST_USER_AGENT_PREFIX = "Monazilla/1.00 (OleBoardBrowser";

/** UAコメントへ安全に埋め込めるASCII文字列へ整える。 */
function normalizeUserAgentPart(value: string | null): string {
  return (value ?? "")
    .trim()
    .replace(/[^\x20-\x7e]/gu, "")
    .replace(/[();]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * 投稿用Monazilla UAへOSバージョンと端末機種を付加する。
 * @param platform 実行中のReact Nativeプラットフォーム。
 * @param osVersion OSが返した人間向けバージョン。
 * @param modelIdentifier OSが返した機種名または内部機種ID。
 * @returns HTTPヘッダーへ安全に設定できるASCIIのUser-Agent。
 */
export function createPostUserAgent(
  platform: string,
  osVersion: string | null,
  modelIdentifier: string | null,
): string {
  const normalizedOsVersion = normalizeUserAgentPart(osVersion);
  const normalizedModel = normalizeUserAgentPart(modelIdentifier);

  if (platform === "android") {
    const parts = ["Linux", normalizedOsVersion ? `Android ${normalizedOsVersion}` : "Android", normalizedModel];
    return `${POST_USER_AGENT_PREFIX}; ${parts.filter(Boolean).join("; ")})`;
  }
  if (platform === "ios") {
    const iosVersion = normalizedOsVersion.replace(/\./gu, "_");
    const cpu = iosVersion ? `CPU iPhone OS ${iosVersion} like Mac OS X` : "CPU iPhone OS like Mac OS X";
    return `${POST_USER_AGENT_PREFIX}; ${["iPhone", cpu, normalizedModel].filter(Boolean).join("; ")})`;
  }
  return DEFAULT_POST_USER_AGENT;
}
