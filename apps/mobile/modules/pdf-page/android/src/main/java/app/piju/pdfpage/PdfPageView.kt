package app.piju.pdfpage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.view.ViewGroup
import android.widget.ImageView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A PDF drawn by Android itself.
 *
 * ⚠️ `PdfRenderer`, WHICH IS THE PLATFORM — not a library, not a WebView.
 * Android's WebView has never shipped a PDF viewer at any Chromium version;
 * Chrome's belongs to Chrome. `PdfRenderer` is PDFium, has been in the OS
 * since API 21, and renders a page to a bitmap with no JavaScript anywhere
 * near a file somebody else uploaded.
 *
 * ⚠️ ONE THREAD OWNS THE DOCUMENT, AND THAT IS WHY THERE IS NO LOCK.
 * `PdfRenderer` allows exactly one open page per document and is not thread
 * safe, so every render AND the close itself run on one single-thread
 * executor, in the order they were queued. The first shape of this class used
 * a mutex instead and closed on whichever thread asked — which meant
 * `onDetachedFromWindow`, on the MAIN thread, blocked on the monitor until an
 * in-flight render finished. A page with a pathological path count renders for
 * seconds in PDFium and an interrupt does nothing to a native render, so
 * closing the sheet at the wrong moment was an ANR. Handing the close to the
 * thread that does the rendering removes the wait and the lock together.
 *
 * ⚠️ AND THE PAGE COUNT IS READ ONCE, UP FRONT. It is the only thing the main
 * thread ever wanted from the renderer, and reading it after the worker has
 * closed the document throws `IllegalStateException` on the main thread.
 *
 * ⚠️ A PAGE IS PAINTED WHITE BEFORE IT IS DRAWN. A PDF renders only its
 * marks: the paper is whatever was in the bitmap already. Skipping this gives
 * black pages on a dark phone, which reads as a broken file rather than a
 * missing fill.
 *
 * ⚠️ AND ONE SCALE SETS BOTH SIDES. Clamping width and height to the cap
 * SEPARATELY changes the aspect ratio, and `render` with a null transform
 * stretches to fill the bitmap rather than letterboxing into it — so anything
 * taller than the cap allowed was silently squashed. A4 (1.414) fitted and
 * looked perfect; a receipt or a plotter drawing did not.
 */
@SuppressLint("ViewConstructor")
class PdfPageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /**
   * React Native does not re-lay-out a view that asks for it, and a list that
   * fills itself asks constantly. See [ExpoView.shouldUseAndroidLayout].
   */
  override val shouldUseAndroidLayout: Boolean = true

  private val onFailed by EventDispatcher<Unit>()

  private val pages = RecyclerView(context).also {
    it.layoutManager = LinearLayoutManager(context)
    it.setBackgroundColor(Color.TRANSPARENT)
    it.layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    addView(it)
  }

  private var document: Document? = null
  private var source: String? = null

  /**
   * Open a `file://` URI, or say it could not be opened.
   *
   * ⚠️ EVERY FAILURE IS THE SAME ANSWER, BECAUSE THE FILE IS NOT TRUSTED.
   * A truncated upload, a password, something that is not a PDF at all: each
   * throws something different and none of them may take the app down. The
   * sheet above draws its "cannot be shown here" branch and offers the OS.
   *
   * ⚠️ AND THE DESCRIPTOR IS CLOSED BY WHOEVER STILL OWNS IT. When
   * `PdfRenderer`'s constructor is the thing that throws there is no
   * [Document] yet, so nothing downstream will ever close the descriptor this
   * function opened — a leaked file descriptor for the life of the process,
   * on the ONE path a damaged file is guaranteed to take.
   *
   * ⚠️ THE `uri == source` GUARD IS LOAD-BEARING. Expo calls every prop setter
   * on any prop change, so without it a theme flip — `uiMode` is in the
   * activity's `configChanges`, so dark mode never restarts it — would reopen
   * the file on every toggle.
   */
  fun open(uri: String) {
    if (uri == source) {
      return
    }

    source = uri
    release()

    var descriptor: ParcelFileDescriptor? = null

    try {
      val path = requireNotNull(Uri.parse(uri).path) { "not a file URI: $uri" }

      descriptor = ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)

      val opened = Document(PdfRenderer(descriptor), descriptor)

      document = opened
      pages.adapter = PageAdapter(opened, ::cannotDraw)
    } catch (failure: Exception) {
      runCatching { descriptor?.close() }
      release()
      onFailed(Unit)
    }
  }

  /**
   * ⚠️ SAID ONCE, AND ONLY FOR THE FIRST PAGE. PDFium opens plenty of damaged
   * documents that then render nothing, and a stack of blank white rectangles
   * with no message is the empty-grey-box failure the sheet exists to avoid.
   * A LATER page that will not draw is left blank instead: the rest of the
   * document is readable, and throwing it away would be the worse answer.
   */
  private fun cannotDraw() {
    release()
    onFailed(Unit)
  }

  /**
   * ⚠️ THE DESCRIPTOR IS THE LEAK, NOT THE BITMAPS. A `PdfRenderer` left open
   * holds a file descriptor for the life of the process, and a reader who
   * opens twenty files has twenty of them. The close is queued behind whatever
   * the worker is already drawing, which is what keeps it off this thread.
   */
  internal fun release() {
    val closing = document
    val adapter = pages.adapter as? PageAdapter

    document = null
    pages.adapter = null

    if (adapter == null) {
      closing?.close()
    } else {
      adapter.stop { closing?.close() }
    }
  }
}

/**
 * A renderer and the descriptor it reads, which have to close together.
 *
 * ⚠️ TOUCHED ONLY ON THE WORKER THREAD once it has been handed to a
 * [PageAdapter]. Nothing here is synchronised because nothing here is shared.
 */
private class Document(val renderer: PdfRenderer, private val descriptor: ParcelFileDescriptor) {
  fun close() {
    runCatching { renderer.close() }
    runCatching { descriptor.close() }
  }
}

private class PageAdapter(
  private val document: Document,
  private val onCannotDraw: () -> Unit,
) : RecyclerView.Adapter<PageHolder>() {
  private val work: ExecutorService = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val reported = AtomicBoolean(false)

  @Volatile
  private var stopped = false

  /** Read on the main thread, before any close can be queued. */
  private val count = document.renderer.pageCount

  override fun getItemCount(): Int = count

  override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PageHolder {
    val image = ImageView(parent.context).apply {
      adjustViewBounds = true
      scaleType = ImageView.ScaleType.FIT_CENTER
      layoutParams = RecyclerView.LayoutParams(
        RecyclerView.LayoutParams.MATCH_PARENT,
        RecyclerView.LayoutParams.WRAP_CONTENT
      )
    }

    return PageHolder(image)
  }

  override fun onBindViewHolder(holder: PageHolder, position: Int) {
    val width = holder.itemView.width.takeIf { it > 0 } ?: PAGE_WIDTH_FALLBACK

    // ⚠️ A PROVISIONAL HEIGHT, OR THE LIST BINDS THE WHOLE DOCUMENT AT ONCE.
    // An unrendered page is zero points tall, and a RecyclerView fills its
    // viewport — so with no guess it asks for every page of a 400-page file
    // before the first one has been drawn. A4 is the guess; the real bitmap
    // corrects it a moment later. ponytail: read the true sizes up front the
    // day a wrong guess is visible as a scroll jump.
    holder.itemView.minimumHeight = (width * A4).roundToInt()

    val token = position
    holder.token = token
    holder.image.setImageBitmap(null)

    work.execute {
      if (stopped) {
        return@execute
      }

      val page = render(position, width)

      if (page == null) {
        // Only the first page condemns the document — see `cannotDraw`.
        if (position == 0 && reported.compareAndSet(false, true)) {
          main.post { if (!stopped) onCannotDraw() }
        }

        return@execute
      }

      main.post {
        if (holder.token == token) {
          holder.itemView.minimumHeight = 0
          holder.image.setImageBitmap(page)
        }
      }
    }
  }

  /**
   * ⚠️ NOT RECYCLED BY HAND. `Bitmap.recycle()` on something an `ImageView`
   * may still be drawing is the classic "canvas: trying to use a recycled
   * bitmap" crash, and since Android 8 a bitmap's pixels are on the native
   * heap the collector already accounts for. Dropping the reference is enough
   * — at [MAX_EDGE] the handful the list keeps alive are bounded.
   */
  override fun onViewRecycled(holder: PageHolder) {
    holder.token = NOT_BOUND
    holder.image.setImageBitmap(null)
  }

  /**
   * Stop rendering and run [then] on the worker once it is idle.
   *
   * ⚠️ `execute` BEFORE `shutdown`, OR THE CLOSE IS REJECTED. Queued renders
   * still run, but each returns at its first line now that [stopped] is set,
   * so the queue drains without drawing anything and [then] follows straight
   * after whatever was already in flight.
   */
  fun stop(then: () -> Unit) {
    stopped = true
    main.removeCallbacksAndMessages(null)
    runCatching {
      work.execute(then)
      work.shutdown()
    }.onFailure { then() }
  }

  private fun render(index: Int, width: Int): Bitmap? = runCatching {
    document.renderer.openPage(index).use { page ->
      // ⚠️ ONE SCALE, SET BY WHICHEVER SIDE HITS THE CAP FIRST. Clamping the
      // two independently is what stretched tall pages.
      val scale = min(
        min(width, MAX_EDGE).toFloat() / page.width.toFloat(),
        MAX_EDGE.toFloat() / page.height.toFloat()
      )
      val wide = (page.width * scale).roundToInt().coerceAtLeast(1)
      val tall = (page.height * scale).roundToInt().coerceAtLeast(1)
      val bitmap = Bitmap.createBitmap(wide, tall, Bitmap.Config.ARGB_8888)

      bitmap.eraseColor(Color.WHITE)
      page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

      bitmap
    }
  }.getOrNull()

  private companion object {
    /** Before the list has been measured; corrected on the next bind. */
    const val PAGE_WIDTH_FALLBACK = 1080

    /** A4's ratio, the guess a page is worth before it has been rendered. */
    const val A4 = 1.414f

    /** No page is rendered larger than this on a side, whatever the paper. */
    const val MAX_EDGE = 2048

    const val NOT_BOUND = -1
  }
}

private class PageHolder(val image: ImageView) : RecyclerView.ViewHolder(image) {
  /** The page this holder is showing, so a late render lands on the right row. */
  var token: Int = -1
}
