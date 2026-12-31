package expo.modules.androidanimatedimage

/** AVIFの画像トラックのサンプル表を参照し、受信済みのサンプルだけを順に数える。 */
internal class AvifFrameScanner : AnimationFrames() {
  private var movieRead = false
  private var samples: Samples? = null

  override fun scan(bytes: ByteArray, limit: Int) {
    if (!movieRead) {
      val movie = Box(0, limit).child(bytes, "moov") ?: return
      movieRead = true
      samples = readSamples(bytes, movie)
    }
    val table = samples ?: return
    while (frameCount < table.count) {
      val duration = table.consume(bytes, frameCount, limit) ?: return
      completeFrame(duration)
    }
  }

  /** 指定された親ボックスの範囲内だけを読み、宣言サイズによるメモリ確保を避ける。 */
  private class Box(val start: Int, val end: Int) {
    fun child(bytes: ByteArray, tag: String): Box? {
      var offset = start
      while (offset + 8 <= end) {
        val size = bytes.uint(offset)
        if (size < 8 || offset + size > end) return null
        val next = offset + size.toInt()
        if (bytes.matchesTag(offset + 4, tag)) return Box(offset + 8, next)
        offset = next
      }
      return null
    }

    fun field(bytes: ByteArray, offset: Int): Long? =
      if (offset >= 0 && offset <= end - start - 4) bytes.uint(start + offset) else null

    /** FullBoxの項目数と、実際に収まる項目数の両方を検証する。 */
    fun entries(bytes: ByteArray, width: Int): Int? {
      val count = field(bytes, 4) ?: return null
      return count.takeIf { it > 0 && it * width <= end - start - 8 }?.toInt()
    }
  }

  private fun readSamples(bytes: ByteArray, movie: Box): Samples? {
    val media = movie.child(bytes, "trak")?.child(bytes, "mdia") ?: return null
    val header = media.child(bytes, "mdhd") ?: return null
    val version = header.field(bytes, 0)?.ushr(24) ?: return null
    val timescale = header.field(bytes, if (version == 1L) 20 else 12) ?: return null
    if (timescale == 0L || version > 1L) return null
    val table = media.child(bytes, "minf")?.child(bytes, "stbl") ?: return null
    val sizes = table.child(bytes, "stsz") ?: return null
    val fixed = sizes.field(bytes, 4) ?: return null
    val count = sizes.field(bytes, 8) ?: return null
    if (fixed == 0L && count * 4 > sizes.end - sizes.start - 12) return null
    val times = table.child(bytes, "stts") ?: return null
    val chunks = table.child(bytes, "stsc") ?: return null
    val offsets32 = table.child(bytes, "stco")
    val offsets = offsets32 ?: table.child(bytes, "co64") ?: return null
    val width = if (offsets32 != null) 4 else 8
    return Samples(
      count, timescale, fixed, sizes.start + 12,
      times.start + 8, times.entries(bytes, 8) ?: return null,
      chunks.start + 8, chunks.entries(bytes, 12) ?: return null,
      offsets.start + 8, offsets.entries(bytes, width) ?: return null, width,
    )
  }

  /** stscでチャンクを、sttsで表示時間を更新する。部分受信では同じサンプルから再開する。 */
  private class Samples(
    val count: Long, val timescale: Long, val fixedSize: Long, val sizes: Int,
    var timeEntry: Int, var timeEntries: Int,
    var chunkEntry: Int, var chunkEntries: Int,
    val offsets: Int, val chunkCount: Int, val width: Int,
  ) {
    var inChunk = 0L
    var chunk = 0
    var position = 0L
    var timeRun = 0L
    var delayMs = 0L

    fun consume(bytes: ByteArray, index: Int, limit: Int): Long? {
      if (inChunk == 0L) {
        if (chunk >= chunkCount) return null
        position = bytes.uint(offsets + chunk * width, width)
        chunk++
        if (chunkEntries > 1 && bytes.uint(chunkEntry + 12) == chunk.toLong()) {
          chunkEntry += 12
          chunkEntries--
        }
        inChunk = bytes.uint(chunkEntry + 4)
      }
      if (position <= 0 || inChunk <= 0) return null
      val size = if (fixedSize != 0L) fixedSize else bytes.uint(sizes + index * 4)
      if (size == 0L || position > limit - size) return null
      if (timeRun == 0L) {
        if (timeEntries == 0) return null
        timeRun = bytes.uint(timeEntry)
        delayMs = bytes.uint(timeEntry + 4) * 1000 / timescale
        timeEntry += 8
        timeEntries--
        if (timeRun == 0L) return null
      }
      timeRun--
      inChunk--
      position += size
      return delayMs
    }
  }
}
