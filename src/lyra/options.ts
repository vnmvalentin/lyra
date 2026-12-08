/*
 * The choices of the Lyra look. Shared by the main process (menu, storage)
 * and the page, so nothing in here may touch the DOM or Electron.
 */
export const accents = [
  'teal',
  'amber',
  'coral',
  'sky',
  'lime',
  'rose',
  'mono',
] as const;
export type LyraAccent = (typeof accents)[number];

export type LookOptions = {
  /** Accent colour of buttons, the progress line and active entries. */
  accent: LyraAccent;
  /** Opened pages as tabs next to the search. */
  tabs: boolean;
};

export const isAccent = (value: unknown): value is LyraAccent =>
  accents.includes(value as LyraAccent);

export const cleanLook = (accent: unknown, tabs: unknown): LookOptions => ({
  accent: isAccent(accent) ? accent : 'teal',
  tabs: tabs === true,
});

/** Main process -> page: the look was changed in the menu. */
export const LOOK_CHANGED = 'lyra:look-changed';
