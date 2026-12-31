/** expo-videoの標準操作欄から同じモーダルの表示サイズだけを切り替える。 */
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

/** SDKのイベント定義が変わった場合は、操作できないボタンを出荷する前に検出する。 */
function configureVideoControls(view, moduleSource) {
  const event = "  val onFirstFrameRender by EventDispatcher<Unit>()";
  const events = '    "onFirstFrameRender"\n  )';
  const update = "  OnViewDidUpdateProps { view ->";
  if (
    view.split(event).length !== 2 ||
    moduleSource.split(events).length !== 2 ||
    moduleSource.split(update).length !== 2
  )
    throw new Error("expo-videoの表示イベントを特定できません");
  return {
    view: view.replace(
      event,
      `${event}
  val onViewerFullscreenPress by EventDispatcher<Unit>()
  internal var viewerFullscreen: Boolean? = null`,
    ),
    moduleSource: moduleSource
      .replace(
        events,
        `    "onFirstFrameRender",
    "onViewerFullscreenPress"
  )
  Prop("viewerFullscreen") { view: T, fullscreen: Boolean? ->
    if (fullscreen == null && view.viewerFullscreen != null) {
      view.playerView.setFullscreenButtonState(false)
      view.fullscreenOptions = view.fullscreenOptions
    }
    view.viewerFullscreen = fullscreen
  }`,
      )
      .replace(
        update,
        `${update}
    // fullscreenOptionsの適用後に標準ボタンの遷移先だけを親モーダルへ切り替える。
    view.viewerFullscreen?.let { fullscreen ->
      view.playerView.setFullscreenButtonClickListener { view.onViewerFullscreenPress(Unit) }
      view.playerView.setFullscreenButtonState(fullscreen)
    }`,
      ),
  };
}

/** SDK本体は変更せず、Gradleが参照する生成ディレクトリにだけ反映する。 */
async function prepareVideoControls(sdk, output) {
  const root = path.join(sdk, "android/src/main/java/expo/modules/video");
  const [view, moduleSource] = await Promise.all(
    ["VideoView.kt", "VideoModule.kt"].map((file) => readFile(path.join(root, file), "utf8")),
  );
  const configured = configureVideoControls(view, moduleSource);
  await Promise.all([
    writeFile(path.join(output, "VideoView.kt"), configured.view),
    writeFile(path.join(output, "VideoModule.kt"), configured.moduleSource),
  ]);
}
module.exports = { prepareVideoControls, configureVideoControls };
