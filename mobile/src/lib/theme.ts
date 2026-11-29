/**
 * The app's colours, named once.
 *
 * They were hex literals repeated across the screens until a third screen
 * wanted them. Nothing here is clever; it exists so that "the green" is one
 * green, and so that a new screen does not invent a slightly different
 * paper white.
 */
export const C = {
  /** Page background — the warm off-white the web app uses. */
  paper: "#fffdf8",
  /** Panels sitting on the paper: the editors. */
  panel: "#f7f2e8",
  ink: "#2b2420",
  muted: "#7a7268",
  hint: "#8a8276",
  /** Placeholder text, and the big letter standing in for a cover. */
  placeholder: "#9a9388",
  /** The one accent: shelves, actions, progress. */
  green: "#3f6b4f",
  pill: "#f1ebdf",
  pillText: "#5c544a",
  badge: "#ece5d6",
  border: "#ded7c9",
  track: "#e9e2d4",
  cover: "#e4ddd0",
  star: "#b9892f",
  starOff: "#ded7c9",
  error: "#a3342b",
} as const;
