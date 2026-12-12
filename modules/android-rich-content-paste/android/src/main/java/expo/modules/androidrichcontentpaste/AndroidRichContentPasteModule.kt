package expo.modules.androidrichcontentpaste

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.webkit.MimeTypeMap
import androidx.appcompat.widget.AppCompatEditText
import androidx.core.view.ContentInfoCompat
import androidx.core.view.OnReceiveContentListener
import androidx.core.view.ViewCompat
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val MAX_PASTED_IMAGE_SIZE = 20L * 1024L * 1024L

/** React Nativeの本文入力欄で、Android標準の画像貼り付けを受け取る。 */
class AndroidRichContentPasteModule : Module() {
  private val copyScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val attachedViews = ConcurrentHashMap<Int, AttachedInput>()

  override fun definition() = ModuleDefinition {
    Name("AndroidRichContentPaste")
    Events("onImagePaste", "onImagePasteError")

    AsyncFunction("attachAsync") Coroutine { viewTag: Int ->
      withContext(Dispatchers.Main.immediate) { attach(viewTag) }
    }

    AsyncFunction("detachAsync") Coroutine { viewTag: Int ->
      withContext(Dispatchers.Main.immediate) { detach(viewTag) }
    }

    OnDestroy {
      copyScope.cancel()
      attachedViews.clear()
    }
  }

  /** 指定したReact Native TextInputへ画像用のReceiveContentリスナーを取り付ける。 */
  private fun attach(viewTag: Int) {
    Log.i(LOG_TAG, "attaching to viewTag=$viewTag")
    // Modal内のTextInputはActivityのView階層外にあるため、React NativeのViewレジストリから解決する。
    val input = appContext.findView<AppCompatEditText>(viewTag)
      ?: throw IllegalArgumentException("本文入力欄を取得できません (viewTag=$viewTag)")
    val listener = OnReceiveContentListener { _, contentInfo -> receiveImage(viewTag, contentInfo) }
    ViewCompat.setOnReceiveContentListener(input, arrayOf("image/*"), listener)
    val selectionCallback = input.customSelectionActionModeCallback
    val insertionCallback = input.customInsertionActionModeCallback
    input.customSelectionActionModeCallback = ImagePasteActionModeCallback(selectionCallback) {
      receiveClipboardImage(viewTag, input)
    }
    input.customInsertionActionModeCallback = ImagePasteActionModeCallback(insertionCallback) {
      receiveClipboardImage(viewTag, input)
    }
    attachedViews[viewTag] = AttachedInput(input, selectionCallback, insertionCallback)
    Log.i(LOG_TAG, "attached to viewTag=$viewTag")
  }

  /** 入力欄から画像リスナーを外し、通常の貼り付け状態へ戻す。 */
  private fun detach(viewTag: Int) {
    val attached = attachedViews.remove(viewTag) ?: return
    ViewCompat.setOnReceiveContentListener(attached.input, null, null)
    attached.input.customSelectionActionModeCallback = attached.selectionCallback
    attached.input.customInsertionActionModeCallback = attached.insertionCallback
  }

  /** React Nativeが画像をプレーンテキスト貼り付けへ変換する前に、画像だけを受け取る。 */
  private fun receiveClipboardImage(viewTag: Int, input: AppCompatEditText): Boolean {
    val clipboard = input.context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
    val clip = clipboard.primaryClip ?: return false
    val description = clip.description
    val hasImage = (0 until clip.itemCount).any { index ->
      clip.getItemAt(index).uri?.let { uri -> isImage(uri, description) } == true
    }
    if (!hasImage) return false
    val contentInfo = ContentInfoCompat.Builder(clip, ContentInfoCompat.SOURCE_CLIPBOARD).build()
    receiveImage(viewTag, contentInfo)
    return true
  }

  /** 最初の画像URIだけを消費し、それ以外の内容は入力欄の標準処理へ返す。 */
  private fun receiveImage(viewTag: Int, contentInfo: ContentInfoCompat): ContentInfoCompat? {
    var accepted = false
    val split = contentInfo.partition { item: ClipData.Item ->
      if (accepted || item.uri == null || !isImage(item.uri, contentInfo.clip.description)) return@partition false
      accepted = true
      true
    }
    val imageContent = split.first ?: return contentInfo
    val imageUri = imageContent.clip.getItemAt(0).uri ?: return contentInfo
    Log.i(LOG_TAG, "received clipboard image for viewTag=$viewTag")

    // バックグラウンドコピーが終わるまでpayloadを保持し、Androidから付与されたURI権限を維持する。
    copyScope.launch {
      try {
        val copied = copyToCache(imageUri, imageContent)
        sendEvent(
          "onImagePaste",
          mapOf(
            "viewTag" to viewTag,
            "uri" to copied.file.toURI().toString(),
            "mimeType" to copied.mimeType,
            "fileName" to copied.file.name,
            "fileSize" to copied.file.length(),
          ),
        )
      } catch (reason: Throwable) {
        sendEvent(
          "onImagePasteError",
          mapOf("viewTag" to viewTag, "message" to (reason.message ?: "画像を貼り付けられませんでした")),
        )
      }
    }
    return split.second
  }

  /** ContentResolverとClipDescriptionから、URIが画像であることを確認する。 */
  private fun isImage(uri: Uri, description: ClipDescription): Boolean {
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
    val resolver = appContext.reactContext?.contentResolver ?: return false
    val mimeType = resolver.getType(uri)
    if (mimeType != null) return ClipDescription.compareMimeTypes(mimeType, "image/*")
    return description.filterMimeTypes("image/*")?.isNotEmpty() == true
  }

  /** 受け取ったURIを上限付きでアプリキャッシュへコピーする。 */
  private fun copyToCache(uri: Uri, retainedContent: ContentInfoCompat): CopiedImage {
    val context = appContext.reactContext ?: throw IllegalStateException("アプリ情報を取得できません")
    val resolver = context.contentResolver
    val mimeType = resolver.getType(uri)
      ?: retainedContent.clip.description.filterMimeTypes("image/*")?.firstOrNull()
      ?: "image/*"
    val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType)?.takeIf { it.isNotBlank() }
      ?: "img"
    val sourceName = queryDisplayName(uri)
    val safeName = sourceName?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
      ?: "pasted-image-${UUID.randomUUID()}.$extension"
    val directory = File(context.cacheDir, "rich-content-paste").also { it.mkdirs() }
    val target = File(directory, "${UUID.randomUUID()}-${safeName.replace(Regex("[^A-Za-z0-9._-]"), "_")}")

    try {
      resolver.openInputStream(uri).use { input ->
        if (input == null) throw IllegalStateException("貼り付けた画像を読み取れません")
        FileOutputStream(target).use { output ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            if (total > MAX_PASTED_IMAGE_SIZE) throw IllegalArgumentException("画像は20MB以下にしてください")
            output.write(buffer, 0, count)
          }
        }
      }
      if (target.length() == 0L) throw IllegalArgumentException("貼り付けた画像が空です")
      return CopiedImage(target, mimeType)
    } catch (reason: Throwable) {
      target.delete()
      throw reason
    }
  }

  /** ContentProviderが公開している元ファイル名を取得する。 */
  private fun queryDisplayName(uri: Uri): String? {
    val resolver = appContext.reactContext?.contentResolver ?: return null
    return runCatching {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (!cursor.moveToFirst()) return@use null
        cursor.getString(0)
      }
    }.getOrNull()
  }
}

/** 既存のReact Nativeメニュー契約を保ち、画像の貼り付け選択だけを先に処理する。 */
private class ImagePasteActionModeCallback(
  private val delegate: ActionMode.Callback?,
  private val onPasteImage: () -> Boolean,
) : ActionMode.Callback {
  override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean =
    delegate?.onCreateActionMode(mode, menu) ?: true

  override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean =
    delegate?.onPrepareActionMode(mode, menu) ?: false

  override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
    if (item.itemId == android.R.id.paste && onPasteImage()) return true
    return delegate?.onActionItemClicked(mode, item) ?: false
  }

  override fun onDestroyActionMode(mode: ActionMode) {
    delegate?.onDestroyActionMode(mode)
  }
}

private data class AttachedInput(
  val input: AppCompatEditText,
  val selectionCallback: ActionMode.Callback?,
  val insertionCallback: ActionMode.Callback?,
)

private data class CopiedImage(val file: File, val mimeType: String)

private const val LOG_TAG = "RichContentPaste"
