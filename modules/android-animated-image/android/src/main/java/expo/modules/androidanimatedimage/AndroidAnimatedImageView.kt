package expo.modules.androidanimatedimage

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.util.Log
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayInputStream
import java.io.FileInputStream

/** アニメーション画像をWebViewで表示し、再表示時は同じ経路へアプリ内キャッシュを直接供給する。 */
@SuppressLint("ViewConstructor")
class AndroidAnimatedImageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLoad by EventDispatcher<Map<String, Any>>()
  private val onError by EventDispatcher<Map<String, Any>>()
  private val webView = WebView(context).also { view ->
    view.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    // 読み込み前のWebViewを透過し、背面の静止フレームを黒く塗り潰さない。
    view.setBackgroundColor(android.graphics.Color.TRANSPARENT)
    view.settings.apply {
      javaScriptEnabled = false
      domStorageEnabled = false
      allowFileAccess = false
      allowContentAccess = false
      builtInZoomControls = false
      displayZoomControls = false
      loadWithOverviewMode = true
      useWideViewPort = true
    }
    view.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(webView: WebView, request: WebResourceRequest): WebResourceResponse? {
        val requestedUrl = request.url.toString()
        if (!request.isForMainFrame || requestedUrl != currentRemoteUri) return null
        val cachedSourceUri = currentSourceUri
        if (cachedSourceUri != null) {
          return runCatching { openCachedAnimatedImageStream(context, cachedSourceUri, currentMimeType()) }
            .onFailure {
              Log.w(LOG_TAG, "cached animated image open failed", it)
              onError(mapOf("message" to (it.message ?: "アニメーション画像キャッシュを表示できませんでした")))
            }
            .getOrElse { WebResourceResponse(currentMimeType(), null, ByteArrayInputStream(ByteArray(0))) }
        }
        return runCatching {
          if (currentMediaType == "gif") {
            openBufferedGifStream(context, requestedUrl, currentUserAgent, currentCacheUri)
          } else {
            openAnimatedImageStream(
              context,
              requestedUrl,
              currentUserAgent,
              currentCacheUri,
              currentMediaType,
              currentMimeType(),
            )
          }
        }
          .onFailure {
            Log.w(LOG_TAG, "animated image stream failed", it)
            onError(mapOf("message" to (it.message ?: "アニメーション画像を表示できませんでした")))
          }
          .getOrElse { WebResourceResponse(currentMimeType(), null, ByteArrayInputStream(ByteArray(0))) }
      }

      override fun shouldOverrideUrlLoading(webView: WebView, request: WebResourceRequest): Boolean {
        return request.url.toString() != currentRemoteUri
      }

      override fun onReceivedError(webView: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame || request.url.toString() != currentRemoteUri) return
        Log.w(LOG_TAG, "stream load failed: ${error.description}")
        onError(mapOf("message" to error.description.toString()))
      }

      override fun onPageCommitVisible(webView: WebView, url: String) {
        if (url != currentRemoteUri) return
        webView.postVisualStateCallback(System.nanoTime(), object : WebView.VisualStateCallback() {
          override fun onComplete(requestId: Long) {
            markRemoteVisible(url)
          }
        })
      }
    }
    addView(view)
  }
  private var currentSourceUri: String? = null
  private var currentRemoteUri: String? = null
  private var currentCacheUri: String? = null
  private var currentUserAgent: String? = null
  private var currentMediaType = "gif"
  private var loadedRemoteUri: String? = null
  private var remoteVisibleUri: String? = null
  private var autoplay = true

  /** 表示するキャッシュURIを切り替え、同じWebView描画経路をローカルファイルへ向ける。 */
  fun setSourceUri(sourceUri: String?) {
    if (currentSourceUri == sourceUri) return
    currentSourceUri = sourceUri
    loadedRemoteUri = null
    remoteVisibleUri = null
    webView.visibility = View.VISIBLE
    post { maybeLoadRemote() }
  }

  /** 全取得前も表示できるよう、画像ビュアー内の安全設定WebViewへアニメーション画像を直接流す。 */
  fun setRemoteUri(remoteUri: String?) {
    if (currentRemoteUri == remoteUri) return
    currentRemoteUri = remoteUri
    loadedRemoteUri = null
    remoteVisibleUri = null
    post { maybeLoadRemote() }
  }

  /** 初回ストリームを保存する、アプリ内キャッシュのfile URIを保持する。 */
  fun setCacheUri(cacheUri: String?) {
    currentCacheUri = cacheUri
  }

  /** Catbox向けUser-Agentだけを画像リクエストへ設定する。 */
  fun setUserAgent(userAgent: String?) {
    currentUserAgent = userAgent?.takeIf { it.isNotBlank() }
    currentUserAgent?.let { webView.settings.userAgentString = it }
  }

  /** WebViewへ返すContent-Typeを、実データで確定した形式に合わせる。 */
  fun setMediaType(mediaType: String?) {
    val normalized = mediaType?.takeIf { it == "gif" || it == "apng" || it == "webp" || it == "avif" } ?: "gif"
    if (currentMediaType == normalized) return
    currentMediaType = normalized
    loadedRemoteUri = null
    post { maybeLoadRemote() }
  }

  private fun currentMimeType() = when (currentMediaType) {
    "apng" -> "image/png"
    "webp" -> "image/webp"
    "avif" -> "image/avif"
    else -> "image/gif"
  }

  /** 利用者設定に合わせて、このWebView内のアニメーション描画を再開・一時停止する。 */
  fun setAutoplay(enabled: Boolean) {
    autoplay = enabled
    if (enabled) webView.onResume() else webView.onPause()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (autoplay) webView.onResume()
    maybeLoadRemote()
  }

  override fun onDetachedFromWindow() {
    webView.onPause()
    webView.stopLoading()
    super.onDetachedFromWindow()
  }

  private fun maybeLoadRemote() {
    if (!isAttachedToWindow) return
    val remoteUri = currentRemoteUri ?: return
    val scheme = Uri.parse(remoteUri).scheme
    if (scheme != "https" && scheme != "http") {
      onError(mapOf("message" to "HTTP画像URL以外は表示できません"))
      return
    }
    if (loadedRemoteUri == remoteUri) return
    loadedRemoteUri = remoteUri
    webView.visibility = View.VISIBLE
    webView.loadUrl(remoteUri)
  }

  private fun markRemoteVisible(url: String?) {
    val remoteUri = currentRemoteUri
    if (url != remoteUri || remoteVisibleUri == remoteUri) return
    remoteVisibleUri = remoteUri
    Log.i(LOG_TAG, "stream became visible")
    onLoad(mapOf("width" to 0, "height" to 0, "decodeDurationMs" to 0))
  }
}

/** キャッシュ外アクセスを拒否し、WebViewへアニメーション画像原本を直接返す。 */
private fun openCachedAnimatedImageStream(context: Context, sourceUri: String, mimeType: String): WebResourceResponse {
  val source = validateCacheFile(context, sourceUri)
  if (!source.isFile || source.length() <= 0) throw IllegalArgumentException("アニメーション画像キャッシュがありません")
  return WebResourceResponse(mimeType, null, FileInputStream(source))
}
