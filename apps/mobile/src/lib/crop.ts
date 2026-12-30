/** How a picture lies under the round window: how far it is enlarged, and how far its middle is from the window's middle. */
export type Placing = { zoom: number; x: number; y: number };
type Size = { width: number; height: number };

export const MAX_ZOOM = 5;

/** The scale at which the picture just covers the window. */
export function coverScale({ width, height }: Size, window: number) {
  "worklet";
  return window / Math.min(width, height);
}

/** The nearest placing at which the picture still covers the window. */
export function keepCovered(picture: Size, window: number, { zoom, x, y }: Placing): Placing {
  "worklet";
  const size = Math.min(Math.max(zoom, 1), MAX_ZOOM);
  const scale = coverScale(picture, window) * size;
  const within = (value: number, length: number) => {
    const room = (length * scale - window) / 2;
    return Math.min(Math.max(value, -room), room);
  };
  return { zoom: size, x: within(x, picture.width), y: within(y, picture.height) };
}

/** Zooms so that the point between the fingers stays where it is. */
export function zoomAround({ zoom, x, y }: Placing, to: number, point: { x: number; y: number }): Placing {
  "worklet";
  const size = Math.min(Math.max(to, 1), MAX_ZOOM);
  const by = size / zoom;
  return { zoom: size, x: point.x - (point.x - x) * by, y: point.y - (point.y - y) * by };
}

/** The square of the picture that is under the window, in whole pixels of the picture. */
export function cropOf(picture: Size, window: number, placing: Placing) {
  const { zoom, x, y } = keepCovered(picture, window, placing);
  const scale = coverScale(picture, window) * zoom;
  const side = Math.max(1, Math.min(Math.floor(window / scale), picture.width, picture.height));
  const start = (length: number, moved: number) => Math.min(Math.max(Math.round(length / 2 - moved / scale - side / 2), 0), length - side);
  return { originX: start(picture.width, x), originY: start(picture.height, y), width: side, height: side };
}
