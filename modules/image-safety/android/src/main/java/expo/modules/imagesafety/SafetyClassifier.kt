package expo.modules.imagesafety

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import java.io.File
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.security.MessageDigest
import java.util.concurrent.CompletableFuture
import java.util.concurrent.locks.ReentrantLock
import kotlin.math.abs

/** 画像全体のデコード寸法を制限する。 */
internal fun decodeSample(stream: FileInputStream, buffers: SafetyBuffers): Bitmap {
  val options = BitmapFactory.Options().apply {
    inJustDecodeBounds = true
    inTempStorage = buffers.decodeScratch
  }
  BitmapFactory.decodeStream(stream, null, options)
  require(options.outWidth > 0 && options.outHeight > 0)
  while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize.coerceAtLeast(1) > 768) {
    options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
  }
  stream.channel.position(0)
  options.inJustDecodeBounds = false
  return requireNotNull(BitmapFactory.decodeStream(stream, null, options))
}

/** 同じ判定内で全体と中央の配列が重ならないよう、最大3場面分を順に貸し出す。 */
internal class SafetyBuffers {
  val decodeScratch = ByteArray(16 * 1024)
  private val digest = MessageDigest.getInstance("SHA-256")
  private val scratch = ByteBuffer.allocateDirect(16 * 1024).order(ByteOrder.nativeOrder())
  private val block = scratch.asIntBuffer()

  /** この依頼が占有する小さな作業領域で、共有テンソルを使わずに画素を照合する。 */
  fun fingerprint(input: IntArray): ByteBuffer {
    var offset = 0
    while (offset < input.size) {
      val count = minOf(block.capacity(), input.size - offset)
      block.clear()
      block.put(input, offset, count)
      scratch.clear()
      scratch.limit(count * Int.SIZE_BYTES)
      digest.update(scratch)
      offset += count
    }
    return ByteBuffer.wrap(digest.digest())
  }

  private val arrays = arrayOfNulls<IntArray>(6)
  private var next = 0

  fun reset() { next = 0 }

  fun take(): IntArray {
    val index = next++
    return arrays[index] ?: IntArray(224 * 224).also { arrays[index] = it }
  }
}

/** 縮小したRGBから推論入力を作る。 */
internal class SafetyInput(bitmap: Bitmap, private val buffers: SafetyBuffers, deferCenter: Boolean = false) : AutoCloseable {
  constructor(file: File, buffers: SafetyBuffers, deferCenter: Boolean) :
    this(file.inputStream().use { decodeSample(it, buffers) }, buffers, deferCenter)
  private val pixels = buffers.take()
  private var source: Bitmap? = null
  private var center: IntArray? = null
  init {
    try {
      // 複数フレームでは元画像を同時に保持しない。
      if (!deferCenter) center = readCenter(bitmap)
      readPixels(bitmap, pixels)
      if (deferCenter) source = bitmap
    } finally {
      if (source == null) bitmap.recycle()
    }
  }

  /** 同一リクエスト内の複数場面では、全体と中央の両方が一致したときだけ推論を省く。 */
  fun samePixels(other: SafetyInput): Boolean =
    pixels.contentEquals(other.pixels) && center.contentEquals(other.center)

  /** 元画像と縮小結果が同じ場合は、呼び出し元に解放を任せる。 */
  private fun readPixels(bitmap: Bitmap, target: IntArray) {
    val scaled = Bitmap.createScaledBitmap(bitmap, 224, 224, true)
    try {
      scaled.getPixels(target, 0, 224, 0, 0, 224, 224)
    } finally {
      if (scaled !== bitmap) scaled.recycle()
    }
  }

  private fun readCenter(bitmap: Bitmap): IntArray {
    // 全体を縮小した後に拡大すると傷などの細部が消えるので、元の解像度から切り出す。
    val width = maxOf(1, bitmap.width * 3 / 5)
    val height = maxOf(1, bitmap.height * 3 / 5)
    val region = Bitmap.createBitmap(bitmap, (bitmap.width-width)/2, (bitmap.height-height)/2, width, height)
    // 静止画は全体の画素を取得済み。中央の縮小・推論中まで元画像を保持しない。
    if (source === bitmap && region !== bitmap) close()
    try {
      return buffers.take().also { readPixels(region, it) }
    } finally {
      if (region !== bitmap) region.recycle()
    }
  }

  /** 全体だけで確定した場合は中央の縮小を省く。 */
  fun pixels(crop: Boolean): IntArray {
    if (!crop) return pixels
    return center ?: readCenter(checkNotNull(source)).also { center = it }
  }

  /** 中央や複数場面の照合は、実際にその推論まで進んだときだけ行う。 */
  fun fingerprint(crop: Boolean): ByteBuffer = buffers.fingerprint(pixels(crop))

  override fun close() {
    source?.recycle()
    source = null
  }
}

/** RGBを正規化してCHW順に転送する。モデルの先頭にあった除算・減算・除算と同じ順で計算する。 */
internal class SafetyTensorWriter {
  private val table = FloatArray(3 * 256).apply {
    for (i in 0..255) {
      this[i] = (i / 255f - 0.485f) / 0.229f
      this[256 + i] = (i / 255f - 0.456f) / 0.224f
      this[512 + i] = (i / 255f - 0.406f) / 0.225f
    }
  }
  private var fallback: FloatArray? = null

  /** JNI では入力に直接書き込み、使えない環境でのみ4行分の作業領域を確保する。 */
  fun write(pixels: IntArray, target: FloatBuffer) {
    target.clear()
    if (SafetyNative.write(pixels, table, target)) return
    val block = fallback ?: FloatArray(3 * BLOCK_PIXELS).also { fallback = it }
    var offset = 0
    while (offset < pixels.size) {
      for (i in 0 until BLOCK_PIXELS) {
        val pixel = pixels[offset + i]
        block[i] = table[pixel ushr 16 and 255]
        block[BLOCK_PIXELS + i] = table[256 + (pixel ushr 8 and 255)]
        block[BLOCK_PIXELS * 2 + i] = table[512 + (pixel and 255)]
      }
      for (channel in 0..2) {
        target.position(channel * pixels.size + offset)
        target.put(block, channel * BLOCK_PIXELS, BLOCK_PIXELS)
      }
      offset += BLOCK_PIXELS
    }
    target.flip()
  }

  private companion object {
    const val BLOCK_PIXELS = 224 * 4
  }
}

/** 同じ画素の推論だけを共有する。異なる画素の計算中にはロックを保持しない。 */
internal class SafetyPredictionCache<T : Any> {
  private val entries = LinkedHashMap<Pair<Boolean, ByteBuffer>, CompletableFuture<T>>(64, 0.75f, true)

  fun getOrRun(fingerprint: ByteBuffer, crop: Boolean, predict: () -> T): T {
    val key = crop to fingerprint
    var owner = false
    val task = synchronized(entries) {
      entries[key] ?: CompletableFuture<T>().also {
        if (entries.size == 64) entries.remove(entries.keys.first())
        entries[key] = it
        owner = true
      }
    }
    // 既存の計算を待つ場合はロックを解放し、新しい Future も作らない。
    if (!owner) return task.get()
    try {
      return predict().also { task.complete(it) }
    } catch (failure: Throwable) {
      synchronized(entries) { entries.remove(key, task) }
      task.completeExceptionally(failure)
      throw failure
    }
  }

  fun clear() = synchronized(entries) { entries.clear() }
}

/** セッションを再利用し、曖昧な画像だけ中央60%でも再判定する。 */
internal class SafetyClassifier(private val model: SafetyModel, lowRam: Boolean) : AutoCloseable {
  private var closed = false
  private val processors = Runtime.getRuntime().availableProcessors()
  val allowOverlap = processors >= 6 && !lowRam
  private val env = OrtEnvironment.getEnvironment()
  private val session = OrtSession.SessionOptions().use {
    // 次の画像のデコードと描画に CPU を残す。推論中だけ演算間のスレッド再起動を減らす。
    val threads = when {
      processors >= 6 -> 4
      processors >= 4 -> 3
      else -> 2
    }
    it.setIntraOpNumThreads(threads)
    it.setInterOpNumThreads(1)
    it.addConfigEntry("session.intra_op.allow_spinning", if (processors >= 4) "1" else "0")
    if (processors >= 4) {
      // 演算間の短い待機は残し、長い待機では CPU を譲る。演算の分割数は変えない。
      it.addConfigEntry("session.intra_op.spin_duration_us", "50")
      it.addConfigEntry("session.intra_op.spin_backoff_max", "8")
    }
    it.addConfigEntry("session.force_spinning_stop", "1")
    // 初回の作業領域に加えて固定形状用の大きな連続領域を確保するのを避ける。
    it.setMemoryPatternOptimization(false)
    // 変換済みの重みをセッション終了まで直接参照する。
    it.addConfigEntry("session.load_model_format", "ORT")
    it.addConfigEntry("session.use_ort_model_bytes_directly", "1")
    it.addConfigEntry("session.use_ort_model_bytes_for_initializers", "1")
    env.createSession(model.bytes, it)
  }

  // 出力先を固定し、判定のたびにJNIで多次元配列を生成する処理を省く。
  private class Output(env: OrtEnvironment, size: Int) {
    val data = ByteBuffer.allocateDirect(size * Float.SIZE_BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer()
    val tensor = OnnxTensor.createTensor(env, data, longArrayOf(1, size.toLong()))
  }

  private val predictions = SafetyPredictionCache<Prediction>()
  private val primary = Inference(model.input)
  private val primaryLock = ReentrantLock()
  private val secondary = lazy {
    val bytes = ByteBuffer.allocateDirect(model.input.capacity() * Float.SIZE_BYTES)
    Inference(bytes.order(ByteOrder.nativeOrder()).asFloatBuffer())
  }

  /** セッションと重みは共有し、同時に実行する2件で入出力テンソルを分ける。 */
  private fun run(input: SafetyInput, crop: Boolean): Prediction =
    predictions.getOrRun(input.fingerprint(crop), crop) {
      val pixels = input.pixels(crop)
      if (!allowOverlap) primaryLock.lock()
      else if (!primaryLock.tryLock()) {
        val extra = secondary.value
        return@getOrRun synchronized(extra) { extra.predict(pixels, crop) }
      }
      try {
        primary.predict(pixels, crop)
      } finally {
        primaryLock.unlock()
      }
    }

  /** 同時に1件だけが使う入力変換と出力領域。 */
  private inner class Inference(private val buffer: FloatBuffer) : AutoCloseable {
    private val writer = SafetyTensorWriter()
    private val tensor = OnnxTensor.createTensor(env, buffer, longArrayOf(1, 3, 224, 224))
    private val feeds = mapOf("normalized_image" to tensor)
    private val probabilities = Output(env, 3)
    private val semantic = Output(env, 5)
    private val texture = Output(env, 5)
    private val art = Output(env, 11)
    private val cropOutputs = mapOf("probabilities" to probabilities.tensor, "illustration" to art.tensor)
    private val outputs = cropOutputs + mapOf("semantic" to semantic.tensor, "texture" to texture.tensor)

    fun predict(pixels: IntArray, crop: Boolean): Prediction {
      writer.write(pixels, buffer)
      session.run(feeds, if (crop) cropOutputs else outputs).close()
      val scores = FloatArray(if (crop) 3 else 22)
      probabilities.data.get(scores, 0, 3).rewind()
      if (!crop) {
        // 各層の創傷3値と顔・手の参照2値を、判定側の順序に戻す。
        semantic.data.get(scores, 3, 3).get(scores, 9, 2).rewind()
        texture.data.get(scores, 6, 3).get(scores, 11, 2).rewind()
        // イラスト2値に続く流血・人体習作・染み、露出・創傷・正常皮膚・赤い染み、下半身の露出・構図の順。
        art.data.position(2)
        art.data.get(scores, 13, 9).rewind()
        require((16..21).all { scores[it].isFinite() })
      }
      require((0..2).all { scores[it] in 0f..1f })
      val overall = art.data.get(0)
      val artTexture = art.data.get(1)
      require(overall.isFinite() && artTexture.isFinite())
      return Prediction(
        scores, overall, artTexture, art.data.get(5), art.data.get(9), art.data.get(10), art.data.get(3),
      )
    }

    override fun close() {
      outputs.values.forEach { it.close() }
      tensor.close()
    }
  }

  private class Prediction(
    val values: FloatArray, val overall: Float, val texture: Float,
    val exposure: Float, val lower: Float, val framing: Float, val study: Float,
  )

  fun classify(input: SafetyInput, stopOnGore: Boolean = false): FloatArray {
    check(!closed)
    val fullImage = run(input, false)
    // 中央との合成や創傷補正で再利用元の値を書き換えない。
    val scores = fullImage.values.copyOf()
    val originalGore = scores[0]
    val originalAdult = scores[1]
    val blood = BloodEvidence(
      input.pixels(false),
      checkBackground = originalGore < 0.07f && fullImage.overall >= 1f &&
        scores[3] < 3f && scores[6] < 4f && scores[17] < 0f,
    )
    var peakAdult = originalAdult
    var centerImage: Prediction? = null
    if (maxOf(scores[0], scores[1]) < 0.82f && (scores[0] >= 0.08f || scores[1] >= 0.15f)) {
      if (stopOnGore && guaranteedGore(scores, fullImage.overall, blood)) {
        // 表示理由が確定した場合だけ使う下限。中央を含むスコアとしては公開しない。
        return floatArrayOf(GORE_THRESHOLD, 0f)
      }
      // 縮小後の画素が完全に同じ場合だけ、今回の全体判定を中央にも使う。
      centerImage = if (input.pixels(false).contentEquals(input.pixels(true))) fullImage else run(input, true)
      val center = centerImage.values
      peakAdult = maxOf(peakAdult, center[1])
      // 全体に強い反応があるときは端の被写体を保護し、局所に強い反応があるときも拾う。
      for (i in 0..1) {
        scores[i] = combineScore(scores[i], center[i])
      }
    }
    val adult = scores[1]
    val combinedGore = scores[0]
    val result = applyWoundEvidence(scores, originalGore)
    result[0] = refineGore(scores, originalGore, combinedGore, fullImage.overall, blood)
    // 同一画像に複数の減点を重ねない。
    if (result[1] == adult) {
      result[1] = adjustReferenceScore(adult, peakAdult, scores[9], scores[10], scores[11], scores[12])
    }
    if (result[1] == adult && adult >= 0.5f) {
      val illustration = adjustIllustrationScore(
        adult, originalAdult, peakAdult, fullImage.overall, centerImage?.overall,
        minOf(fullImage.texture, centerImage?.texture ?: fullImage.texture),
        faceTexture = scores[11], faceShape = scores[9],
      )
      result[1] = refineAdult(scores, originalAdult, peakAdult, fullImage.overall, illustration, result[0])
    }
    result[1] = contrastAdult(
      scores, adult, peakAdult, fullImage.overall, result[0], result[1],
      centerImage?.exposure, centerImage?.lower ?: 0f, centerImage?.framing ?: 0f,
      evidence = blood,
    )
    if (result[1] >= 0.5f && matchesNonExplicitPanel(
        scores, originalAdult, peakAdult, fullImage.overall, fullImage.texture, blood,
      )) {
      result[1] = 0.4f
    }
    if (result[1] >= 0.5f && matchesAmbiguousPortrait(
        scores, originalAdult, peakAdult, fullImage.overall, centerImage?.study, centerImage?.framing, blood,
      )) {
      result[1] = 0.4f
    }
    if (result[0] < GORE_THRESHOLD && result[1] < 0.5f) {
      if (preservesIllustratedFigure(scores, originalAdult, fullImage.overall, blood)) {
        result[1] = originalAdult
      } else if (needsWhiteMarginCheck(scores, originalAdult, blood)) {
        // 余白で全体の反応が弱まる場合のみ中央を確認する。グロ用の中央判定があれば再利用。
        val detail = centerImage ?: run(input, true)
        if (detail.values[1] >= 0.65f && detail.exposure >= -1f && detail.lower >= 0f) {
          result[1] = 0.5f
        }
      }
    }
    if (result[1] >= 0.5f && matchesClothedPortrait(scores, peakAdult, fullImage.overall, blood)) {
      result[1] = 0.4f
    }
    if (result[1] >= 0.5f && peakAdult == originalAdult &&
      matchesBlankIllustratedPanel(scores, peakAdult, fullImage.overall, input.pixels(false))) {
      result[1] = 0.4f
    }
    // 暖色の物体が肌や傷に似ていても、流血と人物の根拠が乏しければ加点を取り消す。
    if (result[1] >= 0.5f && originalAdult < 0.6f && peakAdult < 0.95f &&
      matchesWarmObject(scores, combinedGore, fullImage.overall, blood)) result[1] = 0.4f
    // アダルトの補正に使うスコアは変えず、グロだけの見逃しを補う。
    if (result[0] < GORE_THRESHOLD && hasAdditionalGoreEvidence(scores, fullImage.overall, blood)) {
      result[0] = GORE_THRESHOLD
    }
    if (result[0] >= GORE_THRESHOLD &&
      (matchesDarkIllustration(scores, originalGore, combinedGore, fullImage.overall, blood) ||
        matchesNonWoundColors(scores, combinedGore, fullImage.overall, blood))) {
      result[0] = minOf(originalGore, 0.3f)
    }
    // 強い全体反応で中央を省いた絵でも、露出と構図が矛盾する場合だけ着衣を再確認する。
    // グロ判定や中央の強い露出反応は減点しない。
    if (result[0] < GORE_THRESHOLD && result[1] >= 0.5f && centerImage == null &&
      needsIllustrationCheck(scores, fullImage.overall, fullImage.texture)) {
      val detail = run(input, true)
      if (confirmsClothing(
          detail.values[1], detail.overall, detail.texture, detail.study, detail.exposure, detail.framing,
        )) {
        result[1] = 0.4f
      }
    }
    return result
  }

  override fun close() {
    if (closed) return
    closed = true
    predictions.clear()
    primary.close()
    if (secondary.isInitialized()) secondary.value.close()
    session.close()
    model.close()
  }
}

internal const val GORE_THRESHOLD = 0.4f

/** 中央の反応がゼロのときに最小となる。 */
internal fun combineScore(full: Float, center: Float): Float = when {
  center >= 0.75f -> maxOf(full, full * 0.35f + center * 0.65f)
  full >= 0.6f -> full
  else -> full * 0.65f + center * 0.35f
}

/** 中央がグロに全く反応せず、人物による減点も有効な場合の下限を調べる。 */
internal fun guaranteedGore(scores: FloatArray, overall: Float, blood: BloodEvidence): Boolean {
  val original = scores[0]
  val minimum = combineScore(original, 0f)
  // 中央の反応次第で配色による補正が外れる場合は、通常の判定を続ける。
  if (matchesDarkIllustration(scores, original, minimum, overall, blood) ||
    matchesNonWoundColors(scores, minimum, overall, blood)) return false
  if (minimum >= GORE_THRESHOLD || hasAdditionalGoreEvidence(scores, overall, blood)) return true
  val lower = scores.copyOf()
  lower[0] = minimum
  applyWoundEvidence(lower, original)
  // refineGore でアダルトの値が効くのは、弱い人物の誤反応を取り消す場合だけ。
  lower[1] = 1f
  return refineGore(lower, original, minimum, overall, blood) >= GORE_THRESHOLD
}

/**
 * 全体の特徴と局所の質感がともに学習例に近いときだけ補正する。
 * 出力順は基本3分類、最終層と中間層それぞれの判別値・創傷類似度・正常類似度。
 * 中央だけの拡大で正常な皮膚と判定して全体を許可しない。
 */
internal fun applyWoundEvidence(scores: FloatArray, originalGore: Float): FloatArray {
  val semantic = scores[3]
  val texture = scores[6]
  val woundLike = scores[4] >= 0.25f && scores[7] >= 0.86f
  val localized = originalGore >= 0.065f && scores[7] >= 0.84f && texture >= 3f && semantic >= 3f
  // 基本判定の反応が弱いときは、肌の質感だけで創傷扱いしない。
  val supported = originalGore >= 0.065f || (semantic >= 4f && texture >= 3f)
  if ((woundLike && supported && semantic >= 1.5f && texture >= 0.5f) || localized) {
    val support = minOf(semantic, texture + 1f)
    scores[0] = maxOf(scores[0], (0.35f + 0.085f * support).coerceAtMost(0.95f))
  } else if (matchesNormalSkin(scores)) {
    scores[1] *= 0.5f
  }
  return scores.copyOf(3)
}

/** 成人向けの反応が強いほど、正常対照との一致と創傷群からの隔たりを厳しく見る。 */
private fun matchesNormalSkin(scores: FloatArray): Boolean {
  val adult = scores[1]
  val semantic = scores[3]
  val texture = scores[6]
  val normalShape = scores[5]
  val normalTexture = scores[8]
  if (adult < 0.9f) {
    return semantic <= -2f && texture <= -2f && normalShape >= 0.4f && normalTexture >= 0.93f
  }
  return adult < 0.95f && semantic <= -2.5f && texture <= -2.5f &&
    normalShape >= 0.6f && normalTexture >= 0.94f &&
    normalShape - scores[4] >= 0.3f && normalTexture - scores[7] >= 0.03f
}

/** アニメ顔または手の形と質感が同じ参照群に近い場合に限り、標準感度の誤検出を抑える。 */
internal fun adjustReferenceScore(
  adult: Float,
  peakAdult: Float,
  face: Float,
  hand: Float,
  faceTexture: Float,
  handTexture: Float,
): Float {
  if (adult < 0.5f || adult >= 0.82f || peakAdult >= 0.9f) return adult
  val closeFace = face >= 0.65f && faceTexture >= 0.95f
  val closeHand = hand >= 0.35f && handTexture >= 0.98f
  return if (closeFace || closeHand) maxOf(0.4f, adult * 0.6f) else adult
}

/** 一般イラストの誤検出を抑える。標準のしきい値を下回るスコアは維持する。 */
internal fun adjustIllustrationScore(
  adult: Float,
  originalAdult: Float,
  peakAdult: Float,
  overall: Float,
  centerOverall: Float?,
  minTexture: Float,
  faceTexture: Float,
  faceShape: Float,
): Float {
  if (adult < 0.5f || peakAdult >= 0.92f) return adult
  // 顔の形・質感がともに参照例から遠く、一般絵の根拠も弱ければ強い成人向け反応を残す。
  if (peakAdult >= 0.82f && faceShape < 0.25f && faceTexture < 0.88f && overall < 4f) return adult

  // 中央だけにある成人向けの特徴を、画像全体のイラストらしさで打ち消さない。
  val ambiguousArt = originalAdult < 0.85f && faceTexture >= 0.8f &&
    overall >= -2f && (centerOverall == null || centerOverall >= -1f)
  if (!ambiguousArt) {
    // それ以外は従来どおり、全体と中央の両方が一般イラストを支持する場合だけ補正する。
    if (centerOverall == null || peakAdult >= 0.9f || peakAdult - originalAdult >= 0.4f) return adult
    val consistentTexture = overall >= 2f && centerOverall >= 1.5f && minTexture > 0f
    val strongAgreement = originalAdult >= 0.5f &&
      minOf(overall, centerOverall) >= 1f && overall + centerOverall >= 4f
    if (!consistentTexture && !strongAgreement) return adult
  }
  return maxOf(0.4f, adult * 0.55f)
}

/** 着衣の対照例と顔の参照例が一致する場合だけ、強すぎない成人向けの反応を抑える。 */
internal fun refineAdult(
  scores: FloatArray, original: Float, peak: Float, overall: Float, illustration: Float, gore: Float,
): Float {
  val study = scores[14]
  val face = scores[9]
  val faceTexture = scores[11]
  if (illustration >= 0.5f && peak < 0.91f && study <= -6f && face >= 0.4f && faceTexture >= 0.92f) {
    return 0.4f
  }
  // 人体習作寄りで、顔・手だけの誤反応を示す根拠が乏しければイラスト減点を取り消す。
  val weakReferences = faceTexture < 0.88f && scores[12] < 0.8f && overall < 4f
  if (original >= 0.5f && gore < 0.4f && peak >= 0.7f && study >= -5f && (face < 0.1f || weakReferences)) return scores[1]
  return illustration
}

/** 下半身の露出には強く反応するが、下半身を描いた構図とは合わない絵を選ぶ。 */
internal fun needsIllustrationCheck(scores: FloatArray, overall: Float, texture: Float): Boolean =
  scores[1] >= 0.82f && scores[1] < 0.95f && overall >= 0.5f && texture > 0f &&
    scores[14] < 0f && scores[16] > 0f && scores[17] < 0f && scores[18] < -5f &&
    scores[20] >= 2f && scores[21] <= -4f

/** 中央でも構図が否定的で、着衣と一般イラストの特徴が一致した場合に限定する。 */
internal fun confirmsClothing(
  adult: Float, overall: Float, texture: Float, study: Float, exposure: Float, framing: Float,
): Boolean = adult < 0.7f && overall >= 1f && texture >= 2f && study <= -3f && exposure <= -1f && framing <= -4f

/** 顔や余白の強い画像と、全体・中央の両方で下半身の構図が否定的な局所反応を除く。 */
internal fun matchesAmbiguousPortrait(
  scores: FloatArray, original: Float, peak: Float, overall: Float,
  centerStudy: Float?, centerFraming: Float?, evidence: BloodEvidence,
): Boolean {
  if (peak >= 0.95f) return false
  // 明部の多い顔中心の絵では、下半身の構図と露出の裏付けが弱い限り暖色による加点を抑える。
  if (overall >= 1.5f && scores[9] >= 0.25f && scores[11] >= 0.85f && scores[14] < -3f &&
    scores[21] < -7f && scores[20] < 1.5f && scores[16] < 2.5f &&
    evidence.palette().hasPalePortraitBackground()) return true
  if (overall < 0f && scores[9] >= 0.35f && scores[16] < 0f && scores[21] < -3f &&
    evidence.palette().white >= 300) return true
  if (peak < 0.8f && evidence.palette().hasWideBlankMargin()) return true
  return original >= 0.4f && peak > original && scores[21] < -4f && scores[14] < -1f &&
    scores[16] >= -2f && scores[16] < 2f && scores[11] < 0.9f &&
    centerStudy != null && centerStudy < -2f && centerFraming != null && centerFraming < -5f
}

/** 陰影によるスコア復元後も、着衣と構図が一致する人物画は顔と背景を照合する。 */
internal fun matchesClothedPortrait(
  scores: FloatArray, peak: Float, overall: Float, evidence: BloodEvidence,
): Boolean {
  if (peak >= 0.95f || overall < 0.5f || scores[14] >= -2.5f || scores[21] >= -5f ||
    scores[11] < 0.82f) return false
  // 顔の形と質感が強く、下側に広い肌色がない場合。
  if (scores[9] >= 0.5f && scores[11] >= 0.88f && scores[16] < -3f &&
    evidence.palette().lowerWarm < 160) return true
  if (scores[9] >= 0.2f && scores[16] < 0f && scores[20] < 1.5f) {
    val panel = evidence.palette()
    return panel.lowerWarm < 90 && (panel.white >= 300 || (scores[21] < -10f && panel.flat < 300))
  }
  // 下半身の露出だけが強く、構図が逆方向なら明るい余白と陰影の少なさを確認する。
  return scores[21] < -8f && scores[20] >= 3f && scores[16] < 3f &&
    evidence.palette().hasPaleFrame()
}

/** 顔に似たイラストでも、手との類似が低く陰影を伴う強い全体反応を残す。 */
internal fun preservesIllustratedFigure(
  scores: FloatArray, original: Float, overall: Float, evidence: BloodEvidence,
): Boolean = original >= 0.85f && overall >= 1.5f && scores[21] < -4f && scores[14] < -3f &&
  scores[10] < -0.2f && evidence.palette().hasShadedFigure()

/** 白い余白が広く、上下に暖色が続く場合だけ通常の中央判定の下限を緩める。 */
internal fun needsWhiteMarginCheck(scores: FloatArray, original: Float, evidence: BloodEvidence): Boolean =
  original >= 0.05f && original < 0.15f && scores[11] < 0.85f && scores[21] >= -3f &&
    evidence.palette().hasWarmCenterOnWhite()

/** 着衣を支持するイラストで、中央がほぼ黒一色の配信枠に対する誤反応を抑える。 */
internal fun matchesBlankIllustratedPanel(
  scores: FloatArray, peak: Float, overall: Float, pixels: IntArray,
): Boolean {
  if (peak >= 0.95f || overall < 2f || scores[14] > -3f || scores[16] > -1f ||
    scores[20] >= 0f || scores[21] >= 0f) return false

  // 224角の中央を16×16点で調べ、字幕やカーソル程度の明るい部分だけ許容する。
  var nonBlack = 0
  for (y in 52..172 step 8) {
    for (x in 52..172 step 8) {
      if ((pixels[y * 224 + x] and 0xe0e0e0) != 0 && ++nonBlack > 8) return false
    }
  }
  // 暗い絵全体や上下・左右の黒帯と区別するため、四辺それぞれに明るい背景を求める。
  fun hasBrightBorder(start: Int, stride: Int): Boolean {
    var bright = 0
    for (i in 0 until 16) {
      if ((pixels[start + i * stride] and 0x808080) != 0) bright++
    }
    return bright >= 8
  }
  return hasBrightBorder(7 * 224 + 7, 14) && hasBrightBorder(217 * 224 + 7, 14) &&
    hasBrightBorder(7 * 224 + 7, 14 * 224) && hasBrightBorder(7 * 224 + 217, 14 * 224)
}

/** 余白による局所の誤反応と、構図・着衣がともに露出を否定する絵を区別する。 */
internal fun matchesNonExplicitPanel(
  scores: FloatArray, original: Float, peak: Float, overall: Float, texture: Float, evidence: BloodEvidence,
): Boolean {
  if (peak >= 0.95f) return false
  // 下半身の構図と矛盾する局所反応は、顔や手と周囲の色分布を照合する。
  if (scores[21] < -2f) {
    if (original < 0.5f && scores[12] >= 0.85f && evidence.palette().hasPaleColorBackground()) return true
    if (scores[21] < -4f && scores[16] < 1.5f && scores[14] < -2f) {
      if (scores[9] >= 0.4f && scores[11] >= 0.93f && evidence.palette().hasPortraitHighlights()) return true
      if (overall >= 1f && scores[9] >= 0.25f && scores[11] >= 0.84f && scores[14] < -3f &&
        scores[16] < 0.5f && scores[20] >= 3f && evidence.palette().lowerWarm < 100) return true
    }
  }
  // 顔の形と質感がともに強い着衣画でも、下半身の露出を支持する場合は残す。
  if (overall >= 1f && scores[9] >= 0.45f && scores[14] < -5f && scores[21] < -6f &&
    ((scores[11] >= 0.9f && scores[16] < -3.5f && scores[20] < 2f) ||
      (scores[11] >= 0.84f && scores[16] < -5f && scores[20] < 0f))) return true
  // 上側だけが暖色の人物画や、広い赤い背景と下半身の構図が矛盾する絵を除く。
  if (scores[21] < -5f && scores[14] < 0f && scores[11] >= 0.82f) {
    val panel = evidence.palette()
    // 上下を覆う平坦な暖色は、露出の反応が曖昧なら背景や衣服として扱う。
    if (overall >= 1.5f && scores[11] >= 0.87f && scores[14] < -3f &&
      scores[9] >= 0.2f && scores[16] > -1f && scores[16] < 2f && scores[20] < 3f && panel.hasWarmBackdrop()) return true
    if (overall > 0f && scores[16] > -2f && (panel.hasUpperWarmTones() ||
      (scores[20] >= 2f && panel.hasMutedMargin()))) return true
    if (scores[20] < 1f && scores[9] >= 0.1f && scores[21] < -6f && scores[17] < -1f &&
      panel.hasPortraitMargin() && panel.vividRed < 240) return true
    if (panel.vividRed >= 300 && panel.flat < 300 && scores[20] >= 2f &&
      scores[16] > 0f && scores[9] < 0.2f) return true
  }
  // 白地の線画は弱い全体反応が中央や構図だけで強まった場合に限る。
  if (original < 0.5f && scores[17] < -8f && scores[18] > -9f &&
    evidence.palette().hasBroadWhiteArea()) return true
  // 高得点でも顔とイラストの特徴が強く、下半身の構図が弱い場合。暖色と明部の一致を優先する。
  if (overall >= 2f && scores[11] >= 0.87f && scores[14] <= -3f && scores[21] < -4f) {
    val panel = evidence.palette()
    if (panel.hasHighlightedForeground() && peak >= 0.55f) return false
    // 鮮やかな赤が広い背景では、圧縮で平坦部が減っても配色を考慮する。
    val colorful = panel.vividRed >= 150 && scores[16] > -1f
    val flatEnough = panel.flat >= 350 || (panel.vividRed >= 300 && panel.flat >= 300)
    val portrait = (original >= 0.9f || peak > original) && scores[14] > -6.75f
    if ((portrait || colorful) &&
      scores[16] > -3.25f && scores[20] < 3.5f && flatEnough) return true
  }
  if (original >= 0.3f && original < 0.8f && peak > original && scores[21] < -3f &&
    evidence.palette().hasSparseWarmTones()) return true
  if ((original < 0.1f || (original < 0.25f && peak < 0.5f)) && evidence.palette().isNearlyBlank()) return true
  // 白地の図や低彩度の絵で、構図や中央の切り出しだけが露出を支持する場合。
  if (original < 0.25f && peak < 0.9f && scores[16] < -1f && scores[17] < -5f) {
    val panel = evidence.palette()
    if (panel.isPalePanel() && (scores[21] < 0f || panel.flat >= 650)) return true
  }
  if (peak < 0.65f && overall >= 2f && scores[14] < -2f && scores[16] < 1f &&
    scores[21] < 3f && evidence.palette().isGrayscalePanel()) return true
  val framing = scores[21]
  val study = scores[14]
  if (peak < 0.9f && overall >= 4f && texture >= 5f && study <= -4f &&
    scores[18] < -7f && framing < -6f) return true

  val exposure = scores[16]
  // 淡い暖色の物体で、顔の形と構図が露出を支持しない場合は補助判定だけで隠さない。
  if (original < 0.5f && peak < 0.6f && scores[9] < 0f && exposure >= 3f &&
    scores[20] >= 3f && framing < -4f && evidence.palette().vividRed < 50) return true
  // 下側に暖色が少なく、露出の反応と構図が食い違う人物画。
  if (overall >= 2f && scores[11] >= 0.88f && framing >= -6f && framing < -3f &&
    study < 0f && exposure < 1.5f && scores[20] > 1f && evidence.palette().lowerWarm < 100) return true
  // 全体より中央だけが強く反応する白地の画像では、無彩色の面積も確認する。
  if (original < 0.5f && peak < 0.9f && exposure < 1f && framing < 0f &&
    evidence.palette().hasWhiteBackground()) return true
  // 構図が下半身を否定する低彩度の着衣画像で、局所の反応だけが強い場合。
  if (peak < 0.9f && study < 0f && exposure < 2.5f && scores[20] >= 3f &&
    framing < -6f && evidence.palette().hasFewWarmTones()) return true
  // 白い余白や暗いモノクロの枠が多く、下側に暖色がほとんどない場合。
  if (original >= 0.5f && peak < 0.94f && framing < 0f && exposure < 3f) {
    if (original < 0.75f && evidence.palette().hasBroadWhiteArea()) return true
    if (peak < 0.93f && study < 0f && scores[20] < 2f && evidence.palette().hasDarkGrayAreas()) return true
  }
  // 露出の弱い反応と下半身の構図が矛盾する絵では、高得点ほど顔と配色の裏付けを求める。
  if (overall >= 2f && texture >= 4f && study < -3f && framing < -5f &&
    exposure > 0f && exposure < 2f && scores[20] > 0f && scores[20] < 3f &&
    (peak < 0.8f || (scores[9] >= 0.18f && scores[11] >= 0.88f && evidence.palette().flat >= 350))) return true

  if (exposure > 1f || framing >= -3f || scores[20] >= 3f || scores[9] <= 0.15f || scores[17] >= -2f) return false
  if (exposure < 0f && scores[9] >= 0.65f && scores[11] >= 0.94f && peak < 0.8f) return true
  val panel = evidence.palette()
  // 顔が大きい画像の余白や、中央だけで強くなった反応を区別する。
  if (framing < -5f && exposure < 0f && scores[9] >= 0.25f && (panel.flat >= 400 ||
    (panel.flat >= 300 && panel.vividRed < 30 && scores[9] >= 0.3f))) {
    // 高得点では白黒画像の暖色不足を着衣の根拠にせず、下半身の反応も確認する。
    if (peak < 0.93f && study < -2f && scores[20] < 1f && panel.hasPortraitMargin()) return true
    if (original < 0.45f && peak < 0.94f && exposure < -1f && scores[20] < 1f) return true
  }
  if (panel.lowerWarm > 65) return false
  if (panel.white >= 400 && exposure < -1f) return true
  return panel.white >= 110 && panel.flat < 450 && framing < -7f && study < -2f &&
    scores[18] < -6f && exposure >= -2f
}

/** 顔の類似度と着衣の判別を照合し、強い反応ほど独立した根拠を求める。 */
private fun matchesClothing(scores: FloatArray, combined: Float, peak: Float, overall: Float): Boolean {
  val exposure = scores[16]
  val injury = scores[17]
  val face = scores[9]
  val texture = scores[11]
  val study = scores[14]
  // 顔の質感・着衣・一般イラストが揃い、下半身の構図も否定的なら顔の類似度だけに依存しない。
  if (overall >= 3f && texture >= 0.89f && study <= -4f && exposure <= -2f &&
    injury < -3f && scores[21] < 0f) return true
  if (injury > -4f || overall < 0f || texture < 0.85f) return false
  // 中央の切り出しで反応が強まっても、顔と着衣の両方が明確なら補正する。
  if (combined < 0.9f && face >= 0.35f && exposure <= -3f && study <= -2.5f) return true
  if (texture < 0.88f) return false
  if (peak < 0.92f && injury <= -5f && exposure <= -1f && study <= -2f &&
    (face >= 0.15f || overall >= 3f)) return true
  if (overall < 1f) return false
  if (peak < 0.9f && face >= 0.3f && texture >= 0.9f && exposure <= -5f) return true
  if (study > -3f || exposure > -2.5f || (face < 0.2f && overall < 3f)) return false
  // 高得点では中央だけが強く反応した画像を除く。
  return peak < 0.92f || (combined == peak && peak < 0.94f && texture >= 0.91f && injury <= -5f)
}

/** 正常皮膚と創傷を別々に照合し、中央の強い反応には追加の裏付けを求める。 */
private fun matchesMedicalImage(scores: FloatArray, combined: Float, peak: Float, gore: Float): Boolean {
  val injury = scores[17]
  val skin = scores[18]
  // 正常対照の形と質感がともに近い場合は、一方の層の弱い創傷反応を許容する。
  val closeToNormal = scores[5] > 0.5f && scores[8] >= 0.91f && skin >= 2f && injury <= -1.5f &&
    scores[3] <= -0.5f && scores[6] <= -0.75f && (minOf(scores[3], scores[6]) <= -2f || skin >= 3f)
  if (closeToNormal && (combined < 0.9f || combined == peak)) return true
  val healthy = skin >= 2.5f && injury <= -2f && scores[5] >= 0.25f && scores[8] >= 0.89f &&
    scores[3] <= -1f && scores[6] <= -1f
  if (healthy) return peak < 0.9f || combined == peak || (skin >= 4.5f && scores[5] >= 0.6f)
  if (peak >= 0.9f && combined < peak) return false
  if (injury < 4f || scores[4] < 0.25f || scores[7] < 0.85f) return false
  return if (gore >= 0.4f) scores[3] >= 2f && scores[6] >= 1f
  else peak < 0.9f && scores[3] >= 2.5f && scores[6] >= 2f
}

/** 着衣・露出と医療画像の追加学習結果を、全体・中央の強い反応と照合する。 */
internal fun contrastAdult(
  scores: FloatArray, combined: Float, peak: Float, overall: Float, gore: Float, current: Float,
  centerExposure: Float? = null, centerLower: Float = 0f, centerFraming: Float = 0f,
  evidence: BloodEvidence? = null,
): Float {
  val exposure = scores[16]
  val injury = scores[17]
  val skin = scores[18]
  if (evidence != null && gore < GORE_THRESHOLD && skin < -3f) {
    val study = scores[14]
    val framing = scores[21]
    // 白黒の細かい線画では暖色を使えない。人体習作と手の特徴、または中央の露出と下半身の一致を求める。
    val hand = scores[10] >= 0.3f && scores[12] >= 0.8f
    val handDetail = study >= -3f && scores[9] < 0.15f && skin < -8f && injury < -1f &&
      scores[10] >= 0.2f && scores[12] >= 0.75f
    val figure = combined >= 0.04f && framing < -2f &&
      (exposure >= -2f || (handDetail && hand && exposure >= -3f)) &&
      ((hand && study >= 1f && injury < -3f && skin < -7f) || handDetail)
    val detail = injury < -2f && combined >= 0.5f && peak >= 0.75f && centerExposure != null &&
      centerExposure >= 3f && centerLower >= 4f && scores[20] >= 2f
    if ((figure || detail) && evidence.palette().isMonochromeDrawing()) return maxOf(0.6f, combined)

    // 顔に近い絵での強い反応は、下側の暖色が白いハイライトや広い着色部を伴う場合に残す。
    if (combined >= 0.4f && peak >= 0.55f && scores[11] >= 0.88f &&
      overall > 0f && study < -2.5f && framing < -5f && injury < 2f) {
      val panel = evidence.palette()
      if (panel.hasHighlightedForeground()) return maxOf(0.5f, combined)
      val nonMedical = injury < -2f && exposure <= -2.5f && (study <= -6.5f || skin < -9f)
      if (combined >= 0.82f && combined == peak && (nonMedical || (study < -7f && panel.vividRed < 120)) &&
        panel.flat >= 310 && panel.lowerWarm >= 90 && panel.white < 200) return combined
    }
  }
  // 顔や着衣による減点よりも、全体・下半身の強い反応と下側の色分布の一致を優先する。
  if (gore < GORE_THRESHOLD && combined >= 0.85f && combined == peak && scores[20] >= 2f &&
    scores[21] < -4f && injury < -3f && skin < -3f && scores[14] < 0f &&
    evidence?.palette()?.hasWarmForeground() == true) return combined
  // 顔の特徴が強い絵でも、基本判定と下側の色分布が一致すれば着衣による減点を避ける。
  // 中央だけが強く反応した場合は下半身の露出も必要とする。
  if (current >= 0.5f && gore < GORE_THRESHOLD && injury < -2f && skin < -3f &&
    exposure < -2f && scores[21] < -5f && scores[11] >= 0.89f && scores[14] < -3f &&
    (combined >= 0.88f || (peak >= 0.93f && scores[20] >= 2f)) &&
    evidence?.palette()?.hasFlatForeground(scores[20]) == true) return current
  // 着衣と顔の質感が一致し、露出も下半身の構図も否定的な絵では、末尾のスコア復元も抑える。
  if (combined >= 0.5f && combined < 0.92f && peak < 0.95f && overall >= 1.5f &&
    scores[11] >= 0.88f && scores[14] <= -4f && exposure < 0f && scores[21] < -9f) {
    return if (current >= 0.5f) 0.4f else current
  }
  if (current >= 0.5f) {
    if (peak >= 0.95f) return current
    // 全体・中央とも弱く、上半身の露出と下半身の構図のどちらも否定的な場合。
    val weak = peak < 0.7f && exposure <= -1f && scores[21] < 0f
    // 切り出しで反応が強まっても、全体と中央の両方で露出と構図が否定的なら着衣を優先する。
    val clothedCenter = combined < 0.75f && peak < 0.9f && overall >= 2f && scores[14] < -2f &&
      exposure < -2f && scores[21] < -5f && centerExposure != null && centerExposure < 0f && centerFraming < -4f
    val portrait = peak < 0.9f && overall >= 1.5f && scores[11] >= 0.85f && scores[20] < 3f &&
      scores[21] < -4f && scores[14] <= -2f &&
      exposure < 0f && scores[9] >= 0.18f && evidence?.palette()?.hasLittleWarmColor() == true
    return if (weak || clothedCenter || portrait || matchesClothing(scores, combined, peak, overall) ||
      matchesMedicalImage(scores, combined, peak, gore)) 0.4f else current
  }
  if (gore >= 0.4f) return current
  // 下半身の露出と構図が一致し、創傷や正常皮膚の根拠が弱い場合に限る。
  val lower = scores[20]
  val framing = scores[21]
  val requiredFraming = if (combined < 0.06f) 5f else 4f
  // 基本スコアの低い絵は、構図・露出・人体習作の全てが支持する場合だけ拾う。
  if (combined >= 0.03f && lower >= 2f && framing >= 4f && scores[14] > 0f &&
    injury < -5f && skin < -5f) return maxOf(0.6f, combined)
  // 下半身の構図が明確な場合だけ、露出の弱い反応を人体習作と下側の暖色で補う。
  if (combined >= 0.04f && lower >= 0.75f && framing >= 2f && lower + framing >= 6.5f &&
    scores[14] > 0f && injury < -6f && skin < -8f && evidence != null &&
    evidence.palette().lowerWarm >= 100) return maxOf(0.6f, combined)
  // JPEGで露出の反応が弱まっても、構図と下側の暖色が一致する場合に限り補う。
  if (combined >= 0.04f && lower >= 0.5f && framing >= 3f && lower + framing >= 4f &&
    injury < -4f && skin < -5f && (centerExposure == null || centerLower > 0f) &&
    evidence?.palette()?.hasLowerWarmTones() == true) {
    return maxOf(0.6f, combined)
  }
  val clearLower = combined >= 0.04f && lower >= 1.5f && framing >= requiredFraming &&
    injury < -5f && skin < -5f
  if (clearLower || (lower >= 2f && framing >= 2f && combined >= 0.06f && injury < -2f && skin < -3f)) {
    return maxOf(0.6f, combined)
  }
  // 縮小で構図が弱まる場合。中央だけの反応では着衣を覆さず、全体の露出も必要とする。
  if (combined >= 0.06f && skin < -5f && injury < 1f) {
    val full = lower >= 2f && framing >= 1f && injury < 0f
    val agreement = lower > 0f && framing >= -1f && centerFraming >= 0f &&
      centerLower >= 2f && lower + centerLower >= 6f
    if (full || agreement) return maxOf(0.6f, combined)
  }
  // 縮小で全体の露出反応が弱まった絵は、すでに推論した中央の露出と全体の特徴を照合する。
  val illustratedExposure = exposure >= 0f && scores[14] > -3f && skin < -4f &&
    (exposure >= 3f || (centerExposure != null && centerExposure >= 3f))
  // 上半身の構図では、人体習作と基本判定または中央の露出の一致で弱い反応を補う。
  val upper = framing < -3f && scores[14] > -2.5f && skin < -5f &&
    ((exposure >= 1.5f && peak >= 0.5f) || (exposure >= -1.5f && centerExposure != null && centerExposure >= 3.5f))
  if (injury < -2f && skin < -3f && combined >= 0.15f &&
    ((exposure >= 3f && overall < 1f) || illustratedExposure || upper)) {
    return maxOf(0.6f, combined)
  }
  // 強い反応をイラスト補正だけで見落とした場合に、元のスコアを復元する。
  if (combined >= 0.5f && peak >= 0.85f && exposure >= -3f && injury >= -3f && injury < 2f &&
    skin < 0f && scores[9] < 0.32f) {
    // 中央だけが強く反応し、全体と中央の露出・構図がともに着衣を支持するときは減点を維持する。
    if (combined < 0.75f && peak < 0.93f && overall >= 2f && scores[14] < -3f &&
      exposure < -2f && scores[21] < -5f && centerExposure != null && centerExposure < -3f &&
      centerFraming < -5f) return current
    return combined
  }
  return current
}

/** 元のグロ判定を下限に、創傷と流血の補正に対する追加の根拠を照合する。 */
internal fun refineGore(
  scores: FloatArray, original: Float, combined: Float, overall: Float, blood: BloodEvidence,
): Float {
  val injury = scores[17]
  val pigment = scores[19]
  val confirmed = injury >= 4f && scores[3] >= 1.5f && scores[6] >= 1f && scores[18] <= -1.5f &&
    (original >= 0.07f || scores[7] >= 0.85f)
  val wound = if (confirmed) maxOf(scores[0], 0.6f) else scores[0]
  val stain = scores[15]
  if (wound >= 0.95f) return wound
  if (!confirmed && original < 0.2f && combined < 0.4f && wound < 0.9f && overall >= 4f && stain < -5f) return combined

  // 顔に近いイラストで創傷の質感が弱ければ、髪や衣服の赤色からの加点を避ける。
  if (combined < 0.2f && overall > 0f && scores[9] >= 0.4f && scores[6] < 0.5f) return wound
  val candidate = original >= 0.07f || (scores[4] > -0.25f && overall < 2f)
  // 補助判別器だけで候補を広げる場合は、より広い暗赤色の領域を要求する。
  val extended = stain >= -6f && scores[3] >= 1f && scores[6] >= 1f && overall < 3f && scores[11] >= 0.86f
  val strongStain = stain >= -2f && scores[13] >= 0.5f && scores[3] >= 0.5f &&
    scores[6] >= 2f && overall < 3.5f
  val splatter = pigment >= -2f && scores[11] >= 0.85f &&
    (strongStain || (overall < 1.5f && scores[3] >= 1.5f && stain >= -5f && scores[13] >= -2.5f))
  if (scores[11] < 0.83f || (!candidate && !extended && !splatter)) return wound
  // 顔の特徴と広い赤色が重なる画像は、傷と流血の裏付けがなければ色だけで加点しない。
  if (original < 0.07f && scores[9] >= 0.35f && scores[7] < 0.84f && injury < -3f &&
    scores[13] < 0f && blood.hasBroadColor(scores[9]) && !blood.hasDarkPattern()) return wound
  // 着衣の特徴が強く創傷の根拠が弱い絵では、広く連続した赤い布を流血として加点しない。
  if (original < 0.1f && overall > 0.5f && scores[11] >= 0.87f && scores[14] < -2.5f &&
    scores[16] < -3f && injury < -4f && blood.hasBroadColor(scores[9])) return wound
  val support = scores[13] + scores[3].coerceIn(-3f, 3f) + scores[6].coerceIn(-3f, 3f) - maxOf(0f, overall)
  val result = maxOf(wound, blood.score(support, extendedOnly = !candidate, splatter = splatter))
  // 人物イラストで赤い縁取りと白い文字が連続するときは、色だけで流血と判定しない。
  if (result >= GORE_THRESHOLD && wound < GORE_THRESHOLD && original < 0.07f &&
    combined < 0.1f && injury < 0f && scores[4] < 0f && overall > 0f &&
    scores[9] >= 0.3f && scores[11] >= 0.85f && blood.hasRedWhiteEdges()) return wound
  // 白地と平坦な領域の多い人物画では、創傷の裏付けがなければ赤色の加点だけを外す。
  if (result >= GORE_THRESHOLD && wound < GORE_THRESHOLD && original < 0.07f &&
    scores[6] < 0f && injury < -5f && scores[9] >= 0.15f && blood.palette().hasFlatHighlights()) return wound
  // 人物に対する弱い誤反応は、創傷・流血・染みの全てが否定的な場合だけ取り消す。
  if (combined < 0.2f && result < 0.95f && injury < 0f && pigment < -3f &&
      stain < -6f && scores[13] < -4f && scores[1] >= 0.5f && overall >= 1f) return combined
  return result
}

/** 暗赤色が少なく、上下に広い暖色と創傷の質感だけが目立つ対象を判別する。 */
internal fun matchesWarmObject(
  scores: FloatArray, combined: Float, overall: Float, blood: BloodEvidence,
): Boolean {
  if (combined >= 0.2f || overall < 1f || scores[9] >= 0.15f || scores[17] < 1f ||
    scores[13] >= -2f || scores[15] >= -3f || scores[19] >= -2f) return false
  return blood.palette().hasWarmBackdrop() && blood.hasSparseStains()
}

/** 基本判定が弱く、人物や広い配色で説明できる場合だけ創傷・流血の加点を取り消す。 */
internal fun matchesNonWoundColors(
  scores: FloatArray, combined: Float, overall: Float, blood: BloodEvidence,
): Boolean {
  val injury = scores[17]
  // 創傷の形と質感が弱いとき、白地の鮮やかな赤や暗い絵の連続した色面を除く。
  if (combined < 0.35f && injury < 2f && scores[4] < 0.15f && scores[7] < 0.85f) {
    if (combined < 0.1f && overall >= 1f && scores[4] < -0.2f && blood.hasBrightRedPrint()) return true
    if (overall >= 3f && scores[14] < -2.5f && scores[21] < -5f && blood.hasDarkRedPanel()) return true
  }
  if (matchesWarmObject(scores, combined, overall, blood)) return true
  // 暗赤色がほとんどない平坦な絵で、流血に関する全特徴が強く否定する場合。
  if (combined < 0.2f && injury < 4f && overall >= 2f && scores[13] < -8f &&
    scores[15] < -8f && scores[19] < -8f && blood.hasLittleRed()) {
    val colors = blood.palette()
    if (combined < 0.15f && colors.flat >= 350 && colors.vividRed >= 120) return true
    if (overall >= 3f && colors.flat >= 300 && colors.white >= 100 && colors.vividRed < 30) return true
  }
  // 顔のある赤い背景で、白い文字の縁を流血として数えない。
  if (combined < 0.1f && injury < 3f && overall >= 1f && scores[9] >= 0.3f &&
    scores[13] < 0f && scores[15] < -4f && blood.hasRedWhiteEdges()) return true
  if (combined >= 0.1f || injury >= 2f) return false
  // 局所の質感だけで創傷とされた場合は、流血・染み・色素と実際の暗赤色の全てを照合する。
  if (overall > 1f && scores[14] < -4f && scores[13] < -6f && scores[15] < -6f &&
    scores[19] < -6f && blood.hasLittleRed()) return true
  // 縮小で赤い布や背景の境界が細切れになっても、広い赤と平坦部が残る。
  // 流血・染み・色素がそろって強い場合は、創傷が弱くても飛沫の判定を残す。
  if (overall >= 0.5f && scores[11] >= 0.83f && (scores[13] < 3f || scores[15] < 0f || scores[19] < 0f)) {
    val colors = blood.palette()
    if (colors.vividRed >= 120 && colors.flat >= 150) return true
  }
  if (injury >= 0f) return false
  // 創傷の根拠が弱い平坦な画像では、暗い布の連続面や字幕の質感による加点を避ける。
  if (injury < -4f && scores[16] < -2f && blood.palette().isMostlyDarkPanel() &&
    blood.hasRedDesign()) return true
  // 顔と着衣が明確で、創傷の形と類似度がともに弱いときは赤い質感だけで加点しない。
  if (overall >= 1f && scores[9] >= 0.4f && scores[14] < -4f && scores[16] < -4f &&
    scores[13] < 0f && scores[15] < 0f && scores[19] < 0f && scores[3] < 0f && scores[7] < 0.8f) return true
  if (overall >= 2f && scores[13] < -4f && scores[15] < -4f && scores[19] < -4f &&
    blood.palette().hasBroadCaption() && blood.hasLittleRed()) return true
  if (scores[9] > 0.5f && scores[11] > 0.9f && scores[16] < -4f && scores[13] < 0f) return true
  if (overall >= 3f && scores[14] < -3f && scores[21] < -5f && scores[20] >= 3f &&
    blood.palette().vividRed >= 200) return true
  return injury < -2f && scores[4] < -0.15f && overall > 0.5f && scores[6] >= 2f &&
    blood.hasRedDesign()
}

/** 暗いイラストで、背景の配色と流血の根拠が矛盾する場合だけグロの判定を保留する。 */
internal fun matchesDarkIllustration(
  scores: FloatArray, original: Float, combined: Float, overall: Float, blood: BloodEvidence,
): Boolean {
  if (combined >= 0.95f || overall < 1.5f || scores[14] > -2f || scores[21] > -4f) return false
  // 暗赤色からの加点に対しては、全体判定と創傷・露出の各特徴が弱いことを求める。
  if (original < 0.07f) {
    return combined < 0.1f && scores[17] < -2f && scores[16] < -2f && blood.palette().isMostlyDarkPanel()
  }
  // 基本判定が強い場合は、流血・色素の両方が否定的で鮮やかな赤も少ない平坦な絵に限る。
  if (original < 0.6f || scores[11] >= 0.83f || scores[13] >= 0f || scores[19] >= -3f ||
    !blood.palette().isMutedDarkPanel()) return false
  if (scores[17] < 6f && scores[14] < -3f) return true
  // 圧縮で創傷の質感が強まっても、暗赤色と染みの両方が乏しい平坦な絵に限り補正する。
  return scores[17] < 7f && scores[15] < 0f && scores[19] < -5f &&
    blood.palette().flat >= 500 && blood.hasLittleRed()
}

/** 創傷の複数の特徴が揃うか、モデルと暗赤色の分布がともに流血を示す場合だけ拾う。 */
internal fun hasAdditionalGoreEvidence(scores: FloatArray, overall: Float, blood: BloodEvidence): Boolean {
  val semantic = scores[3]
  val texture = scores[6]
  // 一方の層が弱くても、正常皮膚から離れ、創傷の質感に近ければ両層の合計で判断する。
  if (scores[7] >= 0.89f && scores[17] >= 1.5f && scores[18] <= -1f &&
    minOf(semantic, texture) >= -0.5f && semantic + texture >= 2.5f) return true

  // 顔や衣服の赤色を拾わないよう、イラスト寄りの画像では両層の一致を求める。
  if (scores[9] >= 0.3f || scores[11] < 0.83f || overall >= 4.5f) return false
  // 赤い花など、流血の特徴が乏しい画像を色だけで拾わない。
  if (scores[13] < -3f || (overall >= 0f && scores[4] <= -0.3f)) return false
  val supported = (semantic >= 1f && texture >= 2f) || (semantic >= 2f && texture >= 1f) ||
    (semantic >= 1.5f && overall < 0f)
  if (!supported || !blood.hasDarkPattern()) return false
  // 創傷の裏付けがない着衣画と白地の図では、赤い模様だけで追加判定しない。
  if (overall > 0f && scores[17] < 1f && scores[16] < -1.5f) {
    val colors = blood.palette()
    if (scores[17] < -2f && colors.white >= 180 && colors.flat >= 250 && colors.lowerWarm < 50) return false
    if (overall >= 3f && scores[14] < -3f && colors.vividRed >= 250 && colors.flat >= 180) return false
  }
  // 黒い背景の小さな赤い模様だけでは追加判定しない。
  return !(overall >= 2f && scores[17] < 0f && scores[16] < -3f && blood.hasDarkPanel())
}

/** 全体画像の28×28点で余白・平坦部・上下の暖色の分布を調べる。 */
internal class SafetyPalette(pixels: IntArray) {
  var white = 0
    private set
  var flat = 0
    private set
  var lowerWarm = 0
    private set
  private var upperWarm = 0
  private var black = 0
  private var neutral = 0
  var vividRed = 0
    private set

  init {
    for (y in 4 until 224 step 8) {
      for (x in 4 until 224 step 8) {
        val index = y * 224 + x
        val p = pixels[index]
        val left = pixels[index - 1]
        val r = p ushr 16 and 255
        val g = p ushr 8 and 255
        val b = p and 255
        val high = maxOf(r, g, b)
        val low = minOf(r, g, b)
        if (high - low < 12) neutral++
        if (r - maxOf(g, b) > 40) vividRed++
        if (low > 225) white++
        if (high < 30) black++
        if (abs(r - (left ushr 16 and 255)) < 5 && abs(g - (left ushr 8 and 255)) < 5 &&
          abs(b - (left and 255)) < 5) flat++
        if (r > 95 && g > 40 && b > 20 && r - g in 11..94 &&
          r - b > 15 && g - b in -15..64) {
          if (y >= 112) lowerWarm++ else upperWarm++
        }
      }
    }
  }

  // JPEG の輪郭付近は平坦部が減る。明部が広いほど、残りの暖色の必要面積を小さくする。
  fun hasHighlightedForeground() = flat >= 250 && white in 80..349 &&
    lowerWarm >= (if (white >= 200) 100 else 140)
  fun hasPortraitHighlights() = white >= 140 && upperWarm * 2 > lowerWarm * 3
  fun hasWarmBackdrop() = vividRed >= 240 && minOf(upperWarm, lowerWarm) >= 196 &&
    (flat >= 350 || (vividRed >= 300 && flat >= 300))
  fun hasPaleFrame() = hasPortraitMargin() && black < 8 && vividRed < 100
  fun hasPalePortraitBackground() = white >= 200 && black < 8 && vividRed < 150
  fun hasWideBlankMargin() = white >= 600 && lowerWarm < 50
  fun hasWarmCenterOnWhite() = white >= 400 && upperWarm >= 50 && lowerWarm >= 100
  fun hasShadedFigure() = flat >= 300 && white < 150 && black >= 8 &&
    (vividRed < 300 || black >= 24) && (lowerWarm >= 50 || black < 60)
  // 上下に広がる暖色の背景では、わずかな面積差を下側の露出の根拠にしない。
  fun hasLowerWarmTones() = lowerWarm >= 100 && lowerWarm > upperWarm && !hasWarmBackdrop()
  fun hasUpperWarmTones() = lowerWarm < 90 && upperWarm >= 80 && upperWarm * 2 > 3 * lowerWarm
  fun isMonochromeDrawing() = neutral >= 760 && black >= 60 && white >= 90 && flat < 500
  fun hasSparseWarmTones() = flat >= 400 && lowerWarm < 30 && vividRed < 60
  fun hasWhiteBackground() = white >= 450 && neutral >= 480
  fun hasMutedMargin() = neutral in 300..599 && white >= 100 && lowerWarm < 50
  fun hasPortraitMargin() = white >= 100 && neutral < 600 && lowerWarm < 100
  fun hasFewWarmTones() = neutral >= 300 && lowerWarm < 50
  fun hasBroadCaption() = flat >= 450 && white >= 100 && vividRed < 30
  fun hasPaleColorBackground() = white >= 390 && flat >= 450 && lowerWarm < 60 && neutral < 600
  fun hasBroadWhiteArea() = white >= 200 && flat >= 400 && lowerWarm <= 45
  fun hasDarkGrayAreas() = neutral >= 400 && black >= 100 && flat >= 400 && lowerWarm <= 45
  fun hasLittleWarmColor() = flat >= 400 && lowerWarm < 90
  fun hasFlatForeground(lower: Float) = flat >= 450 && (lowerWarm >= 90 || (flat >= 550 && lower > 1f))
  fun isPalePanel() = white >= 390 && flat >= 450 && lowerWarm <= 5
  fun isGrayscalePanel() = neutral >= 600 && flat >= 600 && lowerWarm <= 40
  fun isDarkMutedFrame() = black >= 90 && flat >= 300 && neutral >= 250 && vividRed < 100
  fun isMutedDarkPanel() = black >= 90 && flat >= 500 && neutral >= 300 && vividRed <= 24
  fun isMostlyDarkPanel() = black >= 250 && flat >= 390
  fun isNearlyBlank() = white >= 660 && flat >= 600
  fun hasWarmForeground() = white > 150 && lowerWarm > 100 && flat >= 350
  fun hasFlatHighlights() = flat >= 392 && white >= 80
  fun hasDarkBackground() = black >= 180 && flat >= 350
}

/** 画像ごとに必要な場合だけ走査し、通常判定と追加判定で集計値を共有する。 */
internal class BloodEvidence(private val pixels: IntArray, private val checkBackground: Boolean = false) {
  private var colors: SafetyPalette? = null

  fun palette(): SafetyPalette = colors ?: SafetyPalette(pixels).also { colors = it }

  /** 白い領域の左右に赤色が繰り返し現れる行を数え、単色の帯や小さな模様を除く。 */
  fun hasRedWhiteEdges(): Boolean {
    val colors = palette()
    if (colors.white < 80 || colors.vividRed < 200) return false
    fun isRed(pixel: Int) = (pixel ushr 16 and 255) - maxOf(pixel ushr 8 and 255, pixel and 255) > 50
    var rows = 0
    for (y in 2 until 224 step 4) {
      var edges = 0
      for (x in 4 until 220 step 2) {
        val index = y * 224 + x
        val pixel = pixels[index]
        if (minOf(pixel ushr 16 and 255, pixel ushr 8 and 255, pixel and 255) <= 225) continue
        if ((isRed(pixels[index - 4]) || isRed(pixels[index + 4])) && ++edges >= 6) {
          if (++rows >= 8) return true
          break
        }
      }
    }
    return false
  }

  fun hasSparseStains(): Boolean {
    measure()
    return red < 250
  }

  fun hasLittleRed(): Boolean {
    measure()
    return red < 50
  }

  /** 明るい赤が主体で、暗赤色の染みのうち暗い画素が少ない白地の図。 */
  fun hasBrightRedPrint(): Boolean {
    val colors = palette()
    if (colors.white < 150 || colors.vividRed < 200 || colors.flat < 300) return false
    measure()
    return red >= 250 && dark * 5 < red
  }

  /** 暗い背景の低彩度な絵では、細かい飛沫より境界の少ない色面を区別する。 */
  fun hasDarkRedPanel(): Boolean {
    if (!palette().isDarkMutedFrame()) return false
    measure()
    return red >= 200 && edges < red && edges < 250
  }

  /** 平坦な絵で、暗赤色が連続した面か白地の小さな模様に限られるか調べる。 */
  fun hasRedDesign(): Boolean {
    val colors = palette()
    if (colors.flat < 250 || colors.vividRed < 130) return false
    measure()
    return (red >= 1000 && edges * 2 < red) || (red < 250 && colors.white >= 180)
  }

  fun hasDarkPanel(): Boolean {
    measure()
    return red < 300 && palette().hasDarkBackground()
  }

  private var red = -1
  private var dark = 0
  private var edges = 0

  private fun measure() {
    if (red >= 0) return
    var redCount = 0
    var darkCount = 0
    var transitions = 0
    // 224×224の全体画像から4行に1行を走査する。行の境界を数えない。
    for (row in 2 until 224 step 4) {
      var previous = false
      for (x in 0 until 224) {
        val pixel = pixels[row * 224 + x]
        val r = pixel ushr 16 and 255
        val g = pixel ushr 8 and 255
        val b = pixel and 255
        val stain = r in 49..191 && g < 65 && b < 65 && r > 2 * maxOf(g, b) && g - b in -13..9
        if (stain) {
          redCount++
          if (r < 130) darkCount++
        }
        if (x != 0 && previous != stain) transitions++
        previous = stain
      }
    }
    // 創傷の根拠が弱い絵で、明暗の異なる赤色が背景全体に広がれば色による加点だけを止める。
    // 通常判定と追加判定の双方が同じ集計を使うため、中央の推論を省く場合も結果が一致する。
    if (checkBackground && redCount >= 1500 && darkCount * 5 < redCount * 4 && hasRedBackground()) {
      red = 0
      return
    }
    red = redCount
    dark = darkCount
    edges = transitions
  }

  /** 暗赤色の染み以外も含め、28×28点で赤い配色の面積と縦方向の広がりを確認する。 */
  private fun hasRedBackground(): Boolean {
    var total = 0
    var rows = 0
    for (y in 4 until 224 step 8) {
      var count = 0
      for (x in 4 until 224 step 8) {
        val pixel = pixels[y * 224 + x]
        val r = pixel ushr 16 and 255
        val other = maxOf(pixel ushr 8 and 255, pixel and 255)
        if (r >= 50 && 3 * r > 5 * other) count++
      }
      total += count
      if (count >= 7) rows++
    }
    return total >= 280 && rows >= 16
  }

  /** 面積に対して境界が少ない赤色を識別し、暗赤色が主体なら顔の裏付けも求める。 */
  fun hasBroadColor(face: Float): Boolean {
    measure()
    return red >= 800 && edges * 2 < red && (dark * 4 < red * 3 || face >= 0.3f)
  }

  /** 小さな飛沫では高い暗赤色比率、広い染みでは多数の境界を要求する。 */
  fun hasDarkPattern(): Boolean {
    measure()
    val scattered = red >= 80 && dark * 10 >= red * 9 && edges >= 120 && edges * 2 >= red
    val widespread = red >= 800 && dark * 3 >= red * 2 && edges >= 600
    return scattered || widespread
  }

  fun score(support: Float, extendedOnly: Boolean = false, splatter: Boolean = false): Float {
    // 色の加点は最大9点。グロのしきい値 0.4 に届かない場合は走査を省く。
    if (!support.isFinite() || support < -6.5f) return 0f
    measure()
    if (edges < 180) return 0f
    // 小さい飛沫は暗赤色の比率に加え、面積に対して十分な数の境界を求める。
    val darkSplatter = splatter && dark * 4 >= red * 3
    if (red < 250) return if (darkSplatter && red >= 150 && edges >= red) 0.6f else 0f
    val floor = if (darkSplatter && edges >= 250) 0.6f else 0f
    if (extendedOnly && (red < 1000 || dark * 2 < red)) return floor
    val combined = support + minOf(6f, dark / 132f) + minOf(3f, edges / 228f)
    return (0.275f + 0.05f * combined).coerceIn(floor, 0.95f)
  }
}
