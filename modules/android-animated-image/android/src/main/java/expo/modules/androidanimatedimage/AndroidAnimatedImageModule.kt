package expo.modules.androidanimatedimage

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** アニメーション画像の形式判定、GIFサムネイルの生成、原本の保存とWebView再生をJSへ公開する。 */
class AndroidAnimatedImageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AndroidAnimatedImage")

    AsyncFunction("downloadFileHttp1Async") Coroutine { sourceUri: String, destinationUri: String, headers: Map<String, String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      downloadFileHttp1(context, sourceUri, destinationUri, headers)
    }

    AsyncFunction("downloadFileAsync") Coroutine { sourceUri: String, destinationUri: String, headers: Map<String, String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      downloadFileHttp1(context, sourceUri, destinationUri, headers, http1Fallback = false)
    }

    AsyncFunction("downloadImageFileAsync") Coroutine { sourceUri: String, destinationUri: String, headers: Map<String, String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      downloadFileHttp1(context, sourceUri, destinationUri, headers, http1Fallback = false)
    }

    AsyncFunction("downloadPreviewFileAsync") Coroutine {
      sourceUri: String, destinationUri: String, headers: Map<String, String>,
      maximumBytes: Int, allowUnknownSize: Boolean ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      downloadFileHttp1(context, sourceUri, destinationUri, headers, http1Fallback = false,
        preview = PreviewDownload(maximumBytes, allowUnknownSize))
    }

    AsyncFunction("createGifThumbnailAsync") Coroutine {
      sourceUri: String,
      destinationUri: String,
      headers: Map<String, String>,
      maximumPixels: Int ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      createGifThumbnail(context, sourceUri, destinationUri, headers, maximumPixels)
    }

    AsyncFunction("detectAnimatedImageFormatAsync") Coroutine { sourceUri: String, headers: Map<String, String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      detectAnimatedImageFormat(context, sourceUri, headers)
    }

    View(AndroidAnimatedImageView::class) {
      Events("onLoad", "onError")

      Prop("sourceUri") { view: AndroidAnimatedImageView, sourceUri: String? ->
        view.setSourceUri(sourceUri)
      }

      Prop("cacheUri") { view: AndroidAnimatedImageView, cacheUri: String? ->
        view.setCacheUri(cacheUri)
      }

      Prop("remoteUri") { view: AndroidAnimatedImageView, remoteUri: String? ->
        view.setRemoteUri(remoteUri)
      }

      Prop("userAgent") { view: AndroidAnimatedImageView, userAgent: String? ->
        view.setUserAgent(userAgent)
      }

      Prop("autoplay") { view: AndroidAnimatedImageView, autoplay: Boolean? ->
        view.setAutoplay(autoplay != false)
      }

      Prop("mediaType") { view: AndroidAnimatedImageView, mediaType: String? ->
        view.setMediaType(mediaType)
      }
    }
  }
}
