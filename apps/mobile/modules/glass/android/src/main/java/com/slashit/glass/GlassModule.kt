package com.slashit.glass

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Liquid glass for Android. Everything runs on the graphics chip, so it keeps up with scrolling. */
class GlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SlashitGlass")

    View(GlassBackdrop::class) {
      Name("GlassBackdrop")
    }

    View(GlassPane::class) {
      Name("GlassPane")
      Prop("radius") { view: GlassPane, value: Float -> view.radius = value }
      Prop("blur") { view: GlassPane, value: Float -> view.blur = value }
      Prop("tint") { view: GlassPane, value: Int -> view.tint = value }
    }
  }
}
