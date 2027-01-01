package expo.modules.imagesafety

import android.app.ActivityManager
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import android.system.Os
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** アプリのキャッシュ内だけを読み取り、画像やURLは判定履歴に残さない。 */
class ImageSafetyModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val inspector = SafetyInspector {
    val app = context
    val lowRam = app.getSystemService(ActivityManager::class.java)?.isLowRamDevice != false
    loadSafetyClassifier(app.assets, lowRam)
  }

  override fun definition() = ModuleDefinition {
    Name("ImageSafety")
    OnCreate {
      appContext.reactContext?.let { removeLegacyHistory(it.noBackupFilesDir) }
    }
    AsyncFunction("prepare") Coroutine { ->
      withContext(Dispatchers.IO) { inspector.prepare() }
    }
    AsyncFunction("release") Coroutine { ->
      withContext(Dispatchers.IO) { inspector.release() }
    }
    AsyncFunction("inspect") Coroutine { paths: List<String> ->
      inspectPaths(paths, null)
    }
    AsyncFunction("inspectForDisplay") Coroutine { paths: List<String>, hideGore: Boolean ->
      inspectPaths(paths, hideGore)
    }
    OnDestroy {
      inspector.close()
    }
  }

  private suspend fun inspectPaths(paths: List<String>, hideGore: Boolean?) = withContext(Dispatchers.IO) {
    require(paths.size in 1..3)
    val files = paths.map {
      File(it).canonicalFile.also { file ->
        require(file.startsWith(context.cacheDir.canonicalFile) && file.isFile)
      }
    }
    inspector.inspect(files, hideGore)
  }
}

/** 旧版の判定DBと付随ファイルだけを削除する。失敗しても判定は続ける。 */
internal fun removeLegacyHistory(directory: File) {
  val file = File(directory, "image-safety-xs-v1.db")
  if (file.exists()) runCatching { SQLiteDatabase.deleteDatabase(file) }
}

/** 同時に到着した同じ依頼だけをまとめる。完了や失敗を通知する前に登録を外す。 */
internal class PendingInspections<K : Any> {
  private val tasks = ConcurrentHashMap<K, CompletableFuture<Map<String, Double>>>()

  fun submit(key: K, inspect: () -> Map<String, Double>): CompletableFuture<Map<String, Double>> {
    val task = CompletableFuture<Map<String, Double>>()
    val running = tasks.putIfAbsent(key, task)
    if (running != null) return running
    val result = try {
      inspect()
    } catch (failure: Throwable) {
      tasks.remove(key)
      task.completeExceptionally(failure)
      throw failure
    }
    tasks.remove(key)
    task.complete(result)
    return task
  }
}

/** 入力バッファを再利用する。開示状態や最終判定は保持しない。 */
internal class SafetyInspector(private val load: () -> SafetyClassifier) : AutoCloseable {
  @Volatile private var classifier: SafetyClassifier? = null
  private val pending = PendingInspections<Pair<List<FileStamp>, Boolean?>>()
  private val available = ArrayBlockingQueue<WeakReference<SafetyBuffers>>(2).apply {
    repeat(2) { add(WeakReference(null)) }
  }
  private val decodeLock = ReentrantReadWriteLock(true)
  private val lifecycle = ReentrantReadWriteLock(true)
  private var closed = false

  /** 読み取りロックを共有する2件が同時に初期化しないようにする。 */
  @Synchronized private fun model(): SafetyClassifier {
    check(!closed)
    return classifier ?: load().also { classifier = it }
  }

  fun prepare() {
    lifecycle.read { model() }
  }

  /** 処理中の推論が終了してから、セッションと入出力テンソルを手放す。 */
  fun release() = lifecycle.write {
    val previous = classifier ?: return@write
    classifier = null
    previous.close()
    if (!closed && Build.VERSION.SDK_INT >= 34) SafetyNative.trim()
  }

  /** 書き込み直後や変更時刻が粗いファイルは同一性を保証できないため、個別に調べる。 */
  fun inspect(files: List<File>, hideGore: Boolean? = null): Map<String, Double> {
    val source = sourceKey(files) ?: return inspectFiles(files, hideGore, null)
    return pending.submit(source to hideGore) { inspectFiles(files, hideGore, source) }.get()
  }

  /** 静止画だけ並列に展開し、アニメーションと動画の展開同士は重ねない。 */
  private fun inspectFiles(files: List<File>, hideGore: Boolean?, source: List<FileStamp>?): Map<String, Double> {
    val buffers = available.take().get() ?: SafetyBuffers()
    try {
      buffers.reset()
      val frames = if (files.size == 1) {
        val parallel = classifier?.allowOverlap == true
        sampleImage(files.first(), buffers, decodeLock, parallel)
      } else decodeLock.write {
        files.map { SafetyInput(it, buffers, deferCenter = false) }
      }
      try {
        return lifecycle.read {
          check(!closed)
          // 推論待ちの間に原本が差し替わった場合も判定不能にする。
          if (source != null) check(source == sourceKey(files))
          predict(frames, hideGore)
        }
      } finally {
        frames.forEach { it.close() }
      }
    } finally {
      available.add(WeakReference(buffers))
    }
  }

  /** 画像間の並行処理を許可し、各画像内の場面は順に判定する。 */
  private fun predict(frames: List<SafetyInput>, hideGore: Boolean?): Map<String, Double> {
    val model = model()
    val scores = model.classify(frames.first(), hideGore == true)
    for (i in 1 until frames.size) {
      if (displayReasonFixed(scores, hideGore)) break
      if ((0 until i).any { frames[it].samePixels(frames[i]) }) continue
      val next = model.classify(frames[i], hideGore == true)
      scores[0] = maxOf(scores[0], next[0])
      scores[1] = maxOf(scores[1], next[1])
    }
    return mapOf("gore" to scores[0].toDouble(), "adult" to scores[1].toDouble())
  }

  override fun close() = lifecycle.write {
    closed = true
    release()
  }
}

/** 非表示理由はグロを優先する。設定未指定の従来 API は全場面の最大値を返す。 */
internal fun displayReasonFixed(scores: FloatArray, hideGore: Boolean?): Boolean = when (hideGore) {
  true -> scores[0] >= GORE_THRESHOLD
  false -> scores[1] >= 0.5f
  null -> false
}

/** 原本の差し替えと同じファイルへの上書きを区別する。ファイル名は保持しない。 */
private data class FileStamp(
  val device: Long, val inode: Long, val size: Long,
  val modified: Long, val modifiedNs: Long, val changed: Long, val changedNs: Long,
)

/** 動画は全サンプルの順序を含める。デコード中のファイル差し替えを検出する。 */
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
