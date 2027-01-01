import { knock, land, push, sink, slide, type Place } from "./snow";

/** How much makes a lump of its own when it falls off. */
const LUMP = 9;
/** In seconds, for one step of the snow as it slides. */
const MOMENT = 1 / 120;
/** More would only make slow phones slower. In milliseconds, a little less than 60 in a second. */
const FRAME = 12;

/** The snow on one card while it moves, with the finger that pushes it. It works by itself, so that a page is not drawn again for it. */
export class Pile {
  readonly snow: number[];
  /** Called with what changed, and with what fell off and where. */
  onShow: (i: number, high: number) => void = () => {};
  onFall: (amount: number, x: number, y: number, pushed: boolean) => void = () => {};
  private readonly xs: number[];
  private readonly most: number[];
  private readonly shown: number[];
  private hand: { x: number; last: number; way: number } | null = null;
  private left = 0;
  private right = 0;
  private frame = 0;

  constructor(
    private readonly places: Place[],
    deep: number[],
  ) {
    this.snow = [...deep];
    this.shown = [...deep];
    this.xs = places.map((place) => place.x);
    this.most = places.map((place) => place.most);
  }

  touch(x: number) {
    this.hand = { x, last: x, way: 1 };
  }
  move(x: number) {
    if (!this.hand) return;
    if (x !== this.hand.x) this.hand.way = x < this.hand.x ? -1 : 1;
    this.hand.x = x;
  }
  lift() {
    this.hand = null;
  }
  /** Takes off what is around one place. Returns how much that was. */
  tap(x: number): number {
    return knock(this.snow, this.xs, x);
  }
  /** What is missing comes back, and heaps sink. Returns whether it was not yet as it should be. */
  refill(deep: number[], chance: () => number): boolean {
    let more = sink(this.snow, deep, 1);
    for (let i = 0; i < 3; i++) more = land(this.snow, deep, 1.4, chance()) || more;
    return more || this.hand !== null;
  }

  /** Moves everything on. Returns whether something still moves. */
  step(seconds: number): boolean {
    const { snow, xs, most, hand, places } = this;
    let moves = hand !== null;
    for (let i = 0; i < Math.max(1, Math.round(seconds / MOMENT)); i++) {
      if (hand) {
        // Each time, or it slides past the finger and lies behind it again.
        const off = push(snow, xs, hand.last, hand.x, hand.way);
        if (hand.way < 0) this.left += off;
        else this.right += off;
        hand.last = hand.x;
      }
      const slid = slide(snow, most);
      this.left += slid.left;
      this.right += slid.right;
      moves = moves || slid.moves;
    }
    // A little waits at the edge until there is enough for a lump.
    const ready = (amount: number) => amount > LUMP || (!moves && amount > 1);
    if (ready(this.left)) {
      this.onFall(this.left, xs[0]!, places[0]!.y, hand !== null);
      this.left = 0;
    }
    if (ready(this.right)) {
      this.onFall(this.right, xs.at(-1)!, places.at(-1)!.y, hand !== null);
      this.right = 0;
    }
    return moves;
  }

  private show() {
    for (const [i, high] of this.snow.entries()) {
      if (Math.abs(high - this.shown[i]!) < 0.04) continue;
      this.shown[i] = high;
      this.onShow(i, high);
    }
  }
  /** Goes on until everything lies still. */
  run() {
    if (this.frame) return;
    let before = performance.now();
    const next = () => {
      const now = performance.now();
      if (now - before < FRAME) {
        this.frame = requestAnimationFrame(next);
        return;
      }
      const moves = this.step(Math.min(0.05, (now - before) / 1000));
      before = now;
      this.show();
      this.frame = moves ? requestAnimationFrame(next) : 0;
    };
    this.frame = requestAnimationFrame(next);
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}
