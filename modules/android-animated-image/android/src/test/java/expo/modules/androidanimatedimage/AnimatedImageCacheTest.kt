/** 再生しながら受け取るバイト列と、原本キャッシュを確定する条件を検証する。 */
package expo.modules.androidanimatedimage

import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.SequenceInputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class AnimatedImageCacheTest {
  @get:Rule val folder = TemporaryFolder()
  private val errors = mutableListOf<Throwable>()

  private fun cache(input: ByteArray, target: File, expected: Long?) =
    AnimatedImageCacheInputStream(ByteArrayInputStream(input), target, expected, errors::add)

  @Test fun shortKnownLengthPlaysAvailableBytesWithoutCaching() {
    val target = File(folder.root, "original")
    val partial = byteArrayOf(1, 2, 3)
    val played = cache(partial, target, 4).use { it.readBytes() }

    assertArrayEquals(partial, played)
    assertFalse(target.exists())
    assertEquals(1, errors.size)
    assertArrayEquals(emptyArray<String>(), folder.root.list())
  }

  @Test fun exactLengthCommitsOnLastReadAndUnknownLengthCommitsOnEof() {
    val bytes = byteArrayOf(1, 2, 3)
    val sized = File(folder.root, "sized")
    cache(bytes, sized, 3).use {
      assertEquals(3, it.read(ByteArray(3)))
      assertArrayEquals(bytes, sized.readBytes())
    }
    val unsized = File(folder.root, "unsized")
    cache(bytes, unsized, null).use {
      assertEquals(3, it.read(ByteArray(3)))
      assertFalse(unsized.exists())
      assertEquals(-1, it.read())
    }
    assertArrayEquals(bytes, unsized.readBytes())
    assertTrue(errors.isEmpty())
  }

  @Test fun earlyCloseRemovesPartialFileAndKeepsExistingCompletedFile() {
    val target = folder.newFile("original").apply { writeBytes(byteArrayOf(9)) }
    val bytes = byteArrayOf(1, 2, 3)
    cache(bytes, target, 3).use { assertEquals(1, it.read()) }
    assertArrayEquals(arrayOf("original"), folder.root.list())

    cache(bytes, target, 3).use { assertArrayEquals(bytes, it.readBytes()) }
    assertArrayEquals(byteArrayOf(9), target.readBytes())
    assertArrayEquals(arrayOf("original"), folder.root.list())
  }

  @Test fun readFailureDeletesTheTemporaryFileBeforeClose() {
    val target = File(folder.root, "original")
    val failure = IOException("read failed")
    val network = object : InputStream() {
      private var first = true
      override fun read(): Int {
        if (!first) throw failure
        first = false
        return 1
      }
    }

    AnimatedImageCacheInputStream(network, target, 3, errors::add).use {
      assertEquals(1, it.read())
      assertEquals(1, folder.root.list()?.size)
      assertSame(failure, assertThrows(IOException::class.java) { it.read() })
      assertArrayEquals(emptyArray<String>(), folder.root.list())
    }
    assertTrue(errors.isEmpty())
  }

  @Test fun slowGifReplaysPrefixOnceAndAppendsOnlyNetworkBytes() {
    val target = File(folder.root, "original")
    val prefix = byteArrayOf(1, 2)
    val temporary = folder.newFile("original.part").apply { writeBytes(prefix) }
    val network = ByteArrayInputStream(byteArrayOf(3, 4))
    val tail = AnimatedImageCacheInputStream(network, target, 4, errors::add, temporary, 2)
    SequenceInputStream(temporary.inputStream(), tail).use { input ->
      assertEquals(3L, input.skip(3))
      assertEquals(4, input.read())
    }
    assertArrayEquals(byteArrayOf(1, 2, 3, 4), target.readBytes())
    assertFalse(temporary.exists())
    assertTrue(errors.isEmpty())
  }
}
