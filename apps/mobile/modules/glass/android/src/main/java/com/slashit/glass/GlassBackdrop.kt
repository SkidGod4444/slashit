package com.slashit.glass

import android.content.Context
import android.graphics.Canvas
import android.graphics.RenderNode
import android.os.Build
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** The page behind the glass. It draws its children as usual, and keeps the drawing so that glass above it can draw it again. */
class GlassBackdrop(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  val picture: RenderNode? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) RenderNode("glass-backdrop") else null

  init {
    // Like every other view of React Native, so that shadows and fades may reach outside their own view.
    clipChildren = false
  }

  // React Native has already placed the children. Left to itself, this view would put them side by side.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun dispatchDraw(canvas: Canvas) {
    val node = picture
    if (node == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !canvas.isHardwareAccelerated) {
      super.dispatchDraw(canvas)
      return
    }
    node.setPosition(0, 0, width, height)
    val into = node.beginRecording()
    try {
      super.dispatchDraw(into)
    } finally {
      node.endRecording()
    }
    canvas.drawRenderNode(node)
  }
}
