package com.slashit.textreader

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TextReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TextReader")

    AsyncFunction("readText") { uri: Uri, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val image = InputImage.fromFilePath(context, uri)
      // ML Kit reports positions for the upright image, so a turned photo swaps its sides.
      val turned = image.rotationDegrees % 180 != 0
      val width = (if (turned) image.height else image.width).toDouble()
      val height = (if (turned) image.width else image.height).toDouble()

      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { result ->
          val lines = result.textBlocks.flatMap { it.lines }.mapNotNull { line ->
            line.boundingBox?.let { box ->
              mapOf(
                "text" to line.text,
                "x" to box.left / width,
                "y" to box.top / height,
                "width" to box.width() / width,
                "height" to box.height() / height
              )
            }
          }
          promise.resolve(lines)
        }
        .addOnFailureListener { promise.reject("ERR_TEXT_READER", "Could not read the text in this image", it) }
        .addOnCompleteListener { recognizer.close() }
    }
  }
}
