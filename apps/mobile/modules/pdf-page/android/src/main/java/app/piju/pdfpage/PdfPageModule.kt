package app.piju.pdfpage

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The Android half of the file preview's PDF branch.
 *
 * ⚠️ ANDROID ONLY, ON PURPOSE. iOS draws a PDF in a `WKWebView` and has since
 * the sheet was written — `WKWebView` renders PDFs and needs nothing from us.
 * This module exists because Android's WebView does not, and it is registered
 * for no other platform so that the iOS build carries none of it.
 */
class PdfPageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PijuPdfPage")

    View(PdfPageView::class) {
      Name("PijuPdfPageView")

      Events("onFailed")

      Prop("uri") { view: PdfPageView, uri: String ->
        view.open(uri)
      }

      /**
       * ⚠️ DESTRUCTION, NOT DETACHMENT. Releasing in `onDetachedFromWindow`
       * closed the document on a move React Native makes on its own:
       * expo-modules-core's own `OnAttachAfterDetachmentListener` warns that
       * it "can synchronously detach and reattach native children during view
       * reparenting, and those moves should not be treated like a full
       * detach". A reattached view kept its `uri`, so the prop setter's guard
       * returned early and left a blank box that never reported anything.
       */
      OnViewDestroys { view: PdfPageView ->
        view.release()
      }
    }
  }
}
