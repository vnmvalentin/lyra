/** Where the button may go: in front of the first of these that is there. */
const NEIGHBOURS = [
  '#lyra-stats-button',
  '#lyra-app-menu',
  'ytmusic-settings-button',
  '.sign-in-link',
];
const TRY_EVERY_MS = 250;

/**
 * Puts the button into the top bar of the page, as soon as that is there.
 * Returns the timer that waits for it; clear it to give up.
 */
export const placeButton = (button: HTMLElement) => {
  const place = () => {
    const right = document.querySelector('ytmusic-nav-bar > .right-content');
    if (!right) return false;
    const before = NEIGHBOURS.map((selector) =>
      right.querySelector(`:scope > ${selector}`),
    ).find((element) => !!element);
    right.insertBefore(button, before ?? null);
    return true;
  };
  if (place()) return undefined;
  const timer = setInterval(() => {
    if (place()) clearInterval(timer);
  }, TRY_EVERY_MS);
  return timer;
};
