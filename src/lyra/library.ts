/*
 * The library on the left: its heading (fold to a strip of covers, open the
 * library, new playlist) and the order of the playlists. Playlists can be
 * dragged into another order and pinned to the top; both are kept on this
 * computer only. The entries are not moved in the page (the page rebuilds
 * its list whenever it likes), they get a place number the stylesheet
 * sorts by.
 */
import { t } from '@/i18n';

import { iconButton, readList, writeList } from './dom';

const ORDER_STORAGE_KEY = 'lyra-playlist-order';
const PINS_STORAGE_KEY = 'lyra-playlist-pins';
const STRIP_STORAGE_KEY = 'lyra-side-strip';
/** Home, Explore and Library are the first section and are not shown. */
const ENTRIES =
  'ytmusic-guide-renderer #sections > ytmusic-guide-section-renderer:not(:first-child) ytmusic-guide-entry-renderer';

const ICONS = {
  library: 'M5 4v16M9.5 4v16M14 5.5l4.5 14',
  plus: 'M12 5v14M5 12h14',
};

type Entry = HTMLElement & {
  data?: { navigationEndpoint?: { browseEndpoint?: { browseId?: string } } };
};

/** The playlists below the pinned ones, in the order they were dragged to. */
let order = readList(ORDER_STORAGE_KEY);
/** The pinned playlists, in their order. */
let pins = readList(PINS_STORAGE_KEY);

const idOf = (entry: Entry) =>
  entry.data?.navigationEndpoint?.browseEndpoint?.browseId ?? '';

const subtitleOf = (entry: Element) =>
  entry.querySelector('.subtitle')?.textContent?.trim() ?? '';

/** Pinned first, then playlists that are new, then the dragged order. */
const ranked = () =>
  [...document.querySelectorAll<Entry>(ENTRIES)]
    .map((entry, index) => {
      const id = idOf(entry);
      const pin = id ? pins.indexOf(id) : -1;
      const place = id ? order.indexOf(id) : -1;
      let rank = 50_000 + index;
      if (pin >= 0) rank = pin;
      else if (place >= 0) rank = 100_000 + place;
      return { entry, id, pinned: pin >= 0, rank };
    })
    .sort((a, b) => a.rank - b.rank);

const setFlag = (element: Element, name: string, on: boolean) => {
  // only write on a change, so observers of the list are not woken for nothing
  if (element.hasAttribute(name) !== on) element.toggleAttribute(name, on);
};

export const isPinned = (id: string) => pins.includes(id);

/** The playlists as they stand in the sidebar, for the start page. */
export const orderedPlaylists = () =>
  ranked()
    .filter((item) => item.id.startsWith('VL'))
    .map(({ entry, id }) => ({
      id,
      title: entry.querySelector('.title')?.textContent?.trim() ?? '',
      art:
        entry.querySelector<HTMLElement>('.lyra-pl-art')?.style
          .backgroundImage ?? '',
    }));

export const applyOrder = () => {
  const list = ranked();

  // The name below most playlists is the own one and says nothing; only
  // playlists of others keep their line.
  const counts = new Map<string, number>();
  for (const { entry } of list) {
    const subtitle = subtitleOf(entry);
    if (subtitle) counts.set(subtitle, (counts.get(subtitle) ?? 0) + 1);
  }
  let own = '';
  let most = 1;
  for (const [subtitle, count] of counts) {
    if (count > most) {
      own = subtitle;
      most = count;
    }
  }

  list.forEach(({ entry, id, pinned }, index) => {
    const place = String(index);
    if (entry.style.order !== place) entry.style.order = place;
    setFlag(entry, 'data-lyra-pinned', pinned);
    setFlag(entry, 'data-lyra-pin-last', pinned && !list[index + 1]?.pinned);
    setFlag(entry, 'data-lyra-own', own !== '' && subtitleOf(entry) === own);
    // the strip shows no names, and long names are cut off
    const name = entry.querySelector('.title')?.textContent?.trim() ?? '';
    if (entry.title !== name) entry.title = name;
    const draggable = id !== '';
    if (entry.draggable !== draggable) entry.draggable = draggable;
  });
};

export const togglePin = (id: string) => {
  pins = pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id];
  writeList(PINS_STORAGE_KEY, pins);
  applyOrder();
};

/** Puts a playlist before or after another one of its group. */
const move = (id: string, target: string, after: boolean) => {
  const pinnedGroup = pins.includes(id);
  const ids = ranked()
    .filter((item) => item.id && item.pinned === pinnedGroup)
    .map((item) => item.id)
    .filter((other) => other !== id);
  let at = ids.indexOf(target);
  if (at < 0) return;
  if (after) at += 1;
  ids.splice(at, 0, id);
  if (pinnedGroup) {
    pins = ids;
    writeList(PINS_STORAGE_KEY, pins);
  } else {
    order = ids;
    writeList(ORDER_STORAGE_KEY, order);
  }
  applyOrder();
};

/** The heading above the playlists. */
export const makeSideHead = (openLibrary: () => void) => {
  const root = document.documentElement;
  const head = document.createElement('div');
  head.id = 'lyra-library';
  head.className = 'lyra-library';

  const setStrip = (strip: boolean) => {
    if (strip) root.setAttribute('data-lyra-side', 'strip');
    else root.removeAttribute('data-lyra-side');
    const label = t(
      strip ? 'lyra.shell.library-expand' : 'lyra.shell.library-collapse',
    );
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-expanded', String(!strip));
    try {
      localStorage.setItem(STRIP_STORAGE_KEY, strip ? '1' : '0');
    } catch {
      // not stored: the library is wide again next time
    }
    // the page measures its columns on resize
    window.dispatchEvent(new Event('resize'));
  };
  const toggle = iconButton(ICONS.library, '', () =>
    setStrip(!root.hasAttribute('data-lyra-side')),
  );
  toggle.className = 'lyra-side-toggle';

  const label = document.createElement('button');
  label.type = 'button';
  label.className = 'lyra-side-label';
  label.textContent = t('lyra.shell.library');
  label.addEventListener('click', openLibrary);

  const create = iconButton(ICONS.plus, t('lyra.shell.new-playlist'), () => {
    // the page's own button stands above the list and is not shown
    const own = document.querySelector<HTMLElement>(
      'ytmusic-guide-renderer ytmusic-guide-section-renderer #buttons button',
    );
    if (own) own.click();
    else openLibrary();
  });
  create.className = 'lyra-side-new';

  head.append(toggle, label, create);

  let strip = false;
  try {
    strip = localStorage.getItem(STRIP_STORAGE_KEY) === '1';
  } catch {
    // storage blocked
  }
  setStrip(strip);
  return head;
};

/** Dragging a playlist to another place in the list. */
export const watchLibrary = () => {
  const guide = document.querySelector<HTMLElement>('ytmusic-guide-renderer');
  if (!guide) return () => undefined;

  let dragged: string | null = null;
  let marked: Entry | null = null;
  const clearMark = () => {
    marked?.removeAttribute('data-lyra-drop');
    marked = null;
  };
  const entryOf = (event: Event) =>
    (event.target as Element | null)?.closest<Entry>(
      'ytmusic-guide-entry-renderer',
    ) ?? null;

  const onStart = (event: DragEvent) => {
    const entry = entryOf(event);
    const id = entry ? idOf(entry) : '';
    if (!entry || !id) return;
    dragged = id;
    entry.setAttribute('data-lyra-dragging', '');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
  };
  const onOver = (event: DragEvent) => {
    if (!dragged) return;
    const entry = entryOf(event);
    const id = entry ? idOf(entry) : '';
    // a pinned playlist moves among the pinned ones, the others among
    // themselves; pinning is a choice made in the menu
    if (!entry || !id || id === dragged || isPinned(id) !== isPinned(dragged)) {
      clearMark();
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = entry.getBoundingClientRect();
    const where =
      event.clientY < rect.top + (rect.height / 2) ? 'before' : 'after';
    if (marked !== entry) clearMark();
    marked = entry;
    if (entry.getAttribute('data-lyra-drop') !== where) {
      entry.setAttribute('data-lyra-drop', where);
    }
  };
  const onEnd = () => {
    clearMark();
    dragged = null;
    guide
      .querySelectorAll('[data-lyra-dragging]')
      .forEach((entry) => entry.removeAttribute('data-lyra-dragging'));
  };
  const onDrop = (event: DragEvent) => {
    if (!dragged || !marked) return;
    event.preventDefault();
    move(
      dragged,
      idOf(marked),
      marked.getAttribute('data-lyra-drop') === 'after',
    );
    onEnd();
  };

  guide.addEventListener('dragstart', onStart);
  guide.addEventListener('dragover', onOver);
  guide.addEventListener('drop', onDrop);
  guide.addEventListener('dragend', onEnd);

  return () => {
    guide.removeEventListener('dragstart', onStart);
    guide.removeEventListener('dragover', onOver);
    guide.removeEventListener('drop', onDrop);
    guide.removeEventListener('dragend', onEnd);
    onEnd();
    document.documentElement.removeAttribute('data-lyra-side');
    document.querySelectorAll<Entry>(ENTRIES).forEach((entry) => {
      entry.style.removeProperty('order');
      entry.draggable = false;
      for (const name of [
        'data-lyra-pinned',
        'data-lyra-pin-last',
        'data-lyra-own',
      ]) {
        entry.removeAttribute(name);
      }
    });
  };
};
