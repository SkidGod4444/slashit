import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { PixelRatio, StyleSheet, View } from "react-native";
import { captureRef } from "react-native-view-shot";

/** The width of every picture before it is made larger, and how much larger, so that it is sharp on every phone. */
export const DRAWN_WIDTH = 360;
const SHARP = 3;

export type OnDrawn = (file: Promise<string>) => void;

/** Draws what is in it out of sight, and hands over the file once `ready`. */
export function Drawn({ ready = true, exact, onDrawn, children }: { ready?: boolean; /** Keeps the phone's own pixels, for edges that must not be blurred. */ exact?: boolean; onDrawn: OnDrawn; children: ReactNode }) {
  const picture = useRef<ComponentRef<typeof View>>(null);
  const [height, setHeight] = useState(0);
  const drawn = useRef(false);
  const draw = () => {
    if (drawn.current) return;
    drawn.current = true;
    const size = exact ? {} : { width: DRAWN_WIDTH * SHARP, height: Math.round(height * SHARP) };
    // One more frame, so that everything in it is on the picture.
    requestAnimationFrame(() => onDrawn(captureRef(picture, { format: "png", result: "tmpfile", ...size }).then((file) => (file.startsWith("file:") ? file : `file://${file}`))));
  };
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.away}>
      <View ref={picture} collapsable={false} onLayout={(event) => setHeight(event.nativeEvent.layout.height)} style={{ width: PixelRatio.roundToNearestPixel(DRAWN_WIDTH) }}>
        {children}
      </View>
      {/* Laid out once everything is there, which is when the picture can be taken. */}
      {ready && height > 0 ? <View onLayout={draw} style={styles.last} /> : null}
    </View>
  );
}

/** Makes a picture of something. `picture` has to be on the screen while it is drawn, where nobody sees it. */
export function useDrawing(): { draw: (what: (onDrawn: OnDrawn) => ReactNode) => Promise<string>; picture: ReactNode } {
  const [picture, setPicture] = useState<ReactNode>(null);
  const draw = (what: (onDrawn: OnDrawn) => ReactNode) => new Promise<string>((resolve) => setPicture(what(resolve))).finally(() => setPicture(null));
  return { draw, picture };
}

const styles = StyleSheet.create({
  away: { position: "absolute", left: -2000, top: 0 },
  last: { width: 1, height: 1 },
});
