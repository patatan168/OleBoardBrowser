package expo.modules.androidanimatedimage

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** アニメーション表示から独立した、端末ごとのキャッシュ容量保存API。 */
class MediaCacheSettingsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaCacheSettings")

    AsyncFunction("getLimitsAsync") Coroutine { ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      withContext(Dispatchers.IO) { MediaCachePreferences.load(context) }
    }

    AsyncFunction("setLimitsAsync") Coroutine { limits: Map<String, Double> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      withContext(Dispatchers.IO) { MediaCachePreferences.save(context, limits) }
    }
  }
}
