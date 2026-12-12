package expo.modules.androidanimatedimage

import android.content.Context

/** 起動直後の画像ライブラリとJSが同じ容量を参照するための永続設定。 */
object MediaCachePreferences {
  /** 古い保存値や型の壊れた値も、共通規則で正規化して読み込む。 */
  fun load(context: Context): Map<String, Int> {
    val preferences = context.getSharedPreferences(MediaCachePolicy.PREFERENCES_NAME, Context.MODE_PRIVATE)
    return MediaCachePolicy.normalize(preferences.all)
  }

  /** 4種類を検証して一括保存し、永続化失敗を呼び出し元へ通知する。IOスレッドで呼ぶ。 */
  fun save(context: Context, limits: Map<String, *>) {
    val editor = context.getSharedPreferences(MediaCachePolicy.PREFERENCES_NAME, Context.MODE_PRIVATE).edit()
    MediaCachePolicy.normalize(limits).forEach { (key, value) -> editor.putInt(key, value) }
    check(editor.commit()) { "キャッシュ容量を保存できませんでした" }
  }
}
