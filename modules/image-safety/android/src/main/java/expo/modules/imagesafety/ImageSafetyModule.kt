package expo.modules.imagesafety

import android.database.sqlite.SQLiteDatabase
import android.os.Build
import android.system.Os
import android.util.LruCache
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.lang.ref.WeakReference
import java.security.MessageDigest
import java.util.concurrent.CompletableFuture

/** アプリのキャッシュ内だけを読み取り、画像やURLは判定履歴に残さない。 */
class ImageSafetyModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val classifier = lazy { loadSafetyClassifier(context.assets) }
  private val store = lazy { SafetyStore(File(context.noBackupFilesDir, "image-safety-xs-v1.db")) }

  override fun definition() = ModuleDefinition {
    Name("ImageSafety")
    AsyncFunction("inspect") { paths: List<String> ->
      synchronized(this@ImageSafetyModule) {
        require(paths.size in 1..3)
        val files = paths.map {
          File(it).canonicalFile.also { file ->
            require(file.startsWith(context.cacheDir.canonicalFile) && file.isFile)
          }
        }
        store.value.inspectWithClassifier(files, classifier)
      }
    }
    AsyncFunction("clear") {
      synchronized(this@ImageSafetyModule) { store.value.clear() }
    }
    OnDestroy {
      synchronized(this@ImageSafetyModule) {
        if (classifier.isInitialized()) classifier.value.close()
        if (store.isInitialized()) store.value.close()
      }
    }
  }
}

/** 画像の識別子と自動判定のスコアだけを最大2048件保存する。 */
internal class SafetyStore(private val file: File) : AutoCloseable {
  private val recent = LruCache<List<FileStamp>, Map<String, Double>>(128)
  private val database = lazy { openHistory() }
  private val db get() = database.value
  private var scratch = WeakReference<SafetyBuffers>(null)
  private val readBuffer = ByteArray(16 * 1024)

  /** 履歴がない場合はモデルの初期化を開始してからDBを作る。 */
  private fun openHistory(): SQLiteDatabase {
    val db = SQLiteDatabase.openOrCreateDatabase(file, null)
    // 流血表現の判定を追加したため、以前の判定結果は再利用しない。
    try {
      if (db.version == 13) return db
      db.beginTransaction()
      try {
        db.execSQL("DROP TABLE IF EXISTS results")
        db.execSQL("CREATE TABLE results (id TEXT PRIMARY KEY, gore REAL NOT NULL, adult REAL NOT NULL, encoded TEXT)")
        db.execSQL("CREATE INDEX encoded_lookup ON results(encoded) WHERE encoded IS NOT NULL")
        db.version = 13
        db.setTransactionSuccessful()
      } finally {
        db.endTransaction()
      }
      return db
    } catch (e: Throwable) {
      db.close()
      throw e
    }
  }

  private fun hasHistory(): Boolean =
    file.exists() && db.rawQuery("SELECT 1 FROM results LIMIT 1", null).use { it.moveToFirst() }

  /** 履歴が空の初回だけモデル準備と画像のデコードを並行する。呼び出しはモジュールで直列化する。 */
  fun inspectWithClassifier(files: List<File>, classifier: Lazy<SafetyClassifier>): Map<String, Double> {
    if (classifier.isInitialized() || hasHistory()) {
      return inspectFiles(files) { classifier.value.classify(it) }
    }
    val loading = CompletableFuture.supplyAsync({ classifier.value }) { task ->
      Thread(task, "ImageSafetyInit").start()
    }
    try {
      return inspectFiles(files) { loading.join().classify(it) }
    } finally {
      // デコード失敗時も初期化中のままモジュールの破棄へ進ませない。
      if (!loading.isDone) loading.join()
    }
  }

  /** ファイルが不変ならデコードとDB参照を省く。 */
  fun inspectFiles(files: List<File>, classify: (SafetyInput) -> FloatArray): Map<String, Double> {
    val source = sourceKey(files)
    if (source != null) recent.get(source)?.let { return it }
    val encoded = if (source != null) encodedKey(files, source) else null
    val cached = encoded?.let { lookup("encoded", it) }
    val result = if (cached != null) {
      check(source == sourceKey(files))
      cached
    } else {
      // モジュール内で直列実行する。判定を終えた配列はGC時に解放できる。
      val buffers = scratch.get() ?: SafetyBuffers().also { scratch = WeakReference(it) }
      buffers.reset()
      val frames = if (files.size == 1) sampleImage(files.first(), buffers)
        else files.map { SafetyInput(it, buffers, deferCenter = false) }
      try {
        if (source != null) check(source == sourceKey(files))
        inspect(frames, encoded, classify)
      } finally {
        frames.forEach { it.close() }
      }
    }
    if (source != null) recent.put(source, result)
    return result
  }

  /** 小さい原本は展開前に照合する。動画では各場面の長さと順序も含める。 */
  private fun encodedKey(files: List<File>, source: List<FileStamp>): String? {
    if (source.any { it.size !in 1L..1_048_576L } || source.sumOf { it.size } > 1_048_576L) return null
    val digest = MessageDigest.getInstance("SHA-256")
    for ((index, file) in files.withIndex()) {
      val size = source[index].size.toInt()
      digest.update((size ushr 16).toByte())
      digest.update((size ushr 8).toByte())
      digest.update(size.toByte())
      file.inputStream().use { stream ->
        var remaining = size
        while (remaining > 0) {
          val count = stream.read(readBuffer, 0, minOf(remaining, readBuffer.size))
          check(count > 0)
          digest.update(readBuffer, 0, count)
          remaining -= count
        }
      }
    }
    return android.util.Base64.encodeToString(digest.digest(), 2)
  }

  private fun lookup(column: String, key: String): Map<String, Double>? =
    db.rawQuery("SELECT gore,adult FROM results WHERE $column=?", arrayOf(key)).use {
      if (it.moveToFirst()) mapOf("gore" to it.getDouble(0), "adult" to it.getDouble(1)) else null
    }

  /** 同じ先頭画像の別動画を混同せず、いずれかの場面にある危険を拾う。 */
  private fun inspect(
    frames: List<SafetyInput>,
    encoded: String?,
    classify: (SafetyInput) -> FloatArray,
  ): Map<String, Double> {
    val input = frames.first()
    val key = if (frames.size == 1) input.key else {
      val sequence = frames.joinToString(":") { it.key }.toByteArray()
      "seq:" + android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(sequence), 2)
    }
    lookup("id", key)?.let {
      if (encoded != null) db.execSQL("UPDATE results SET encoded=? WHERE id=?", arrayOf(encoded, key))
      return it
    }
    val scores = frames.distinctBy { it.key }.map(classify).reduce { best, next ->
      floatArrayOf(maxOf(best[0], next[0]), maxOf(best[1], next[1]))
    }
    val gore = scores[0].toDouble()
    val adult = scores[1].toDouble()
    db.execSQL("INSERT INTO results(id,gore,adult,encoded) VALUES(?,?,?,?)", arrayOf(key, gore, adult, encoded))
    db.execSQL("DELETE FROM results WHERE rowid IN (SELECT rowid FROM results ORDER BY rowid DESC LIMIT -1 OFFSET 2048)")
    return mapOf("gore" to gore, "adult" to adult)
  }

  fun clear() {
    scratch.clear()
    recent.evictAll()
    db.execSQL("DELETE FROM results")
  }
  override fun close() {
    if (database.isInitialized()) db.close()
  }
}

/** 原本の差し替えと同じファイルへの上書きを区別する。ファイル名は保持しない。 */
private data class FileStamp(
  val device: Long, val inode: Long, val size: Long,
  val modified: Long, val modifiedNs: Long, val changed: Long, val changedNs: Long,
)

/** 動画は全サンプルの順序を含める。時刻の精度が低い環境や書き込み直後は画素照合に戻す。 */
private fun sourceKey(files: List<File>): List<FileStamp>? {
  if (Build.VERSION.SDK_INT < 27) return null
  val cutoff = System.currentTimeMillis() - 20
  return files.map { file ->
    val info = Os.stat(file.path)
    val modified = info.st_mtim
    val changed = info.st_ctim
    if (changed.tv_nsec == 0L || changed.tv_sec * 1000 + changed.tv_nsec / 1_000_000 >= cutoff) return null
    FileStamp(info.st_dev, info.st_ino, info.st_size, modified.tv_sec, modified.tv_nsec, changed.tv_sec, changed.tv_nsec)
  }
}
