package expo.modules.imagesafety

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.security.MessageDigest

/** 画像全体のデコード寸法を制限する。 */
private fun decodeSample(file: File): Bitmap {
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(file.path, options)
  require(options.outWidth > 0 && options.outHeight > 0)
  while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize.coerceAtLeast(1) > 768) {
    options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
  }
  options.inJustDecodeBounds = false
  return requireNotNull(BitmapFactory.decodeFile(file.path, options))
}

/** 同じ判定内で全体と中央の配列が重ならないよう、最大3場面分を順に貸し出す。 */
internal class SafetyBuffers {
  private val arrays = arrayOfNulls<IntArray>(6)
  private var next = 0
  val rgb = ByteArray(224 * 3 * 28)

  fun reset() { next = 0 }

  fun take(): IntArray {
    val index = next++
    return arrays[index] ?: IntArray(224 * 224).also { arrays[index] = it }
  }
}

/** 縮小したRGBから画像の識別子と推論入力を作る。 */
internal class SafetyInput(bitmap: Bitmap, private val buffers: SafetyBuffers, deferCenter: Boolean = false) : AutoCloseable {
  constructor(file: File, buffers: SafetyBuffers, deferCenter: Boolean) : this(decodeSample(file), buffers, deferCenter)
  private val pixels = buffers.take()
  private var source: Bitmap? = null
  private var center: IntArray? = null
  val key: String
  init {
    try {
      // 複数フレームでは元画像を同時に保持しない。
      if (!deferCenter) center = readCenter(bitmap)
      val scaled = Bitmap.createScaledBitmap(bitmap, 224, 224, true)
      scaled.getPixels(pixels, 0, 224, 0, 0, 224, 224)
      if (scaled !== bitmap) scaled.recycle()
      if (deferCenter) source = bitmap
    } finally {
      if (source == null) bitmap.recycle()
    }
    val digest = MessageDigest.getInstance("SHA-256")
    val bytes = buffers.rgb
    var offset = 0
    for (pixel in pixels) {
      bytes[offset++] = (pixel ushr 16).toByte()
      bytes[offset++] = (pixel ushr 8).toByte()
      bytes[offset++] = pixel.toByte()
      if (offset == bytes.size) {
        digest.update(bytes)
        offset = 0
      }
    }
    key = android.util.Base64.encodeToString(digest.digest(), 2)
  }

  private fun readCenter(bitmap: Bitmap): IntArray {
    // 全体を縮小した後に拡大すると傷などの細部が消えるので、元の解像度から切り出す。
    val width = maxOf(1, bitmap.width * 3 / 5)
    val height = maxOf(1, bitmap.height * 3 / 5)
    val region = Bitmap.createBitmap(bitmap, (bitmap.width-width)/2, (bitmap.height-height)/2, width, height)
    val detail = Bitmap.createScaledBitmap(region, 224, 224, true)
    val result = buffers.take()
    detail.getPixels(result, 0, 224, 0, 0, 224, 224)
    if (detail !== bitmap) detail.recycle()
    if (region !== detail && region !== bitmap) region.recycle()
    return result
  }

  /** キャッシュ命中時と全体だけで確定した場合は中央の縮小を省く。 */
  fun pixels(crop: Boolean): IntArray {
    if (!crop) return pixels
    return center ?: readCenter(checkNotNull(source)).also { center = it }
  }

  override fun close() {
    source?.recycle()
    source = null
  }
}

/** RGBを正規化してCHW順に転送する。モデルの先頭にあった除算・減算・除算と同じ順で計算する。 */
internal class SafetyTensorWriter {
  private val red = FloatArray(256) { (it / 255f - 0.485f) / 0.229f }
  private val green = FloatArray(256) { (it / 255f - 0.456f) / 0.224f }
  private val blue = FloatArray(256) { (it / 255f - 0.406f) / 0.225f }
  private val block = FloatArray(3 * BLOCK_PIXELS)

  /** 画素を1回だけ読み、色別に並べた4行分を各チャンネルの位置へ転送する。 */
  fun write(pixels: IntArray, target: FloatBuffer) {
    target.clear()
    var offset = 0
    while (offset < pixels.size) {
      for (i in 0 until BLOCK_PIXELS) {
        val pixel = pixels[offset + i]
        block[i] = red[pixel ushr 16 and 255]
        block[BLOCK_PIXELS + i] = green[pixel ushr 8 and 255]
        block[BLOCK_PIXELS * 2 + i] = blue[pixel and 255]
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

/** セッションを再利用し、曖昧な画像だけ中央60%でも再判定する。 */
internal class SafetyClassifier private constructor(
  createSession: (OrtEnvironment, OrtSession.SessionOptions) -> OrtSession,
) : AutoCloseable {
  constructor(model: ByteBuffer) : this({ env, options -> env.createSession(model, options) })
  constructor(model: ByteArray) : this({ env, options -> env.createSession(model, options) })

  private val env = OrtEnvironment.getEnvironment()
  private val session = OrtSession.SessionOptions().use {
    // 描画やデコードとCPUを取り合わないよう、並列数を抑え、仕事のないスレッドは休止させる。
    it.setIntraOpNumThreads(if (Runtime.getRuntime().availableProcessors() >= 4) 3 else 2)
    it.setInterOpNumThreads(1)
    // 同梱モデルは入力形状を固定し、共通の定数と式をビルド前に整理済み。
    // FP16の展開とCPUに応じたレイアウト変換は端末に任せる。
    it.addConfigEntry(
      "optimization.disable_specified_optimizers",
      "ConstantSharing;CommonSubexpressionElimination;TransposeOptimizer;TransposeOptimizer_CPUExecutionProvider",
    )
    it.addConfigEntry("session.intra_op.allow_spinning", "0")
    createSession(env, it)
  }

  // モジュール内の推論は直列。全体と中央の両方で同じネイティブ領域を使う。
  private val writer = SafetyTensorWriter()
  private val buffer = ByteBuffer.allocateDirect(3 * 224 * 224 * Float.SIZE_BYTES)
    .order(ByteOrder.nativeOrder()).asFloatBuffer()
  private val tensor = OnnxTensor.createTensor(env, buffer, longArrayOf(1, 3, 224, 224))
  private val feeds = mapOf("normalized_image" to tensor)
  // 出力先を固定し、判定のたびにJNIで多次元配列を生成する処理を省く。
  private class Output(env: OrtEnvironment, size: Int) {
    val data = ByteBuffer.allocateDirect(size * Float.SIZE_BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer()
    val tensor = OnnxTensor.createTensor(env, data, longArrayOf(1, size.toLong()))
  }
  private val probabilities = Output(env, 3)
  private val evidence = Output(env, 7)
  private val references = Output(env, 4)
  private val art = Output(env, 2)
  private val cropOutputs = mapOf("probabilities" to probabilities.tensor, "illustration" to art.tensor)
  private val outputs = cropOutputs + mapOf("evidence" to evidence.tensor, "references" to references.tensor)

  private fun run(input: SafetyInput, crop: Boolean): Prediction {
    writer.write(input.pixels(crop), buffer)
    session.run(feeds, if (crop) cropOutputs else outputs).close()
    val scores = FloatArray(if (crop) 3 else 14)
    probabilities.data.get(scores, 0, 3).rewind()
    if (!crop) {
      evidence.data.get(scores, 3, 6).rewind()
      scores[13] = evidence.data.get(6)
      references.data.get(scores, 9, 4).rewind()
    }
    require((0..2).all { scores[it] in 0f..1f })
    val overall = art.data.get(0)
    val texture = art.data.get(1)
    require(overall.isFinite() && texture.isFinite())
    return Prediction(scores, overall, texture)
  }

  private class Prediction(val values: FloatArray, val overall: Float, val texture: Float)

  fun classify(input: SafetyInput): FloatArray {
    val fullImage = run(input, false)
    val scores = fullImage.values
    val originalGore = scores[0]
    val originalAdult = scores[1]
    var peakAdult = originalAdult
    var centerImage: Prediction? = null
    if (maxOf(scores[0], scores[1]) < 0.82f && (scores[0] >= 0.08f || scores[1] >= 0.15f)) {
      centerImage = run(input, true)
      val center = centerImage.values
      peakAdult = maxOf(peakAdult, center[1])
      // 全体に強い反応があるときは端の被写体を保護し、局所に強い反応があるときも拾う。
      for (i in 0..1) {
        val full = scores[i]
        scores[i] = when {
          center[i] >= 0.75f -> maxOf(full, full * 0.35f + center[i] * 0.65f)
          full >= 0.6f -> full
          else -> full * 0.65f + center[i] * 0.35f
        }
      }
    }
    val adult = scores[1]
    val result = applyWoundEvidence(scores, originalGore)
    // 同一画像に複数の減点を重ねない。
    if (result[1] == adult) {
      result[1] = adjustReferenceScore(adult, peakAdult, scores[9], scores[10], scores[11], scores[12])
    }
    if (result[1] == adult) {
      result[1] = adjustIllustrationScore(
        adult, originalAdult, peakAdult, fullImage.overall, centerImage?.overall,
        minOf(fullImage.texture, centerImage?.texture ?: fullImage.texture),
        faceTexture = scores[11],
      )
    }
    val candidate = originalGore >= 0.07f || (scores[4] > -0.25f && fullImage.overall < 2f)
    if (result[0] < 0.95f && candidate && scores[11] >= 0.83f) {
      // 顔に近い質感の画像で、一般イラストの強い反応を差し引く。
      val support = scores[13] + scores[3].coerceIn(-3f, 3f) + scores[6].coerceIn(-3f, 3f) -
        maxOf(0f, fullImage.overall)
      result[0] = maxOf(result[0], bloodScore(support, input.pixels(false)))
    }
    return result
  }

  override fun close() {
    outputs.values.forEach { it.close() }
    tensor.close()
    session.close()
  }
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
  if ((woundLike && semantic >= 1.5f && texture >= 0.5f) || localized) {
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
): Float {
  if (adult < 0.5f || peakAdult >= 0.92f) return adult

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

/** 暗赤色の量と境界の密度を照合し、赤い単色面や細い輪郭だけでは加点しない。 */
internal fun bloodScore(support: Float, pixels: IntArray): Float {
  // 色の加点は最大9点。注意返信があっても非表示にならない場合は走査を省く。
  if (!support.isFinite() || support < -6.5f) return 0f
  var red = 0
  var dark = 0
  var edges = 0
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
        red++
        if (r < 130) dark++
      }
      if (x != 0 && previous != stain) edges++
      previous = stain
    }
  }
  if (red < 250 || edges < 180) return 0f
  val combined = support + minOf(6f, dark / 132f) + minOf(3f, edges / 228f)
  return (0.275f + 0.05f * combined).coerceIn(0f, 0.95f)
}
