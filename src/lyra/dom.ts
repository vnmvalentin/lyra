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

type MenuItemElement = HTMLElement & {
  data?: {
    icon?: { iconType?: string };
    defaultIcon?: { iconType?: string };
  };
};

let entryTimer: ReturnType<typeof setInterval> | undefined;

/** Ends a pending runMenuEntry; the menu then shows if it is open. */
export const stopMenuEntry = () => {
  clearInterval(entryTimer);
  entryTimer = undefined;
  document.documentElement.removeAttribute('data-lyra-menu-auto');
};

/**
 * Runs one entry of a three-dots menu (a song row, the player bar) as if it
 * was picked there: the menu opens unseen and the entry with this icon is
 * clicked. Without such an entry the menu shows, so one sees what there is.
 */
export const runMenuEntry = (menu: Element, iconType: string) => {
  // The three dots, not the first button: in the rows of a playlist the
  // like and dislike buttons come first in the menu element (hidden, but
  // still there), and clicking those rated the song.
  const opener = [...menu.querySelectorAll<HTMLElement>('button')].find(
    (candidate) => !candidate.closest('#top-level-buttons'),
  );
  if (!opener) return;
  stopMenuEntry();
  document.documentElement.setAttribute('data-lyra-menu-auto', '');
  opener.click();
  // The popup is shared and still holds the entries of the menu opened
  // before: wait until it is open for this menu, then take the entry.
  let tries = 0;
  entryTimer = setInterval(() => {
    tries += 1;
    const dropdown = document.querySelector<HTMLElement>(
      'ytmusic-popup-container tp-yt-iron-dropdown:has(ytmusic-menu-popup-renderer)',
    );
    const open =
      dropdown &&
      dropdown.style.display !== 'none' &&
      dropdown.getAttribute('aria-hidden') !== 'true';
    if (open && tries > 2) {
      for (const item of dropdown.querySelectorAll<MenuItemElement>(
        'ytmusic-menu-popup-renderer #items > *',
      )) {
        if (
          (item.data?.icon?.iconType ?? item.data?.defaultIcon?.iconType) ===
          iconType
        ) {
          stopMenuEntry();
          item.click();
          return;
        }
      }
    }
    // no such entry (or the menu never came): show what is there
    if (tries > 40) stopMenuEntry();
  }, 50);
};

export type MenuEntry = { label: string; run: () => void };

let closeOpenMenu: (() => void) | null = null;
export const closeMenu = () => closeOpenMenu?.();

/** A small menu of Lyra's own at this place; one at a time. */
export const showMenu = (x: number, y: number, entries: MenuEntry[]) => {
  closeMenu();
  const menu = document.createElement('div');
  menu.id = 'lyra-pl-menu';
  menu.setAttribute('role', 'menu');
  for (const { label, run } of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', () => {
      closeMenu();
      run();
    });
    menu.append(button);
  }
  document.body.append(menu);
  // kept inside the window
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - rect.height - 8))}px`;

  const onPointerDown = (event: MouseEvent) => {
    if (!menu.contains(event.target as Node)) closeMenu();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeMenu();
  };
  document.addEventListener('mousedown', onPointerDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeMenu);
  closeOpenMenu = () => {
    closeOpenMenu = null;
    document.removeEventListener('mousedown', onPointerDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', closeMenu);
    menu.remove();
  };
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

/** A short note at the bottom left, in the page's own toast. */
export const showToast = (text: string) => {
  const host = app();
  host?.dispatchEvent(
    new CustomEvent('yt-action', {
      bubbles: true,
      composed: true,
      detail: {
        actionName: 'yt-open-popup-action',
        args: [
          {
            openPopupAction: {
              popup: {
                notificationActionRenderer: {
                  responseText: { runs: [{ text }] },
                },
              },
              popupType: 'TOAST',
            },
          },
          host,
        ],
        optionalAction: false,
        returnValue: [],
      },
    }),
  );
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
