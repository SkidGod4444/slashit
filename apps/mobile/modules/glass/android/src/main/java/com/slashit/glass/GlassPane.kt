package com.slashit.glass

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlin.math.ceil

/** A pane of glass. It shows the nearest GlassBackdrop that is beside it or beside one of its parents, blurred and bent at the edge. */
class GlassPane(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  /** In dp, like every length that comes from the app. */
  var radius = 0f
    set(value) { field = value; invalidate() }
  var blur = 8f
    set(value) { field = value; invalidate() }
  var tint = Color.TRANSPARENT
    set(value) { field = value; invalidate() }

  private val lens = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Lens(resources.displayMetrics.density) else null
  private var page: GlassBackdrop? = null
  private val here = IntArray(2)
  private val there = IntArray(2)
  private var x = 0
  private var y = 0

  // What is on the page redraws by itself. Only a pane that moved over the page has to be drawn again.
  private val follow = ViewTreeObserver.OnPreDrawListener {
    val behind = page?.takeIf { it.isAttachedToWindow } ?: findPage()?.also { page = it; invalidate() }
    if (behind != null) {
      getLocationInWindow(here)
      behind.getLocationInWindow(there)
      if (here[0] - there[0] != x || here[1] - there[1] != y) {
        x = here[0] - there[0]
        y = here[1] - there[1]
        invalidate()
      }
    }
    true
  }

  init {
    setWillNotDraw(false)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(follow)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(follow)
    page = null
    super.onDetachedFromWindow()
  }

  private fun findPage(): GlassBackdrop? {
    var inside = parent as? ViewGroup
    var from: ViewGroup = this
    while (inside != null) {
      for (i in 0 until inside.childCount) {
        val child = inside.getChildAt(i)
        if (child is GlassBackdrop && child !== from) return child
      }
      from = inside
      inside = inside.parent as? ViewGroup
    }
    return null
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val picture = page?.picture
    if (lens == null || picture == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !canvas.isHardwareAccelerated || width == 0 || height == 0) return
    lens.draw(canvas, picture, x, y, width, height, radius, blur, tint)
  }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private class Lens(private val dp: Float) {
  private val node = RenderNode("glass-pane")
  private val shader = RuntimeShader(GLASS)
  private var look: List<Any>? = null

  fun draw(canvas: Canvas, page: RenderNode, x: Int, y: Int, width: Int, height: Int, radius: Float, blur: Float, tint: Int) {
    // Some of the page around the pane, so that the blur has something to mix in at the edge.
    val room = ceil(blur * dp * 2).toInt()
    node.setPosition(-room, -room, width + room, height + room)
    node.clipToBounds = true
    val into = node.beginRecording()
    into.translate((room - x).toFloat(), (room - y).toFloat())
    into.drawRenderNode(page)
    node.endRecording()

    val next = listOf<Any>(width, height, radius, blur, tint)
    if (next != look) {
      look = next
      val corner = (radius * dp).coerceAtMost(minOf(width, height) / 2f)
      shader.setFloatUniform("box", room.toFloat(), room.toFloat(), (room + width).toFloat(), (room + height).toFloat())
      shader.setFloatUniform("corner", corner)
      shader.setFloatUniform("rim", (18 * dp).coerceAtMost(minOf(width, height) * 0.42f))
      shader.setFloatUniform("dp", dp)
      shader.setFloatUniform("tint", Color.red(tint) / 255f, Color.green(tint) / 255f, Color.blue(tint) / 255f, Color.alpha(tint) / 255f)
      val glass = RenderEffect.createRuntimeShaderEffect(shader, "page")
      val soft = RenderEffect.createBlurEffect(blur * dp, blur * dp, Shader.TileMode.CLAMP)
      node.setRenderEffect(if (blur > 0) RenderEffect.createChainEffect(glass, soft) else glass)
    }
    canvas.drawRenderNode(node)
  }
}

/** A rounded pane with a curved edge, lit from the top left. The edge bends the page inwards, and splits its colours a little. */
private const val GLASS = """
uniform shader page;
uniform float4 box;
uniform float corner;
uniform float rim;
uniform float dp;
uniform float4 tint;

float outside(float2 p, float2 h) {
  float2 q = abs(p) - h + corner;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
}

half4 main(float2 at) {
  float2 h = (box.zw - box.xy) * 0.5;
  float2 p = at - (box.xy + box.zw) * 0.5;
  float d = outside(p, h);
  if (d > 1.0) return half4(0.0);

  float2 n = float2(outside(p + float2(1.0, 0.0), h) - outside(p - float2(1.0, 0.0), h), outside(p + float2(0.0, 1.0), h) - outside(p - float2(0.0, 1.0), h));
  n = n / max(length(n), 0.001);
  float t = clamp(1.0 + d / rim, 0.0, 1.0);
  float bend = (1.0 - sqrt(max(0.0, 1.0 - t * t))) * rim * 2.1;
  float3 c = float3(page.eval(at - n * bend * 0.86).r, page.eval(at - n * bend).g, page.eval(at - n * bend * 1.14).b);

  float grey = dot(c, float3(0.213, 0.715, 0.072));
  c = mix(float3(grey), c, 1.5);
  // The colour thins out towards the rim, where the glass bends the most. The middle stays even, for text.
  c = mix(c, tint.rgb, tint.a * (1.0 - 0.7 * t * t));

  float lit = dot(n, float2(-0.55, -0.835));
  float edge = smoothstep(-1.5 * dp, -0.4 * dp, d);
  c += t * t * max(lit, 0.0) * 0.16;
  c -= t * t * t * max(-lit, 0.0) * 0.10;
  c += edge * (0.18 + 0.82 * lit * lit) * 0.75;

  float cover = clamp(0.5 - d, 0.0, 1.0);
  return half4(half3(clamp(c, 0.0, 1.0)) * cover, cover);
}
"""
