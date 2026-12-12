package expo.modules.androidtouchinterception

import android.os.Handler
import android.os.Looper
import android.view.View
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** レス長押し成立後のタッチ列を、祖先のScrollViewによるinterceptから保護する。 */
class AndroidTouchInterceptionModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("AndroidTouchInterception")

    Function("disallowAncestorInterception") { viewTag: Int ->
      mainHandler.postAtFrontOfQueue {
        val view = try {
          appContext.findView<View>(viewTag)
        } catch (_: RuntimeException) {
          // JS呼び出し後にFabricがViewを外した場合は、保護対象のタッチ列も既に終了している。
          return@postAtFrontOfQueue
        } ?: return@postAtFrontOfQueue
        if (!view.isAttachedToWindow) return@postAtFrontOfQueue
        view.parent?.requestDisallowInterceptTouchEvent(true)
      }
    }
  }
}
