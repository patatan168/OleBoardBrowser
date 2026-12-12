/** Gesture Handler 2.32.0のWeb再接続で、古い登録に対する遅延処理を取り消す。 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const manifestPath = require.resolve("react-native-gesture-handler/package.json");
const packageRoot = dirname(manifestPath);
const detectorPath = "handlers/gestures/GestureDetector";

/** 公開パッケージのソース・配布形式に同じ修正を適用し、再実行時は書き込みを省く。 */
function patchGestureHandler() {
  const patchTargets = [
    { file: `src/${detectorPath}/attachHandlers.ts`, platform: "Platform" },
    { file: `lib/module/${detectorPath}/attachHandlers.js`, platform: "Platform" },
    { file: `lib/commonjs/${detectorPath}/attachHandlers.js`, platform: "_reactNative.Platform" },
  ];
  const changes = patchTargets.flatMap(({ file, platform }) => {
    const path = join(packageRoot, file);
    const source = readFileSync(path, "utf8");
    const initialize = "  gestureConfig.initialize();";
    const storeGestures = "  preparedGesture.attachedGestures = gesturesToAttach;";
    const mountedCheck = "if (!preparedGesture.isMounted)";
    const attachmentCheck = "if (!isCurrentAttachment())";
    const captureAttachment = `${initialize}
  // Reusing the same gesture array still creates a new Web attachment.
  const isWeb = ${platform}.OS === 'web';
  const attachedGestures = isWeb ? [...gesturesToAttach] : gesturesToAttach;
  const isCurrentAttachment = () =>
    preparedGesture.isMounted && (!isWeb || preparedGesture.attachedGestures === attachedGestures);`;
    const storeAttachment = "  preparedGesture.attachedGestures = attachedGestures;";

    if (source.includes(captureAttachment) && source.includes(storeAttachment)) return [];
    if (!source.includes(initialize) || !source.includes(storeGestures) || source.split(mountedCheck).length !== 3) {
      throw new Error(`Gesture Handler 2.32.0のWeb修正を適用できませんでした: ${file}`);
    }
    const patched = source
      .replace(initialize, captureAttachment)
      .replaceAll(mountedCheck, attachmentCheck)
      .replace(storeGestures, storeAttachment);
    return [{ path, patched }];
  });
  for (const { path, patched } of changes) writeFileSync(path, patched);
}

if (JSON.parse(readFileSync(manifestPath, "utf8")).version === "2.32.0") patchGestureHandler();
