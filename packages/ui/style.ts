import { checking, hairlineWidth } from './style-environment';

/**
 * What a style object may say, and the guard that means it.
 *
 * ⚠️ THIS FILE IS THE WHOLE POINT OF THE PACKAGE. `View` and `Text` are twenty
 * lines each and could be written inline anywhere; what cannot be written
 * inline is the rule that a Tier A component's appearance uses only properties
 * React Native also has. Without it "we could move to react-native-web later"
 * decays into a claim nobody has checked, and the checking happens on the day
 * of the move, against 8,000 lines.
 *
 * ⚠️ IT THROWS, IN DEVELOPMENT, AT MODULE SCOPE. `StyleSheet.create()` is
 * called where a component is defined rather than where it renders, so a
 * refused property fails on the first import of that file — a blank page and a
 * named property in the console, not a subtly wrong margin discovered in a
 * screenshot. In production it is the identity function: the check has already
 * been paid for by every developer and every test run.
 */

/**
 * A shadow's own offset — the one style value in React Native that is neither
 * a string nor a number.
 *
 * ⚠️ IT IS WHY `Style` BELOW ADMITS AN OBJECT AT ALL. `boxShadow` is refused
 * (see `REFUSED`), so the only way to lift a card off the page is the
 * `shadowColor`/`shadowOffset`/`shadowOpacity`/`shadowRadius` quartet React
 * Native reads — and `shadowOffset` is `{ width, height }` on both platforms.
 * `textShadowOffset` is the same shape.
 */
export interface ShadowOffset {
  width: number;
  height: number;
}

/**
 * One step of a `transform` list — `{ rotateY: '180deg' }`, `{ scale: 1.2 }`.
 *
 * ⚠️ IT IS WHY `Style` BELOW ADMITS AN ARRAY, and it is the second value in
 * React Native that is neither a string nor a number. React Native has no CSS
 * `transform` STRING at all: `transform` is a list of one-key steps on both
 * platforms, and react-native-web serialises that list back to the CSS form
 * itself. Typed as one loose key per step on purpose — the step names are a
 * long per-version list (`perspective`, `rotate`, `rotateX/Y/Z`, `scale`,
 * `scaleX/Y`, `translateX/Y`, `skewX/Y`), and spelling them out here would be
 * the allowlist `REFUSED` below already argues against.
 *
 * ⚠️ ADDED 2026-09-15, AND THE GAP IT CLOSES WAS SILENT. `HabitsView`'s two
 * flip faces have said `transform: [{ rotateY: '180deg' }]` — the only
 * spelling React Native accepts — since they shipped, and this type refused
 * it. Nothing in the normal loop typechecks, so the error sat there: `npm run
 * build` does not, and vitest does not.
 */
export interface TransformStep {
  [step: string]: string | number;
}

/**
 * A style object. Numbers are pixels, exactly as React Native reads them.
 *
 * ⚠️ `readonly string[]` IS FOR `fontVariant` — `['tabular-nums', …]`, the
 * one other React Native style property (besides `transform`) that is an
 * array rather than a string or a number. Same gap this file's own
 * `TransformStep` docblock already tells the story of: nothing in the normal
 * loop typechecks a Tier A style object, so a wrongly-typed one compiles
 * silently until someone reaches for the array shape RN actually wants.
 */
export type Style = Record<
  string,
  string | number | ShadowOffset | readonly TransformStep[] | readonly string[] | undefined
>;

/** What `style` props accept: one object, several, or nothing. */
export type StyleProp = Style | false | null | undefined | readonly StyleProp[];

/**
 * Properties React Native does not have, with what to write instead.
 *
 * ⚠️ A DENYLIST, NOT AN ALLOWLIST, AND THAT IS THE WEAKER CHOICE MADE ON
 * PURPOSE. React Native's supported set is large, moves between versions, and
 * differs per platform; an allowlist would refuse valid styles and be edited
 * every week until somebody deleted it. What this catches is the SHORT list of
 * things a web developer reaches for by habit and that have no native
 * equivalent at all — which is the failure mode that actually happens.
 */
const REFUSED: Record<string, string> = {
  float: 'no float in React Native — use flexDirection',
  clear: 'no float in React Native — use flexDirection',
  gridArea: 'no CSS Grid in React Native — use flex',
  gridTemplateColumns: 'no CSS Grid in React Native — use flex',
  gridTemplateRows: 'no CSS Grid in React Native — use flex',
  gridColumn: 'no CSS Grid in React Native — use flex',
  gridRow: 'no CSS Grid in React Native — use flex',
  gridGap: 'no CSS Grid in React Native — `gap` is supported, `gridGap` is not',
  boxShadow: 'use shadowColor / shadowOffset / shadowOpacity / shadowRadius / elevation',
  textShadow: 'use textShadowColor / textShadowOffset / textShadowRadius',
  transition: 'React Native animates with Animated / Reanimated, never in style',
  animation: 'React Native animates with Animated / Reanimated, never in style',
  filter: 'no filter in React Native',
  backdropFilter: 'no backdrop-filter in React Native',
  clipPath: 'no clip-path in React Native — use overflow: hidden and borderRadius',
  cursor: 'a native surface has no cursor — Pressable already sets one on the web',
  content: 'no pseudo-elements in React Native — render the thing',
  willChange: 'a browser hint with no native meaning',
  isolation: 'no stacking-context control in React Native',
  mixBlendMode: 'no blend modes in React Native',
  outline: 'use borderColor, or leave focus to the platform',
  visibility: 'render it or do not',
  whiteSpace: 'React Native wraps by default — use numberOfLines to clamp',
};

/** Values a property may not take, whatever the property is. */
const REFUSED_VALUES: Record<string, Record<string, string>> = {
  position: {
    sticky: 'React Native has `relative` and `absolute` only',
    fixed: 'React Native has `relative` and `absolute` only',
  },
  display: {
    grid: 'no CSS Grid in React Native',
    block: 'React Native lays out with flex — `flex` or `none`',
    inline: 'React Native lays out with flex — `flex` or `none`',
    'inline-block': 'React Native lays out with flex — `flex` or `none`',
    table: 'React Native lays out with flex — `flex` or `none`',
  },
};

export class StyleError extends Error {
  readonly property: string;

  constructor(property: string, why: string) {
    super(`${property} is not a React Native style property: ${why}`);
    this.name = 'StyleError';
    this.property = property;
  }
}

/** Throw if this object says anything a native renderer could not draw. */
export function assertStyle(style: Style, where?: string): void {
  for (const [property, value] of Object.entries(style)) {
    if (value === undefined) continue;

    const refused = REFUSED[property];

    if (refused !== undefined) {
      throw new StyleError(where === undefined ? property : `${where}.${property}`, refused);
    }

    const values = REFUSED_VALUES[property];

    if (values !== undefined && typeof value === 'string' && values[value] !== undefined) {
      throw new StyleError(
        where === undefined ? property : `${where}.${property}`,
        `${values[value]} (got ${value})`
      );
    }

    // ⚠️ `lineHeight` IS PIXELS, NEVER A MULTIPLIER. CSS reads a bare `1.4` as
    // "1.4 times the font size"; React Native has no such form, and
    // react-native-web — which appends `px` to every number outside its
    // unitless list, and `lineHeight` is not on it — renders it as `1.4px`.
    // Measured 2026-09-05: four components and the shipped `TrashRow` said
    // `1.4`/`1.6` and drew glyphs taller than their own line boxes. Nothing
    // under 4 is a line height anybody meant.
    if (property === 'lineHeight' && typeof value === 'number' && value < 4) {
      throw new StyleError(
        where === undefined ? property : `${where}.${property}`,
        `lineHeight is in pixels in React Native and react-native-web would draw ${value} as ${value}px — write the pixel height (a 13px face at 1.4 is 18)`
      );
    }
  }
}

/**
 * One object out of whatever a `style` prop was given.
 *
 * ⚠️ LATER WINS, AND `false` IS A MEMBER RATHER THAN AN ERROR. Both are React
 * Native's own semantics for `style={[base, isOn && active]}`, which is the
 * spelling every component here uses to avoid a conditional in JSX.
 */
export function flatten(prop: StyleProp): Style {
  if (prop === null || prop === undefined || prop === false) return {};

  if (Array.isArray(prop)) {
    let out: Style = {};

    for (const member of prop) out = { ...out, ...flatten(member) };

    return out;
  }

  return prop as Style;
}

export const StyleSheet = {
  /**
   * Register styles. Identity, plus the check.
   *
   * The return type is the argument's, so `styles.row` keeps its keys and a
   * typo in a component is a compile error rather than an undefined style.
   */
  create<T extends Record<string, Style>>(styles: T): T {
    if (checking()) {
      for (const [name, style] of Object.entries(styles)) assertStyle(style, name);
    }

    return styles;
  },

  flatten,

  /** One physical pixel, in the units `Style` uses. */
  hairlineWidth,
};
