/*
 * Small helpers shared by the parts of the Lyra shell.
 */
export type AppElement = HTMLElement & {
  navigate?: (browseId: string) => void;
  networkManager?: { fetch: (path: string, body: unknown) => Promise<unknown> };
};

export const app = () => document.querySelector<AppElement>('ytmusic-app');

/** A line icon (or a filled one) on a 24 px grid. */
export const icon = (path: string, filled = false) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', path);
  if (filled) {
    p.setAttribute('fill', 'currentColor');
  } else {
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.8');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
  }
  svg.append(p);
  return svg;
};

/** A button that shows only an icon; the label is its name and tooltip. */
export const iconButton = (
  path: string,
  label: string,
  onClick: (event: MouseEvent) => void,
) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(icon(path));
  button.addEventListener('click', onClick);
  return button;
};

/** A list of texts kept in the storage of the page. */
export const readList = (key: string): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(stored)) {
      return stored.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    // unreadable: starts empty
  }
  return [];
};

export const writeList = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // storage full or blocked: the choice simply does not survive a restart
  }
};

/** Opens a song by its id, the way a click on it in the page would. */
export const playSong = (videoId: string) => {
  app()?.dispatchEvent(
    new CustomEvent('yt-navigate', {
      bubbles: true,
      composed: true,
      detail: { endpoint: { watchEndpoint: { videoId } } },
    }),
  );
};

type SearchBox = HTMLElement & {
  setQuery?: (query: string) => void;
  navigateToQueryResults?: () => void;
};

/** Opens the search results for a text. */
export const searchFor = (query: string) => {
  const box = document.querySelector<SearchBox>('ytmusic-search-box');
  if (!box?.setQuery || !box.navigateToQueryResults) return;
  box.setQuery(query);
  box.navigateToQueryResults();
};
