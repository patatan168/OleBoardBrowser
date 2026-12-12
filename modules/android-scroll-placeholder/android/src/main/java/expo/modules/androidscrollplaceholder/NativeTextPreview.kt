package expo.modules.androidscrollplaceholder

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.style.AbsoluteSizeSpan
import android.text.style.ForegroundColorSpan
import android.text.style.LineHeightSpan
import android.text.style.StyleSpan
import android.text.style.UnderlineSpan
import android.view.View
import android.util.TypedValue
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/** JSのセル生成中も、準備済みの短文だけを実スクロール座標へ描く。 */
internal class NativeTextPreview(private val owner: View) {
  private data class Row(
    val header: StaticLayout,
    val body: StaticLayout,
    val bodyY: Float,
    val left: Float,
    val top: Float,
    val backgroundColor: Int,
    val borderColor: Int,
    val separatorColor: Int,
    val star: String?,
    val starColor: Int,
    val starSize: Float,
    val chevron: String?,
    val chevronColor: Int,
    val chevronSize: Float,
  )
  private data class Prepared(val key: Int, val rows: List<Row?>)
  companion object {
    private val executor = Executors.newSingleThreadExecutor { task -> Thread(task, "ThreadTextPreview") }
  }
  @Volatile private var generation = 0
  private var source = ""
  private var prepared: Prepared? = null
  private var geometryKey = -1
  private var heights = DoubleArray(0)
  private var starts = DoubleArray(1)
  private var debt = 0.0
  private val background = Paint()
  private val border = Paint()
  private val separator = Paint()
  private val trailingIcon = Paint(Paint.ANTI_ALIAS_FLAG)

  fun setData(value: String) {
    if (source == value) return
    source = value
    prepare()
  }

  /** 幅が確定してから、UIスレッド外で文字配置を準備する。 */
  fun prepare() {
    val token = ++generation
    prepared = null
    val raw = source
    val width = owner.width
    if (raw.isEmpty() || width <= 0) return
    val density = owner.resources.displayMetrics.density
    executor.execute {
      val data = JSONObject(raw)
      val colors = IntArray(7) { Color.parseColor(data.getJSONArray("colors").getString(it)) }
      val previewLayout = data.optString("layout", "response")
      val homeColors = if (previewLayout == "home") {
        IntArray(14) { Color.parseColor(data.getJSONArray("homeColors").getString(it)) }
      } else null
      val bodyLinkColor = Color.parseColor(data.optString("bodyLinkColor", "#2563eb"))
      val padding = data.getDouble("padding").toFloat() * density
      val top = data.getDouble("paddingTop").toFloat() * density
      val margin = data.getDouble("bodyMargin").toFloat() * density
      fun sp(value: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, owner.resources.displayMetrics)
      val headerSize = sp(data.getDouble("headerSize").toFloat())
      val metaSize = sp((data.getDouble("headerSize").toFloat() - 1f).coerceAtLeast(8f))
      val bodySize = sp(data.getDouble("bodySize").toFloat())
      val headerLine = sp(data.getDouble("headerLine").toFloat())
      val bodyLine = sp(data.getDouble("bodyLine").toFloat())
      val records = data.getJSONArray("rows")
      val rows = ArrayList<Row?>(records.length())
      for (i in 0 until records.length()) {
        if (token != generation) return@execute
        if (records.isNull(i)) { rows.add(null); continue }
        val record = records.getJSONArray(i)
        if (previewLayout == "home") {
          rows.add(prepareHomeRows(record, width, density, requireNotNull(homeColors)))
          continue
        }
        val left = 4f * density + padding
        val textWidth = (width - left - padding).roundToInt().coerceAtLeast(1)
        val header = SpannableStringBuilder()
        fun append(text: String, size: Float, color: Int, bold: Boolean = false, link: Boolean = false) {
          val start = header.length
          header.append(text)
          if (header.length == start) return
          header.setSpan(AbsoluteSizeSpan(ceil(size).toInt()), start, header.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          header.setSpan(ForegroundColorSpan(color), start, header.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          if (bold) header.setSpan(StyleSpan(Typeface.BOLD), start, header.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          if (link) header.setSpan(UnderlineSpan(), start, header.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        append(record.getString(0), headerSize, colors[2], bold = true)
        val wacchoi = record.getString(2)
        if (wacchoi.isNotEmpty()) {
          append(" ", headerSize, colors[3])
          append(wacchoi, headerSize, if (record.getBoolean(3)) colors[4] else colors[3], link = record.getBoolean(3))
        }
        append(" ", headerSize, colors[3])
        append(record.getString(4), metaSize, colors[3])
        val id = record.getString(5)
        if (id.isNotEmpty()) {
          append(" ", headerSize, colors[3])
          append(id, metaSize, if (record.getBoolean(6)) colors[4] else colors[3], link = record.getBoolean(6))
        }
        val headerLayout = layout(header, textWidth, headerSize, headerLine, colors[3])
        val body = SpannableStringBuilder(record.getString(1))
        val anchors = record.optJSONArray(7)
        if (anchors != null) for (a in 0 until anchors.length()) {
          val range = anchors.getJSONArray(a)
          val start = range.getInt(0)
          val end = range.getInt(1)
          if (start >= 0 && end > start && end <= body.length) {
            body.setSpan(ForegroundColorSpan(bodyLinkColor), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
          }
        }
        val bodyLayout = layout(body, textWidth, bodySize, bodyLine, colors[6])
        // responseTopRowの上マージン-4と上下padding4を合成すると、本文前に4dp残る。
        val bodyY = top + headerLayout.height + 4f * density + margin
        rows.add(
          Row(
            headerLayout,
            bodyLayout,
            bodyY,
            left,
            top,
            colors[0],
            colors[1],
            colors[5],
            null,
            Color.TRANSPARENT,
            0f,
            null,
            Color.TRANSPARENT,
            0f,
          ),
        )
      }
      val result = Prepared(data.getInt("key"), rows)
      owner.post {
        if (token == generation) { prepared = result; owner.invalidate() }
      }

    }
  }

  /** 世代を照合し、高さの差分から後続レスの座標も更新する。 */
  fun setGeometry(raw: String) {
    if (raw.isEmpty()) { geometryKey = -1; return }
    val data = JSONObject(raw)
    val key = data.getInt("key")
    val count = data.getInt("count")
    if (geometryKey != key || heights.size != count) {
      heights = DoubleArray(count)
      starts = DoubleArray(count + 1)
    }
    geometryKey = key
    debt = data.getDouble("debt")
    val changes = data.getJSONArray("changes")
    for (i in 0 until changes.length() step 2) {
      val index = changes.getInt(i)
      if (index in heights.indices) heights[index] = changes.getDouble(i + 1)
    }
    for (i in heights.indices) starts[i + 1] = starts[i] + heights[i]
  }

  /** 背景の仮線を実レスで置換する。入り切らない本文は省略せず従来の仮表示を残す。 */
  fun draw(canvas: Canvas, offsetDp: Double, gapTopPx: Float, gapBottomPx: Float) {
    val model = prepared ?: return
    if (model.key != geometryKey || model.rows.size != heights.size) return
    val density = owner.resources.displayMetrics.density
    val logicalTop = offsetDp + debt + gapTopPx / density
    var low = 0
    var high = heights.size
    while (low < high) {
      val mid = (low + high) / 2
      if (starts[mid + 1] <= logicalTop) low = mid + 1 else high = mid
    }
    val save = canvas.save()
    canvas.clipRect(0f, gapTopPx, owner.width.toFloat(), gapBottomPx)
    for (i in low until heights.size) {
      val y = ((starts[i] - debt - offsetDp) * density).toFloat()
      if (y >= gapBottomPx) break
      val row = model.rows[i] ?: continue
      val height = (heights[i] * density).toFloat()
      val rowPosition = canvas.save()
      canvas.clipRect(0f, y, owner.width.toFloat(), y + height)
      background.color = row.backgroundColor
      border.color = row.borderColor
      separator.color = row.separatorColor
      canvas.drawRect(0f, y, owner.width.toFloat(), y + height, background)
      if (row.borderColor != Color.TRANSPARENT) canvas.drawRect(0f, y, 4f * density, y + height, border)
      val position = canvas.save()
      canvas.translate(row.left, y + row.top)
      row.header.draw(canvas)
      canvas.translate(0f, row.bodyY - row.top)
      row.body.draw(canvas)
      canvas.restoreToCount(position)
      var trailingRight = owner.width - 8f * density
      row.chevron?.let { value ->
        trailingIcon.color = row.chevronColor
        trailingIcon.textSize = row.chevronSize
        val x = trailingRight - trailingIcon.measureText(value)
        val baseline = y + height / 2f - (trailingIcon.ascent() + trailingIcon.descent()) / 2f
        canvas.drawText(value, x, baseline, trailingIcon)
        trailingRight = x - 10f * density
      }
      row.star?.let { value ->
        trailingIcon.color = row.starColor
        trailingIcon.textSize = row.starSize
        val x = trailingRight - trailingIcon.measureText(value)
        val baseline = y + height / 2f - (trailingIcon.ascent() + trailingIcon.descent()) / 2f
        canvas.drawText(value, x, baseline, trailingIcon)
      }
      canvas.drawRect(0f, y + height - 2f, owner.width.toFloat(), y + height - 1f, separator)
      canvas.restoreToCount(rowPosition)
    }
    canvas.restoreToCount(save)
  }

  /** 画面を離れたら準備を取り消し、文字配置のキャッシュを解放する。 */
  fun detach() {
    generation++
    prepared = null

  }

  /** 板・カテゴリ・スレッドをレス本文とは別の文字組みと状態色で準備する。 */
  private fun prepareHomeRows(record: org.json.JSONArray, width: Int, density: Float, colors: IntArray): Row {
    val kind = record.getString(0)
    val visited = record.getBoolean(5)
    val backgroundTarget = record.getBoolean(6)
    val left = (if (kind == "category") 16f else 20f) * density
    fun sp(value: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, owner.resources.displayMetrics)
    val star = if (kind == "board") if (record.getBoolean(7)) "★" else "☆" else null
    val chevron = if (kind == "board" || kind == "thread") "›" else null
    val starSize = sp(22f)
    val chevronSize = sp(24f)
    val trailingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = Typeface.DEFAULT }
    val trailingWidth = if (chevron != null) {
      trailingPaint.textSize = chevronSize
      trailingPaint.measureText(chevron) +
        if (star != null) {
          trailingPaint.textSize = starSize
          10f * density + trailingPaint.measureText(star) + 10f * density
        } else 4f * density
    } else 8f * density
    // React行と同じ右padding・gap・文字実幅だけを確保し、タイトル幅を一致させる。
    val right = 8f * density + trailingWidth
    val textWidth = (width - left - right).roundToInt().coerceAtLeast(1)
    val titleSize = sp(if (kind == "category") 13f else 15f)
    val titleLine = sp(if (kind == "category") 18f else 20f)
    val titleColor = if (kind == "category") colors[2] else if (visited) colors[7] else colors[3]
    val title = SpannableStringBuilder(record.getString(1))
    if (title.isNotEmpty() && (kind == "category" || kind == "board" && visited)) {
      title.setSpan(StyleSpan(Typeface.BOLD), 0, title.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    val headerLayout = layout(title, textWidth, titleSize, titleLine, titleColor)
    val meta = SpannableStringBuilder()
    fun appendMeta(text: String, color: Int, bold: Boolean = false) {
      if (text.isEmpty()) return
      if (meta.isNotEmpty()) meta.append("  ")
      val start = meta.length
      meta.append(text)
      meta.setSpan(ForegroundColorSpan(color), start, meta.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      if (bold) meta.setSpan(StyleSpan(Typeface.BOLD), start, meta.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    appendMeta(record.getString(2), colors[11], bold = true)
    appendMeta(record.getString(3), colors[4])
    appendMeta(record.getString(4), colors[11], bold = true)
    val metaSize = sp(12f)
    val bodyLayout = layout(meta, textWidth, metaSize, sp(18f), colors[4])
    val top = (if (kind == "board") 14f else 8f) * density
    val bodyY = top + headerLayout.height + 1f * density
    val backgroundColor = when {
      kind == "category" -> colors[1]
      backgroundTarget -> colors[8]
      visited -> colors[6]
      else -> colors[0]
    }
    val borderColor = when {
      backgroundTarget -> colors[9]
      visited -> colors[10]
      else -> Color.TRANSPARENT
    }
    val separatorColor = if (kind == "category") Color.TRANSPARENT else colors[5]
    return Row(
      headerLayout,
      bodyLayout,
      bodyY,
      left,
      top,
      backgroundColor,
      borderColor,
      separatorColor,
      star,
      if (record.getBoolean(7)) colors[13] else colors[12],
      starSize,
      chevron,
      colors[12],
      chevronSize,
    )
  }

  private fun layout(text: SpannableStringBuilder, width: Int, size: Float, lineHeight: Float, color: Int): StaticLayout {
    text.setSpan(PreviewLineHeight(ceil(lineHeight).toInt()), 0, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = ceil(size); this.color = color; typeface = Typeface.DEFAULT }
    return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setIncludePad(true).setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY)
      .setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE).build()
  }
}

/** RNのlineHeightと同様に行の上下へ余白を配り、先頭末尾のfont paddingも合わせる。 */
private class PreviewLineHeight(private val height: Int) : LineHeightSpan {
  override fun chooseHeight(text: CharSequence, start: Int, end: Int, spanstartv: Int, v: Int, fm: Paint.FontMetricsInt) {
    val space = height - (fm.descent - fm.ascent)
    fm.ascent -= ceil(space / 2.0).toInt()
    fm.descent += floor(space / 2.0).toInt()
    if (start == 0) fm.top = fm.ascent
    if (end == text.length) fm.bottom = fm.descent
  }
}
