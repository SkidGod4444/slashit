import { StyleSheet } from "react-native";

type Hex = `#${string}`;

/**
 * Orange on paper white. On an amount, orange means money coming to you, plain ink means money you owe, and red means something is wrong.
 * `brand` is the icon's orange, for shapes and large bold text. `accent` is a little darker, so small text can be read on paper.
 */
const colors = {
  brand: "#E85500",
  accent: "#C54400",
  onAccent: "#FFFFFF",
  accentSoft: "#FFD3B8",
  owe: "#1E1410",
  alert: "#B3261E",
  ink: "#1E1410",
  soft: "#6E625C",
  mine: "#9A8F88",
  // The page is paper white and cards are a brighter sheet on it. Cards darker than the page would make orange text hard to read.
  background: "#F9F7F1",
  card: "#FFFDF9",
  line: "#E6E0D4",
  track: "#ECE7DC",
  bar: "#FFBE96",
} satisfies Record<string, Hex>;

/** The app is light on every phone, whatever the phone itself is set to. */
export const useColors = () => colors;

/** What every card and button-like sheet is made of: warm white that lets a little of the page through, with a lit edge. */
export const { sheet } = StyleSheet.create({
  sheet: {
    borderWidth: 1,
    borderColor: "#FFFFFF",
    borderCurve: "continuous",
    backgroundColor: "rgba(255, 253, 249, 0.78)",
    boxShadow: "0 8px 24px rgba(120, 60, 15, 0.09), 0 0 1px rgba(90, 40, 10, 0.3)",
  },
});
