package com.nosyaj.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.media.ExifInterface
import android.graphics.pdf.PdfDocument
import android.os.Bundle
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(NativeBridge(this, webView), "NosyajNative")
  }
}

// Bridge for window.NosyajNative.capture(), share(fileName), printBatch(optionsJson)
// and deleteFiles(namesJson). All captures stay in one folder: cache/captures.
// Methods run on the WebView bridge thread. UI work is posted to the main thread.
class NativeBridge(
  private val activity: MainActivity,
  private val webView: WebView
) {
  private var capturePending = false

  private fun captureDir(): File = File(activity.cacheDir, "captures").apply { mkdirs() }

  private fun findCapture(name: String): File? {
    if (name.isEmpty() || name.contains('/') || name.contains('\\')) return null
    return File(captureDir(), name).takeIf { it.exists() }
  }

  // Decode a photo and apply its EXIF rotation tag so phone photos print upright.
  private fun decodeOriented(file: File): Bitmap? {
    val bitmap = BitmapFactory.decodeFile(file.absolutePath) ?: return null
    val orientation = try {
      @Suppress("DEPRECATION")
      ExifInterface(file.absolutePath).getAttributeInt(
        ExifInterface.TAG_ORIENTATION,
        ExifInterface.ORIENTATION_NORMAL
      )
    } catch (e: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.postRotate(90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.postRotate(270f)
        matrix.postScale(-1f, 1f)
      }
      else -> return bitmap
    }
    return try {
      val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
      if (rotated !== bitmap) bitmap.recycle()
      rotated
    } catch (e: Exception) {
      bitmap
    }
  }

  @JavascriptInterface
  fun capture() {
    activity.runOnUiThread {
      if (capturePending) return@runOnUiThread
      capturePending = true
      val file = File(captureDir(), "page_${System.currentTimeMillis()}.jpg")
      try {
        val uri = FileProvider.getUriForFile(
          activity,
          "${activity.packageName}.fileprovider",
          file
        )
        val intent = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).apply {
          putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
          addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.launchActivityForResult(intent) { result ->
          capturePending = false
          val ok = result != null &&
            result.resultCode == Activity.RESULT_OK &&
            file.exists() && file.length() > 0
          if (ok) {
            val dataUrl =
              "data:image/jpeg;base64," + Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
            val payload = JSONObject()
              .put("dataUrl", dataUrl)
              .put("fileName", file.name)
              .put("mimeType", "image/jpeg")
              .toString()
            sendResult(payload)
          } else {
            file.delete()
            sendResult("null")
          }
        }
      } catch (e: Exception) {
        capturePending = false
        file.delete()
        sendResult("null")
      }
    }
  }

  private fun sendResult(payload: String) {
    webView.post {
      webView.evaluateJavascript(
        "window.__nosyajCaptureResult && window.__nosyajCaptureResult($payload)",
        null
      )
    }
  }

  @JavascriptInterface
  fun share(fileName: String): String {
    val file = findCapture(fileName) ?: return "Capture a photo first."
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
    val send = Intent(Intent.ACTION_SEND).apply {
      type = "image/jpeg"
      putExtra(Intent.EXTRA_STREAM, uri)
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val chooser = Intent.createChooser(send, "Share photo")
    activity.runOnUiThread {
      try {
        activity.startActivity(chooser)
      } catch (e: Exception) {
        // No share target available.
      }
    }
    return ""
  }

  @JavascriptInterface
  fun deleteFiles(namesJson: String): String {
    return try {
      val names = JSONArray(namesJson)
      for (i in 0 until names.length()) {
        findCapture(names.optString(i))?.delete()
      }
      ""
    } catch (e: Exception) {
      e.message ?: "Cannot remove the pages."
    }
  }

  // optionsJson: { "files": ["page_1.jpg", ...], "widthMm": 210, "heightMm": 297, "fit": "fit" | "fill" | "actual" }
  @JavascriptInterface
  fun printBatch(optionsJson: String): String {
    val names: JSONArray
    val widthMm: Double
    val heightMm: Double
    val fit: String
    try {
      val options = JSONObject(optionsJson)
      names = options.getJSONArray("files")
      widthMm = options.getDouble("widthMm")
      heightMm = options.getDouble("heightMm")
      fit = options.optString("fit", "fit")
    } catch (e: Exception) {
      return "Invalid print options."
    }
    if (names.length() == 0) return "Capture a photo first."
    if (widthMm < 25.0 || heightMm < 25.0 || widthMm > 2000.0 || heightMm > 2000.0) {
      return "Use a paper size from 25 to 2000 mm."
    }
    if (fit != "fit" && fit != "fill" && fit != "actual") {
      return "Unknown scale option."
    }
    val files = ArrayList<File>()
    for (i in 0 until names.length()) {
      val file = findCapture(names.optString(i))
      if (file == null) return "A page in this batch is missing."
      files.add(file)
    }

    activity.runOnUiThread {
      val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
      val adapter = object : PrintDocumentAdapter() {
        override fun onLayout(
          oldAttributes: PrintAttributes?,
          newAttributes: PrintAttributes?,
          cancellationSignal: android.os.CancellationSignal?,
          callback: LayoutResultCallback,
          extras: Bundle?
        ) {
          if (cancellationSignal?.isCanceled == true) {
            callback.onLayoutCancelled()
            return
          }
          val info = PrintDocumentInfo.Builder("nosyaj_print.pdf")
            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
            .setPageCount(files.size)
            .build()
          callback.onLayoutFinished(info, true)
        }

        override fun onWrite(
          pages: Array<out PageRange>?,
          destination: android.os.ParcelFileDescriptor,
          cancellationSignal: android.os.CancellationSignal?,
          callback: WriteResultCallback
        ) {
          val pdf = PdfDocument()
          try {
            // Paper size in PDF points (1 inch = 25.4 mm = 72 points).
            val baseW = (widthMm * 72.0 / 25.4).roundToInt().coerceAtLeast(1)
            val baseH = (heightMm * 72.0 / 25.4).roundToInt().coerceAtLeast(1)
            val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
            for ((index, file) in files.withIndex()) {
              if (cancellationSignal?.isCanceled == true) {
                pdf.close()
                callback.onWriteCancelled()
                return
              }
              val bitmap = decodeOriented(file)
                ?: throw IllegalStateException("Cannot read page ${index + 1}.")
              // Landscape photos get a landscape page.
              val landscape = bitmap.width > bitmap.height
              val pageW = if (landscape) baseH else baseW
              val pageH = if (landscape) baseW else baseH
              val pageInfo = PdfDocument.PageInfo.Builder(pageW, pageH, index + 1).create()
              val page = pdf.startPage(pageInfo)
              val bw = bitmap.width.toFloat()
              val bh = bitmap.height.toFloat()
              when (fit) {
                "fill" -> {
                  // Scale to cover the whole page, then crop the overflow from the center.
                  val scale = max(pageW / bw, pageH / bh)
                  val srcW = min(bw, pageW / scale).roundToInt().coerceAtLeast(1)
                  val srcH = min(bh, pageH / scale).roundToInt().coerceAtLeast(1)
                  val left = (bitmap.width - srcW) / 2
                  val top = (bitmap.height - srcH) / 2
                  page.canvas.drawBitmap(
                    bitmap,
                    Rect(left, top, left + srcW, top + srcH),
                    Rect(0, 0, pageW, pageH),
                    paint
                  )
                }
                "actual" -> {
                  // 1 image pixel = 1/96 inch. Overflow is cut by the page edge.
                  val scale = 72f / 96f
                  val drawW = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
                  val drawH = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
                  val left = (pageW - drawW) / 2
                  val top = (pageH - drawH) / 2
                  page.canvas.drawBitmap(
                    bitmap,
                    Rect(0, 0, bitmap.width, bitmap.height),
                    Rect(left, top, left + drawW, top + drawH),
                    paint
                  )
                }
                else -> {
                  // Fit: show the whole photo, keep the aspect ratio, center it.
                  val scale = min(pageW / bw, pageH / bh)
                  val drawW = (bitmap.width * scale).roundToInt().coerceAtLeast(1)
                  val drawH = (bitmap.height * scale).roundToInt().coerceAtLeast(1)
                  val left = (pageW - drawW) / 2
                  val top = (pageH - drawH) / 2
                  page.canvas.drawBitmap(
                    bitmap,
                    Rect(0, 0, bitmap.width, bitmap.height),
                    Rect(left, top, left + drawW, top + drawH),
                    paint
                  )
                }
              }
              pdf.finishPage(page)
              bitmap.recycle()
            }
            FileOutputStream(destination.fileDescriptor).use { output ->
              pdf.writeTo(output)
            }
            pdf.close()
            callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
          } catch (e: Exception) {
            pdf.close()
            callback.onWriteFailed(e.message)
          }
        }
      }
      printManager.print("Nosyaj print", adapter, null)
    }
    return ""
  }
}
