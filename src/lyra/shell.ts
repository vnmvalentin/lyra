/*
 * The Lyra shell: the parts of the interface that do not exist in the page.
 *  - tab strip in the top bar (fixed tabs, opened pages as closable tabs)
 *  - "library" header above the sidebar
 *  - colour of the current cover for the player bar
 *  - a shorter song menu in the player bar, volume that follows the drag
 *  - title and artist below the cover on the player page
 * Everything created here is removed again by `unmountShell()`.
 */
import { FastAverageColor } from 'fast-average-color';

import { t } from '@/i18n';

type AppElement = HTMLElement & {
  navigate?: (browseId: string) => void;
  networkManager?: { fetch: (path: string, body: unknown) => Promise<unknown> };
};

type Tab = {
  /** browse id the page is opened with, also the identity of the tab */
  id: string;
  title: string;
};

type Page =
  | { kind: 'fixed'; id: string }
  | { kind: 'page'; id: string }
  | { kind: 'search' }
  | { kind: 'other' };

const STORAGE_KEY = 'lyra-tabs';
const MAX_TABS = 12;

const FIXED_TABS = [
  { id: 'FEmusic_home', label: () => t('lyra.shell.home') },
];

/**
 * Entries left out of the song menu of the player bar, by their icon:
 * show album, show artist, credits, report, pin to speed dial, close the
 * queue, stats for nerds. Album and artist are one click away in the bar.
 */
const HIDDEN_SONG_MENU_ICONS = new Set([
  'ALBUM',
  'ARTIST',
  'PEOPLE_GROUP',
  'FLAG',
  'KEEP',
  'DISMISS_QUEUE',
  'INSERT_CHART_OUTLINED',
]);
const LIBRARY_ID = 'FEmusic_library_landing';

const ICONS = {
  library: 'M5 4v16M9.5 4v16M14 5.5l4.5 14',
  close: 'M6 6l12 12M18 6L6 18',
  addToPlaylist: 'M4 7h11M4 12h11M4 17h7M18 13v8M14 17h8',
  share: 'M13 5l7 6.5-7 6.5v-4c-5 0-7.5 1.5-9 4.5.5-6 3.5-9.5 9-10z',
  remove: 'M4 7h11M4 12h11M4 17h7M15 17h7',
  back: 'M14.5 6l-6 6 6 6',
  forward: 'M9.5 6l6 6-6 6',
};

let tabs: Tab[] = [];
/** The opened tab the page is shown in, null on a fixed tab or the search. */
let activeId: string | null = null;
/** The page shown before the current one. */
let lastPageId: string | null = null;
/** Title the document had when the address changed; it belongs to the old page. */
let staleTitle: string | null = null;
let mounted = false;
/** Opened pages as tabs in the top bar; off by default. */
let tabsEnabled = false;
let cleanup: (() => void)[] = [];
let fixedStrip: HTMLElement | null = null;
/** back and forward, right of "Start" where a browser has them */
let historyNav: HTMLElement | null = null;
let openStrip: HTMLElement | null = null;
/** One above the playlists, one in the top bar for small windows. */
let libraryButtons: HTMLElement[] = [];
/** Set by watchPlaylistArt: loads the pictures again when they are old. */
let refreshPlaylistArt: (() => void) | null = null;

const app = () => document.querySelector<AppElement>('ytmusic-app');

const icon = (path: string, filled = false) => {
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

type HistoryState = {
  command?: {
    browseEndpoint?: { browseId?: string };
    searchEndpoint?: unknown;
    watchEndpoint?: unknown;
  };
} | null;

const pageOfId = (id: string): Page => {
  if (FIXED_TABS.some((tab) => tab.id === id)) return { kind: 'fixed', id };
  // every part of the library belongs to the library button
  if (id.startsWith('FEmusic_library') || id === 'FEmusic_liked_playlists') {
    return { kind: 'page', id: LIBRARY_ID };
  }
  return { kind: 'page', id };
};

/** The mark of the app (assets/icon.svg without its tile), for the home tab. */
const logoIcon = () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '212 177 670 670');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('lyra-logo');
  for (const [d, width] of [
    ['M318 262V668L486 544', '80'],
    ['M452 262L776 512L452 762V690', '80'],
  ]) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', width);
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
  }
  return svg;
};

/** Which page is currently shown. */
const currentPage = (): Page => {
  // The page keeps the command that led to it in the history entry. That is
  // the only place with the real id when the address is a name like /@artist.
  const command = (history.state as HistoryState)?.command;
  const browseId = command?.browseEndpoint?.browseId;
  if (browseId) return pageOfId(browseId);
  if (command?.searchEndpoint) return { kind: 'search' };
  if (command?.watchEndpoint) return { kind: 'other' };

  // No command, as on the page the app started with: read the address.
  const { pathname, searchParams } = new URL(location.href);
  if (pathname === '/' || pathname === '') {
    return { kind: 'fixed', id: 'FEmusic_home' };
  }
  if (pathname === '/explore') return { kind: 'page', id: 'FEmusic_explore' };
  if (pathname.startsWith('/search')) return { kind: 'search' };
  if (pathname.startsWith('/library')) return { kind: 'page', id: LIBRARY_ID };
  if (pathname === '/playlist') {
    const list = searchParams.get('list');
    return list ? pageOfId(`VL${list}`) : { kind: 'other' };
  }
  const match = /^\/(?:browse|channel)\/([^/?#]+)/.exec(pathname);
  if (match) return pageOfId(decodeURIComponent(match[1]));
  // /watch is the player page laid over the current page
  return { kind: 'other' };
};

/** Browse id of a link inside the page, for opening it in a new tab. */
const pageOfLink = (href: string): string | null => {
  try {
    const { pathname, searchParams } = new URL(href, location.origin);
    if (pathname === '/playlist') {
      const list = searchParams.get('list');
      return list ? `VL${list}` : null;
    }
    const match = /^\/(?:browse|channel)\/([^/?#]+)/.exec(pathname);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
};

const pageTitle = () =>
  document.title
    .replace(/\s*[-–|]\s*YouTube Music\s*$/i, '')
    .replace(/^YouTube Music$/i, '')
    .trim();

const loadTabs = (): Tab[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (tab): tab is Tab =>
          typeof tab === 'object' &&
          tab !== null &&
          typeof (tab as Tab).id === 'string' &&
          typeof (tab as Tab).title === 'string',
      )
      .slice(0, MAX_TABS);
  } catch {
    return [];
  }
};

const saveTabs = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    // storage full or blocked: the tabs simply do not survive a restart
  }
};

const navigate = (id: string) => app()?.navigate?.(id);

const addTab = (id: string, title: string) => {
  const existing = tabs.find((tab) => tab.id === id);
  if (existing) {
    if (title) existing.title = title;
    return;
  }
  tabs.push({ id, title });
  if (tabs.length > MAX_TABS) {
    // drop the oldest one that is not on screen
    const drop = tabs.findIndex((tab) => tab.id !== activeId && tab.id !== id);
    tabs.splice(drop === -1 ? 0 : drop, 1);
  }
};

const closeTab = (id: string) => {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return;

  const wasActive = activeId === id;
  tabs.splice(index, 1);
  saveTabs();

  if (wasActive) {
    const next = tabs[index] ?? tabs[index - 1];
    navigate(next ? next.id : 'FEmusic_home');
  }
  render();
};

const tabButton = (
  label: string,
  active: boolean,
  onClick: () => void,
  options: { iconNode?: SVGElement; onClose?: () => void } = {},
) => {
  const button = document.createElement('div');
  button.className = 'lyra-tab';
  button.setAttribute('role', 'tab');
  button.tabIndex = 0;
  button.setAttribute('aria-selected', String(active));
  button.title = label;
  if (options.iconNode) button.append(options.iconNode);

  const text = document.createElement('span');
  text.className = 'lyra-tab-label';
  text.textContent = label;
  button.append(text);

  button.addEventListener('click', onClick);
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onClick();
    }
  });

  const { onClose } = options;
  if (onClose) {
    const close = document.createElement('button');
    close.className = 'lyra-tab-close';
    close.type = 'button';
    close.setAttribute('aria-label', t('lyra.shell.close-tab'));
    close.append(icon(ICONS.close));
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      onClose();
    });
    button.append(close);
    // middle click closes, like in a browser
    button.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        onClose();
      }
    });
  }

  return button;
};

/** What the browser knows about the pages before and after this one. */
type HistoryReach = { canGoBack?: boolean; canGoForward?: boolean };
const updateHistoryNav = () => {
  if (!historyNav) return;
  const state = (window as { navigation?: HistoryReach }).navigation;
  const [back, forward] = historyNav.querySelectorAll('button');
  if (back) back.disabled = state?.canGoBack === false;
  if (forward) forward.disabled = state?.canGoForward === false;
};

const render = () => {
  if (!fixedStrip || !openStrip) return;
  const page = currentPage();

  fixedStrip.replaceChildren(
    ...FIXED_TABS.map((tab) =>
      tabButton(
        tab.label(),
        page.kind === 'fixed' && page.id === tab.id,
        () => navigate(tab.id),
        { iconNode: logoIcon() },
      ),
    ),
    ...(historyNav ? [historyNav] : []),
  );
  updateHistoryNav();

  openStrip.replaceChildren(
    ...(tabsEnabled ? tabs : []).map((tab) =>
      tabButton(
        tab.title || t('lyra.shell.loading'),
        activeId === tab.id,
        () => navigate(tab.id),
        { onClose: () => closeTab(tab.id) },
      ),
    ),
  );
  openStrip.querySelector('[aria-selected="true"]')?.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
  });

  for (const button of libraryButtons) {
    button.setAttribute(
      'aria-current',
      String(page.kind === 'page' && page.id === LIBRARY_ID),
    );
  }
  document.documentElement.toggleAttribute(
    'data-lyra-search',
    page.kind === 'search',
  );
  // the start page hides its row of mood chips
  document.documentElement.toggleAttribute(
    'data-lyra-home',
    page.kind === 'fixed' && page.id === 'FEmusic_home',
  );
};

/**
 * Called whenever the address or the title of the page changed.
 * Works like a browser: a page opened from a fixed tab gets a tab of its
 * own, a page opened from inside an opened tab takes that tab over.
 */
const sync = () => {
  const page = currentPage();
  // The player page lies over the current page, nothing changes below it.
  if (page.kind === 'other') {
    render();
    return;
  }

  const id = page.kind === 'page' ? page.id : null;
  const moved = id !== lastPageId;
  if (moved) staleTitle = document.title;
  const title =
    staleTitle !== null && document.title === staleTitle ? '' : pageTitle();
  if (title) staleTitle = null;

  // The library has its own button above the sidebar and needs no tab.
  if (!tabsEnabled || id === null || id === LIBRARY_ID) {
    activeId = null;
  } else {
    const current = tabs.find((tab) => tab.id === activeId);
    if (tabs.some((tab) => tab.id === id)) {
      addTab(id, title);
    } else if (current && moved && lastPageId === activeId) {
      current.id = id;
      current.title = title;
    } else {
      addTab(id, title);
    }
    activeId = id;
    saveTabs();
  }
  lastPageId = id;
  if (moved) refreshPlaylistArt?.();
  render();
};

const watchNavigation = () => {
  // The page navigates with the history API and announces nothing else.
  /* oxlint-disable typescript/unbound-method */
  const originalPush = history.pushState;
  const originalReplace = history.replaceState;
  /* oxlint-enable typescript/unbound-method */
  const later = () => setTimeout(sync, 0);
  // Two pages can share a title; then the title never changes and is taken
  // as it is after a moment.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const moved = () => {
    later();
    clearTimeout(settle);
    settle = setTimeout(() => {
      staleTitle = null;
      sync();
    }, 2500);
  };

  history.pushState = function (...args) {
    originalPush.apply(this, args);
    moved();
  };
  history.replaceState = function (...args) {
    originalReplace.apply(this, args);
    moved();
  };
  window.addEventListener('popstate', moved);

  // The title arrives after the navigation, it names the tab.
  const titleElement = document.querySelector('title');
  const titleObserver = new MutationObserver(later);
  if (titleElement) {
    titleObserver.observe(titleElement, { childList: true, characterData: true, subtree: true });
  }

  cleanup.push(() => {
    history.pushState = originalPush;
    history.replaceState = originalReplace;
    window.removeEventListener('popstate', moved);
    clearTimeout(settle);
    titleObserver.disconnect();
  });
};

const watchLinks = () => {
  // Middle click or Ctrl+click on a playlist, album or artist opens it as a
  // tab in the background instead of leaving the current page.
  const onAuxOrCtrl = (event: MouseEvent) => {
    const isMiddle = event.type === 'auxclick' && event.button === 1;
    const isCtrl = event.type === 'click' && (event.ctrlKey || event.metaKey);
    if (!tabsEnabled || (!isMiddle && !isCtrl)) return;

    const target = event.target as Element | null;
    if (target?.closest('#lyra-tabs-open, #lyra-tabs-fixed')) return;

    const link = target?.closest<HTMLAnchorElement>('a[href]');
    let id = link ? pageOfLink(link.href) : null;
    let title =
      link?.getAttribute('title') ||
      link?.textContent?.trim() ||
      // a cover is a link without text, the name stands next to it
      target
        ?.closest('ytmusic-two-row-item-renderer')
        ?.querySelector('.title')
        ?.textContent?.trim() ||
      '';

    // Sidebar entries are not links, they carry their target as data.
    if (!id) {
      const entry = target?.closest<
        HTMLElement & {
          data?: {
            navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
            formattedTitle?: { runs?: { text?: string }[] };
          };
        }
      >('ytmusic-guide-entry-renderer');
      id = entry?.data?.navigationEndpoint?.browseEndpoint?.browseId ?? null;
      title = entry?.data?.formattedTitle?.runs?.[0]?.text || title;
    }
    if (!id || FIXED_TABS.some((tab) => tab.id === id) || id === LIBRARY_ID) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    addTab(id, title.slice(0, 80));
    saveTabs();
    render();
  };

  document.addEventListener('auxclick', onAuxOrCtrl, true);
  document.addEventListener('click', onAuxOrCtrl, true);
  cleanup.push(() => {
    document.removeEventListener('auxclick', onAuxOrCtrl, true);
    document.removeEventListener('click', onAuxOrCtrl, true);
  });
};

/** The head card of a playlist or album takes a tint of its cover. */
const watchHeadTint = () => {
  const fac = new FastAverageColor();
  const HEAD = 'ytmusic-responsive-header-renderer';

  const onLoad = (event: Event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.src) return;
    const head = image.closest<HTMLElement>(HEAD);
    if (!head || !image.closest(`${HEAD} > .thumbnail`)) return;
    const src = image.src;
    fac
      .getColorAsync(src, { algorithm: 'dominant' })
      .then((color) => {
        if (image.src !== src) return; // another page came in meanwhile
        const [r, g, b] = color.value;
        head.style.setProperty('--ly-head', `${r}, ${g}, ${b}`);
      })
      .catch(() => head.style.removeProperty('--ly-head'));
  };
  // "load" does not bubble; caught on the way down
  document.addEventListener('load', onLoad, true);
  // the page that is open already
  document
    .querySelectorAll<HTMLImageElement>(`${HEAD} > .thumbnail img`)
    .forEach((image) => {
      if (image.complete) onLoad({ target: image } as unknown as Event);
    });

  cleanup.push(() => {
    document.removeEventListener('load', onLoad, true);
    fac.destroy();
    document
      .querySelectorAll<HTMLElement>(HEAD)
      .forEach((head) => head.style.removeProperty('--ly-head'));
  });
};

const watchCover = () => {
  // The player bar takes a tint of the current cover.
  const fac = new FastAverageColor();
  let lastSrc = '';

  const update = async () => {
    const image = document.querySelector<HTMLImageElement>(
      'ytmusic-player-bar img.image',
    );
    const src = image?.src ?? '';
    if (!src || src === lastSrc) return;
    lastSrc = src;

    try {
      const color = await fac.getColorAsync(src, { algorithm: 'dominant' });
      if (src !== lastSrc) return; // a newer cover came in meanwhile
      const [r, g, b] = color.value;
      document.documentElement.style.setProperty(
        '--ly-cover',
        `${r}, ${g}, ${b}`,
      );
    } catch {
      document.documentElement.style.removeProperty('--ly-cover');
    }
  };

  const bar = document.querySelector('ytmusic-player-bar');
  const observer = new MutationObserver(() => {
    update().catch(() => undefined);
  });
  if (bar) {
    observer.observe(bar, {
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
  }
  update().catch(() => undefined);

  cleanup.push(() => {
    observer.disconnect();
    fac.destroy();
    document.documentElement.style.removeProperty('--ly-cover');
  });
};

type MenuEntryData = {
  icon?: { iconType?: string };
  defaultIcon?: { iconType?: string };
};
type RowMenuElement = HTMLElement & {
  data?: { items?: Record<string, MenuEntryData | undefined>[] };
};
type MenuItemElement = HTMLElement & {
  data?: {
    icon?: { iconType?: string };
    defaultIcon?: { iconType?: string };
  };
};

const watchSongMenu = () => {
  // All menus of the page share one popup, so remember who opened it:
  // shortened for the song that plays (bar) and the rows of the queue.
  let fromPlayerBar = false;
  // set while the "add to playlist" button of a queue row waits for the
  // menu to pick that entry from
  let autoTimer: ReturnType<typeof setInterval> | undefined;
  const endAuto = () => {
    clearInterval(autoTimer);
    autoTimer = undefined;
    document.documentElement.removeAttribute('data-lyra-menu-auto');
  };

  const trim = () => {
    const items = document.querySelectorAll<MenuItemElement>(
      'ytmusic-menu-popup-renderer #items > *',
    );
    for (const item of items) {
      const type =
        item.data?.icon?.iconType ?? item.data?.defaultIcon?.iconType ?? '';
      item.toggleAttribute(
        'data-lyra-hidden',
        fromPlayerBar && HIDDEN_SONG_MENU_ICONS.has(type),
      );
    }
  };

  /** A button in a row that runs one entry of the row's three-dots menu. */
  const addButton = (
    row: Element,
    kind: 'add' | 'share' | 'remove',
    iconType: string,
    iconPath: string,
    title: string,
  ) => {
    const menu = row.querySelector<RowMenuElement>(
      ':scope > ytmusic-menu-renderer',
    );
    if (!menu) return;
    const existing = row.querySelector(`:scope > .lyra-row-${kind}`);
    // only where the menu of this row has the entry (removing: own playlists);
    // the page reuses rows, so a button from the playlist before may be left
    const items = menu.data?.items;
    if (
      items &&
      !items.some((item) =>
        Object.values(item).some(
          (entry) =>
            (entry?.icon?.iconType ?? entry?.defaultIcon?.iconType) ===
            iconType,
        ),
      )
    ) {
      existing?.remove();
      return;
    }
    if (existing) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `lyra-add-pl lyra-row-${kind}`;
    button.title = title;
    button.setAttribute('aria-label', title);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', iconPath);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    button.append(svg);
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      // The three dots, not the first button: in the rows of a playlist the
      // like and dislike buttons come first in the menu element (hidden, but
      // still there), and clicking those rated the song.
      const opener = [...menu.querySelectorAll<HTMLElement>('button')].find(
        (candidate) => !candidate.closest('#top-level-buttons'),
      );
      if (!opener) return;
      // the entry lives in the menu of the row: open it unseen, take it
      endAuto();
      fromPlayerBar = false;
      document.documentElement.setAttribute('data-lyra-menu-auto', '');
      opener.click();
      // The popup is shared and still holds the entries of the menu opened
      // before: wait until it is open for this row, then take the entry.
      let tries = 0;
      autoTimer = setInterval(() => {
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
              (item.data?.icon?.iconType ??
                item.data?.defaultIcon?.iconType) === iconType
            ) {
              endAuto();
              item.click();
              return;
            }
          }
        }
        if (tries > 40) {
          // no such entry (or the menu never came): show what is there
          endAuto();
        }
      }, 50);
    });
    button.addEventListener('dblclick', (event) => event.stopPropagation());
    row.insertBefore(button, menu);
  };
  let lastRow: Element | null = null;
  const onOver = (event: MouseEvent) => {
    const row = (event.target as Element | null)?.closest?.(
      'ytmusic-player-queue-item, ytmusic-playlist-shelf-renderer ytmusic-responsive-list-item-renderer',
    );
    // mouseover fires for every element inside the row; once per row is enough
    if (!row || row === lastRow) return;
    lastRow = row;
    if (row.localName === 'ytmusic-player-queue-item') {
      addButton(
        row,
        'add',
        'ADD_TO_PLAYLIST',
        ICONS.addToPlaylist,
        t('lyra.shell.add-to-playlist'),
      );
    } else {
      // rows of a playlist: share and remove instead of like and dislike
      addButton(
        row,
        'share',
        'SHARE',
        ICONS.share,
        t('lyra.shell.share'),
      );
      addButton(
        row,
        'remove',
        'REMOVE_FROM_PLAYLIST',
        ICONS.remove,
        t('lyra.shell.remove-from-playlist'),
      );
    }
  };
  document.addEventListener('mouseover', onOver, true);

  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    if (!target?.closest('ytmusic-menu-renderer, ytmusic-player-queue-item')) {
      return;
    }
    if (target.closest('.lyra-add-pl')) return;
    fromPlayerBar = !!target.closest('ytmusic-player-bar, ytmusic-player-page');
    trim();
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('contextmenu', onClick, true);

  // The entries are filled in after the click.
  const popups = document.querySelector('ytmusic-popup-container');
  const observer = new MutationObserver(trim);
  if (popups) observer.observe(popups, { childList: true, subtree: true });

  cleanup.push(() => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('contextmenu', onClick, true);
    document.removeEventListener('mouseover', onOver, true);
    endAuto();
    document
      .querySelectorAll('.lyra-add-pl')
      .forEach((button) => button.remove());
    observer.disconnect();
    document
      .querySelectorAll('[data-lyra-hidden]')
      .forEach((item) => item.removeAttribute('data-lyra-hidden'));
  });
};

const watchVolume = () => {
  // The page takes the new volume when the knob is let go. Here it follows
  // the knob while it is dragged.
  type Slider = HTMLElement & { immediateValue?: number; dragging?: boolean };
  type Bar = HTMLElement & { updateVolume?: (value: number) => void };

  const slider = document.querySelector<Slider>(
    'ytmusic-player-bar #volume-slider',
  );
  const bar = document.querySelector<Bar>('ytmusic-player-bar');
  if (!slider || !bar) return;

  // The mouse reports far more positions than there are frames. Only the
  // newest one of a frame is passed on, so the knob never waits for the
  // volume to be set.
  let frame = 0;
  const apply = () => {
    frame = 0;
    const value = slider.immediateValue;
    if (!slider.dragging || typeof value !== 'number') return;
    try {
      bar.updateVolume?.(value);
    } catch {
      // the page changed its inner workings: the volume then follows on release
    }
  };
  const onImmediate = () => {
    if (!slider.dragging || frame) return;
    frame = requestAnimationFrame(apply);
  };
  slider.addEventListener('immediate-value-changed', onImmediate);
  cleanup.push(() => {
    cancelAnimationFrame(frame);
    slider.removeEventListener('immediate-value-changed', onImmediate);
  });
};

const ART_STORAGE_KEY = 'lyra-playlist-art';
const ART_MAX_AGE_MS = 5 * 60_000;
/** Pictures chosen in Lyra itself: browse id -> data URL. They never leave
    the computer and win over the picture the playlist has on YouTube. */
const OWN_ART_STORAGE_KEY = 'lyra-playlist-own-art';
const OWN_ART_SIZES = [320, 160];

const readArt = (key: string): Record<string, string> => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (stored && typeof stored === 'object') {
      return stored as Record<string, string>;
    }
  } catch {
    // unreadable: starts empty
  }
  return {};
};

/** The middle square of a picture file, scaled down, as a data URL. */
const squareDataUrl = async (file: File, size: number) => {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
    return canvas.toDataURL('image/webp', 0.86);
  } finally {
    bitmap.close();
  }
};

type GuideEntryElement = HTMLElement & {
  data?: { navigationEndpoint?: { browseEndpoint?: { browseId?: string } } };
};

/** Collects browse id -> picture from the answer that lists the playlists. */
const collectPlaylistArt = (node: unknown, into: Record<string, string>) => {
  if (!node || typeof node !== 'object') return;
  const item = (
    node as {
      musicTwoRowItemRenderer?: {
        navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
        thumbnailRenderer?: {
          musicThumbnailRenderer?: {
            thumbnail?: { thumbnails?: { url?: string }[] };
          };
        };
      };
    }
  ).musicTwoRowItemRenderer;
  if (item) {
    const id = item.navigationEndpoint?.browseEndpoint?.browseId;
    // the first one is the smallest, enough for a 40 px square
    const url =
      item.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.[0]
        ?.url;
    if (id && url) into[id] = url;
    return;
  }
  for (const value of Object.values(node)) collectPlaylistArt(value, into);
};

type HeadElement = HTMLElement & {
  data?: { secondSubtitle?: { runs?: { text?: string }[] } };
};
type SongRowElement = HTMLElement & {
  data?: {
    fixedColumns?: {
      musicResponsiveListItemFixedColumnRenderer?: {
        text?: { runs?: { text?: string }[] };
      };
    }[];
  };
};

/**
 * The playing time YouTube writes into the head of a playlist is sometimes
 * far off (56 minutes for 60 songs). Where every song of the playlist is on
 * the page, the time is added up from the rows instead.
 */
const correctHeadDuration = () => {
  const head = document.querySelector<HeadElement>(
    'ytmusic-browse-response ytmusic-responsive-header-renderer',
  );
  const runs = head?.data?.secondSubtitle?.runs;
  const spans = head?.querySelectorAll<HTMLElement>('.second-subtitle > span');
  if (!runs || !spans || runs.length < 3 || spans.length !== runs.length) {
    return;
  }
  const last = spans[spans.length - 1];
  const original = runs[runs.length - 1].text ?? '';

  const rows = [
    ...document.querySelectorAll<SongRowElement>(
      'ytmusic-browse-response ytmusic-playlist-shelf-renderer ytmusic-responsive-list-item-renderer',
    ),
  ];
  // "60 Titel": only when the page holds all of them (long playlists load
  // their rows bit by bit)
  const complete =
    rows.length > 0 &&
    runs
      .slice(0, -1)
      .some(
        (run) =>
          Number.parseInt((run.text ?? '').replace(/[.,\s]/g, ''), 10) ===
          rows.length,
      );
  let seconds = 0;
  let known = complete;
  if (complete) {
    for (const row of rows) {
      const text =
        row.data?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer
          ?.text?.runs?.[0]?.text ?? '';
      if (!/^\d+(:\d{2}){1,2}$/.test(text)) {
        known = false;
        break;
      }
      seconds += text
        .split(':')
        .reduce((sum, part) => (sum * 60) + Number(part), 0);
    }
  }

  let wanted = original;
  if (known) {
    const minutes = Math.round(seconds / 60);
    wanted =
      minutes >= 60
        ? t('lyra.shell.duration-hours', {
            hours: Math.floor(minutes / 60),
            minutes: minutes % 60,
          })
        : t('lyra.shell.duration-minutes', { minutes });
  }
  if (last.textContent !== wanted) last.textContent = wanted;
};

const watchPlaylistArt = () => {
  // Every playlist in the sidebar gets its picture: the one set for it on
  // its page (pen on the cover), otherwise the collage of its first covers.
  // The sidebar of the page knows no pictures, they come from the library.
  let art = readArt(ART_STORAGE_KEY);
  const ownArt = readArt(OWN_ART_STORAGE_KEY);

  // the cover on the page of the playlist shows the own picture as well
  const paintHeader = () => {
    const cover = document.querySelector<HTMLElement>(
      'ytmusic-browse-response ytmusic-responsive-header-renderer > ytmusic-thumbnail-renderer',
    );
    if (!cover) return;
    const id = (history.state as HistoryState)?.command?.browseEndpoint
      ?.browseId;
    const url = id ? ownArt[id] : undefined;
    let box = cover.querySelector<HTMLElement>(':scope > .lyra-own-cover');
    if (!url) {
      box?.remove();
      return;
    }
    if (!box) {
      box = document.createElement('div');
      box.className = 'lyra-own-cover';
      cover.append(box);
    }
    const image = `url("${url}")`;
    if (box.dataset.art !== image) {
      box.dataset.art = image;
      box.style.backgroundImage = image;
    }
  };

  const paint = () => {
    const entries = document.querySelectorAll<GuideEntryElement>(
      'ytmusic-guide-renderer ytmusic-guide-entry-renderer',
    );
    for (const entry of entries) {
      const item = entry.querySelector('tp-yt-paper-item');
      if (!item) continue;
      const id = entry.data?.navigationEndpoint?.browseEndpoint?.browseId;
      const url = id ? (ownArt[id] ?? art[id]) : undefined;

      let box = item.querySelector<HTMLElement>(':scope > .lyra-pl-art');
      if (!box) {
        box = document.createElement('div');
        box.className = 'lyra-pl-art';
        item.prepend(box);
      }
      const image = typeof url === 'string' ? `url("${url}")` : '';
      // only write on a change: writing would call this observer again
      if (box.dataset.art !== image) {
        box.dataset.art = image;
        box.style.backgroundImage = image;
      }
    }
    paintHeader();
  };

  const saveOwn = () => {
    localStorage.setItem(OWN_ART_STORAGE_KEY, JSON.stringify(ownArt));
  };
  const chooseOwn = (id: string) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      (async () => {
        const before = ownArt[id];
        // the storage of the page is small: when the sharp version does
        // not fit any more, the small one usually still does
        for (const size of OWN_ART_SIZES) {
          try {
            ownArt[id] = await squareDataUrl(file, size);
            saveOwn();
            paint();
            return;
          } catch (error) {
            console.warn('[lyra-look] playlist picture', size, error);
          }
        }
        if (before) ownArt[id] = before;
        else delete ownArt[id];
        paint();
      })().catch(() => undefined);
    });
    input.click();
  };
  const removeOwn = (id: string) => {
    delete ownArt[id];
    try {
      saveOwn();
    } catch {
      // removing makes the stored text shorter, this cannot be full
    }
    paint();
  };

  // right click on a playlist (sidebar or the cover on its page)
  let menu: HTMLElement | null = null;
  const closeMenu = () => {
    menu?.remove();
    menu = null;
  };
  const onContextMenu = (event: MouseEvent) => {
    const target = event.target as Element | null;
    let id: string | undefined;
    const entry = target?.closest<GuideEntryElement>(
      'ytmusic-guide-renderer ytmusic-guide-entry-renderer',
    );
    if (entry) {
      id = entry.data?.navigationEndpoint?.browseEndpoint?.browseId;
    } else if (
      target?.closest(
        'ytmusic-browse-response ytmusic-responsive-header-renderer > ytmusic-thumbnail-renderer',
      )
    ) {
      id = (history.state as HistoryState)?.command?.browseEndpoint?.browseId;
    }
    closeMenu();
    if (!id?.startsWith('VL')) return;
    const playlistId = id;
    event.preventDefault();
    event.stopPropagation();

    const created = document.createElement('div');
    created.id = 'lyra-pl-menu';
    created.setAttribute('role', 'menu');
    const add = (label: string, run: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = label;
      button.addEventListener('click', () => {
        closeMenu();
        run();
      });
      created.append(button);
    };
    add(t('lyra.shell.art-choose'), () => chooseOwn(playlistId));
    if (ownArt[playlistId]) {
      add(t('lyra.shell.art-remove'), () =>
        removeOwn(playlistId),
      );
    }
    document.body.append(created);
    // kept inside the window
    const rect = created.getBoundingClientRect();
    created.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - rect.width - 8))}px`;
    created.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - rect.height - 8))}px`;
    menu = created;
  };
  const onPointerDown = (event: MouseEvent) => {
    if (menu && !menu.contains(event.target as Node)) closeMenu();
  };
  const onMenuKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeMenu();
  };
  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('mousedown', onPointerDown, true);
  document.addEventListener('keydown', onMenuKey, true);
  window.addEventListener('blur', closeMenu);

  let lastLoad = 0;
  let loading = false;
  const load = async (force = false) => {
    if (loading || (!force && Date.now() - lastLoad < ART_MAX_AGE_MS)) return;
    loading = true;
    try {
      const answer = await app()?.networkManager?.fetch('/browse', {
        browseId: 'FEmusic_liked_playlists',
      });
      const next: Record<string, string> = {};
      collectPlaylistArt(answer, next);
      if (Object.keys(next).length > 0) {
        art = next;
        lastLoad = Date.now();
        try {
          localStorage.setItem(ART_STORAGE_KEY, JSON.stringify(art));
        } catch {
          // storage full: the pictures are loaded again next time
        }
        paint();
      }
    } catch {
      // offline or the page changed its inner workings: the pictures from
      // last time stay
    } finally {
      loading = false;
    }
  };

  let scheduled = false;
  const guide = document.querySelector('ytmusic-guide-renderer');
  const observer = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      paint();
    });
  });
  if (guide) observer.observe(guide, { childList: true, subtree: true });

  paint();
  load(true).catch(() => undefined);
  let headerTimers: ReturnType<typeof setTimeout>[] = [];
  refreshPlaylistArt = () => {
    load().catch(() => undefined);
    // the page builds its header a moment after the address changed
    headerTimers.forEach(clearTimeout);
    headerTimers = [0, 400, 1200, 3000].map((ms) =>
      setTimeout(() => {
        paintHeader();
        correctHeadDuration();
      }, ms),
    );
  };
  refreshPlaylistArt();

  cleanup.push(() => {
    observer.disconnect();
    refreshPlaylistArt = null;
    headerTimers.forEach(clearTimeout);
    closeMenu();
    document.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('mousedown', onPointerDown, true);
    document.removeEventListener('keydown', onMenuKey, true);
    window.removeEventListener('blur', closeMenu);
    document
      .querySelectorAll('.lyra-pl-art, .lyra-own-cover')
      .forEach((element) => element.remove());
  });
};

const watchNowPlaying = () => {
  // The player page shows the cover only; title and artist go below it.
  const panel = document.querySelector('ytmusic-player-page #main-panel');
  const info = document.querySelector(
    'ytmusic-player-bar .content-info-wrapper',
  );
  if (!panel || !info) return;

  const block = document.createElement('div');
  block.id = 'lyra-now';
  const title = document.createElement('div');
  title.className = 'lyra-now-title';
  const artist = document.createElement('div');
  artist.className = 'lyra-now-artist';
  block.append(title, artist);
  panel.append(block);

  const update = () => {
    const nextTitle =
      info.querySelector('.title')?.textContent?.trim() ?? '';
    const nextArtist =
      info.querySelector('.byline')?.textContent?.trim() ?? '';
    // only write on a change: the observer below also sees other updates
    if (title.textContent !== nextTitle) title.textContent = nextTitle;
    if (artist.textContent !== nextArtist) artist.textContent = nextArtist;
    block.hidden = !nextTitle;
  };
  const observer = new MutationObserver(update);
  observer.observe(info, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  update();

  cleanup.push(() => {
    observer.disconnect();
    block.remove();
  });
};

export const mountShell = () => {
  if (mounted) return true;

  const navBar = document.querySelector('ytmusic-nav-bar');
  const center = navBar?.querySelector('.center-content');
  if (!navBar || !center) return false;

  tabs = loadTabs();

  const makeLibraryButton = (id: string) => {
    const button = document.createElement('div');
    button.id = id;
    button.className = 'lyra-library';
    button.setAttribute('role', 'button');
    button.tabIndex = 0;
    button.title = t('lyra.shell.library');
    button.append(icon(ICONS.library));
    const label = document.createElement('span');
    label.textContent = t('lyra.shell.library');
    button.append(label);
    const openLibrary = () => navigate(LIBRARY_ID);
    button.addEventListener('click', openLibrary);
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openLibrary();
      }
    });
    return button;
  };
  // heading of the sidebar, above the playlists
  const sideLibrary = makeLibraryButton('lyra-library');
  // for small windows, where the page folds the sidebar away
  const topLibrary = makeLibraryButton('lyra-library-top');
  libraryButtons = [sideLibrary, topLibrary];

  fixedStrip = document.createElement('div');
  fixedStrip.id = 'lyra-tabs-fixed';
  fixedStrip.setAttribute('role', 'tablist');

  openStrip = document.createElement('div');
  openStrip.id = 'lyra-tabs-open';
  openStrip.setAttribute('role', 'tablist');
  // vertical wheel scrolls the strip sideways
  openStrip.addEventListener(
    'wheel',
    (event) => {
      if (!openStrip || event.deltaY === 0) return;
      openStrip.scrollLeft += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );

  historyNav = document.createElement('div');
  historyNav.id = 'lyra-history';
  for (const [path, label, go] of [
    [ICONS.back, t('lyra.shell.back'), () => history.back()],
    [ICONS.forward, t('lyra.shell.forward'), () => history.forward()],
  ] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(icon(path));
    button.addEventListener('click', go);
    historyNav.append(button);
  }

  navBar.insertBefore(fixedStrip, navBar.firstChild);
  fixedStrip.after(topLibrary);
  center.after(openStrip);
  const guideRenderer = document.querySelector('#guide-content ytmusic-guide-renderer');
  guideRenderer?.parentElement?.insertBefore(sideLibrary, guideRenderer);

  const created = [sideLibrary, topLibrary, fixedStrip, openStrip];
  cleanup.push(() => created.forEach((element) => element.remove()));

  watchNavigation();
  watchLinks();
  watchCover();
  watchHeadTint();
  watchSongMenu();
  watchVolume();
  watchNowPlaying();
  watchPlaylistArt();

  mounted = true;
  activeId = null;
  lastPageId = null;
  sync();
  // the page loaded at start already carries its final title
  staleTitle = null;
  sync();
  return true;
};

/** Switches the tab strip on or off; the stored tabs are kept. */
export const setTabsEnabled = (on: boolean) => {
  tabsEnabled = on;
  document.documentElement.toggleAttribute('data-lyra-tabs', on);
  if (mounted) sync();
};

export const unmountShell = () => {
  cleanup.forEach((undo) => undo());
  cleanup = [];
  fixedStrip = null;
  historyNav = null;
  openStrip = null;
  libraryButtons = [];
  mounted = false;
  document.documentElement.removeAttribute('data-lyra-search');
  document.documentElement.removeAttribute('data-lyra-home');
  document.documentElement.removeAttribute('data-lyra-tabs');
};
