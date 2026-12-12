package expo.modules.androidmemorypressure

import android.app.ActivityManager
import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** OSが報告する空きRAMと低メモリしきい値をJSへ渡す。 */
class AndroidMemoryPressureModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AndroidMemoryPressure")

    Function("getMemoryInfo") {
      val context = appContext.reactContext ?: throw IllegalStateException("React Contextを取得できません")
      val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val info = ActivityManager.MemoryInfo()
      manager.getMemoryInfo(info)
      mapOf(
        "availableBytes" to info.availMem.toDouble(),
        "thresholdBytes" to info.threshold.toDouble(),
        "lowMemory" to info.lowMemory
      )
    }
  }
}
