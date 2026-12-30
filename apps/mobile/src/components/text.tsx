import { useState, type ComponentProps } from "react";
import { StyleSheet, Text as PlainText, TextInput as PlainInput, type TextProps } from "react-native";

/** Headings and figures are set in Bricolage Grotesque, and everything smaller in Figtree. */
export const fontFor = (size = 14) => ({ fontFamily: size >= 20 ? "Bricolage Grotesque" : "Figtree", includeFontPadding: false }) as const;

export function Text({ style, ...props }: TextProps) {
  return <PlainText {...props} style={[fontFor(StyleSheet.flatten(style)?.fontSize), style]} />;
}

/**
 * React Native writes a `defaultValue` that changes into the box, over what was typed since. Ours come from what is being
 * typed, so only the first one counts. A new `key` is how another text gets into a box.
 */
export function TextInput({ style, defaultValue, ...props }: ComponentProps<typeof PlainInput>) {
  const [first] = useState(defaultValue);
  return <PlainInput {...props} defaultValue={first} style={[fontFor(StyleSheet.flatten(style)?.fontSize), style]} />;
}
