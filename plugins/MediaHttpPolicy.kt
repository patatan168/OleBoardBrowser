package expo.modules.video

import java.net.SocketTimeoutException
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.FallbackOptions
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.FallbackSelection
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.LoadErrorInfo

/** 403・404・410・503では同一リクエストの再試行も別トラックへの切り替えも行わない。 */
@OptIn(UnstableApi::class)
internal class MediaHttpPolicy(
  private val delegate: LoadErrorHandlingPolicy
) : LoadErrorHandlingPolicy by delegate {
  private companion object { val stopCodes = setOf(403, 404, 410, 503) }

  private fun shouldStop(info: LoadErrorInfo): Boolean =
    generateSequence<Throwable>(info.exception) { it.cause }.take(8).any {
      // 接続・受信停止が5秒に達した後、Media3側の再試行で待ち時間を延長しない。
      it is SocketTimeoutException || (it is InvalidResponseCodeException && it.responseCode in stopCodes)
    }

  override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorInfo): Long =
    if (shouldStop(loadErrorInfo)) C.TIME_UNSET else delegate.getRetryDelayMsFor(loadErrorInfo)

  override fun getFallbackSelectionFor(
    fallbackOptions: FallbackOptions,
    loadErrorInfo: LoadErrorInfo
  ): FallbackSelection? =
    if (shouldStop(loadErrorInfo)) null else delegate.getFallbackSelectionFor(fallbackOptions, loadErrorInfo)
}
