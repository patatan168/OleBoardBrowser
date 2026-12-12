package expo.modules.externallinklauncher

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** 現在のActivityから外部HTTP(S)リンクを開き、戻る先を呼び出し元アプリに保つ。 */
class ExternalLinkLauncherModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExternalLinkLauncher")

    AsyncFunction("openUrl") { url: String ->
      val uri = Uri.parse(url).normalizeScheme()
      if (uri.scheme != "http" && uri.scheme != "https") {
        throw InvalidExternalUrlException()
      }

      val activity = appContext.currentActivity ?: throw ExternalLinkActivityUnavailableException()
      val intent = Intent(Intent.ACTION_VIEW, uri)
      try {
        activity.startActivity(intent)
      } catch (cause: ActivityNotFoundException) {
        throw ExternalLinkHandlerUnavailableException(cause)
      }
    }
  }
}

private class InvalidExternalUrlException : CodedException("HTTP(S)以外の外部リンクは開けません")

private class ExternalLinkActivityUnavailableException : CodedException("表示中の画面を取得できません")

private class ExternalLinkHandlerUnavailableException(cause: Throwable) :
  CodedException("リンクを開けるアプリがありません", cause)
