package com.slashit.handoff

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File

/** Shares pictures out of the cache. A class of its own, because Android allows each provider only once. */
class PictureProvider : FileProvider()

/** Finds the apps on this phone that can take something over, and hands it to the one that was picked. */
class HandoffModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Handoff")

    // WhatsApp, WhatsApp Business and versions by others, which all have it in their ID.
    AsyncFunction("whatsapps") {
      installed(Intent(Intent.ACTION_SEND).setType("image/png")) { it.contains("whatsapp", ignoreCase = true) }
    }

    // Google Pay does not say that it takes UPI links, so it is asked for by its ID.
    AsyncFunction("payers") {
      val byLink = installed(Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?pa=a@b&pn=a&am=1.00&cu=INR"))) { true }
      val google = installed(Intent(Intent.ACTION_SEND).setType("image/png")) { it == GOOGLE_PAY }
      (byLink + google).distinctBy { it["id"] }.sortedBy { it["name"]!!.lowercase() }
    }

    // A second copy of an app belongs to another user of the phone and is not in the list. The phone asks which one to open.
    AsyncFunction("send") { app: String, text: String?, picture: Uri?, phone: String? ->
      val intent = Intent(Intent.ACTION_SEND).setPackage(app)
      if (text != null) intent.putExtra(Intent.EXTRA_TEXT, text)
      if (picture == null) {
        intent.setType("text/plain")
      } else {
        val shared = FileProvider.getUriForFile(context, "${context.packageName}.handoff", File(picture.path!!))
        intent.setType("image/png").putExtra(Intent.EXTRA_STREAM, shared).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri(null, shared)
      }
      // Only a hint: WhatsApp asks who to send it to when it does not use the number.
      if (phone != null) intent.putExtra("jid", "${phone.filter(Char::isDigit)}@s.whatsapp.net")
      open(intent)
    }

    AsyncFunction("saveToGallery") { picture: Uri, name: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction false
      val files = context.contentResolver
      val gallery = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
      clear()
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, "$name.png")
        put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
        put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER)
      }
      val saved = files.insert(gallery, values) ?: return@AsyncFunction false
      files.openOutputStream(saved)!!.use { out -> File(picture.path!!).inputStream().use { it.copyTo(out) } }
      true
    }

    AsyncFunction("clearGallery") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) clear()
    }

    // The link is a place inside the app. If the app does not know it any more, it opens as usual.
    AsyncFunction("open") { app: String, link: String? ->
      if (link != null) {
        try {
          return@AsyncFunction open(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(app))
        } catch (_: ActivityNotFoundException) {
        }
      }
      open(context.packageManager.getLaunchIntentForPackage(app) ?: error("$app cannot be opened"))
    }
  }

  /** Without a permission this finds only pictures that this app has made itself. */
  private fun clear() {
    context.contentResolver.delete(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "${MediaStore.MediaColumns.RELATIVE_PATH} = ?", arrayOf("$FOLDER/"))
  }

  private fun open(intent: Intent) {
    val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
    activity.startActivity(intent)
  }

  private fun installed(intent: Intent, wanted: (String) -> Boolean): List<Map<String, String>> {
    val packages = context.packageManager
    return packages.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
      .map { it.activityInfo.applicationInfo }
      .distinctBy { it.packageName }
      .filter { it.packageName != context.packageName && wanted(it.packageName) }
      .map { mapOf("id" to it.packageName, "name" to it.loadLabel(packages).toString(), "icon" to png(it.loadIcon(packages))) }
      .sortedBy { it["name"]!!.lowercase() }
  }

  private fun png(icon: Drawable): String {
    val bitmap = Bitmap.createBitmap(ICON, ICON, Bitmap.Config.ARGB_8888)
    icon.setBounds(0, 0, ICON, ICON)
    icon.draw(Canvas(bitmap))
    val bytes = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
    return "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
  }
}

private const val ICON = 144
private const val GOOGLE_PAY = "com.google.android.apps.nbu.paisa.user"
private const val FOLDER = "Pictures/SlashIt"
