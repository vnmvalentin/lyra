/*
 * The queue, drawn by Lyra: on the player page and as the column on the
 * right. It reads the list the page keeps and hands every change back to it,
 * so the page, the interface for other programs and the plugins go on
 * working with one and the same queue. The list of the page stays below,
 * unseen: the entries of its menus are run there.
 *
 * While people listen together (plugin "music-together") the page's own list
 * is shown, that plugin writes into its rows who added a song.
 *
 * When the answer with the queue never comes the song plays without one and
 * "next" has nothing to go to: then the queue is asked for again.
 */
import { t } from '@/i18n';

import { app, iconButton, runMenuEntry, showMenu, type MenuEntry } from './dom';

import type { QueueItem } from '@/types/datahost-get-state';
import type { QueueElement } from '@/types/queue';

type Run = { text: string };
type Renderer = {
  videoId: string;
  selected?: boolean;
  title?: { runs?: Run[] };
  longBylineText?: { runs?: Run[] };
  shortBylineText?: { runs?: Run[] };
  lengthText?: { runs?: Run[] };
  thumbnail?: { thumbnails?: { url?: string }[] };
  menu?: { menuRenderer?: { items?: Record<string, MenuData>[] } };
};
type MenuData = {
  serviceEndpoint?: { removeFromQueueEndpoint?: { itemId?: string } };
  icon?: { iconType?: string };
  defaultIcon?: { iconType?: string };
};
type State = {
  items?: QueueItem[];
  automixItems?: QueueItem[];
  nextQueueItemId?: number;
  header?: { title?: { runs?: Run[] }; subtitle?: { runs?: Run[] } };
  steeringChips?: {
    chips?: {
      chipCloudChipRenderer?: {
        text?: { runs?: Run[] };
        isSelected?: boolean;
      };
    }[];
  };
  isFetchingChipSteer?: boolean;
  isGenerating?: boolean;
};
type PageQueue = {
  selectQueueItem?: (item: QueueItem) => void;
  removeItem?: (itemId: string) => void;
  getCurrentItemIndex?: () => number;
  playerApi?: { isReady?: () => boolean };
  pendingFetchItemsRequest?: { cancel?: (reason: string) => void } | null;
};
type PlayerElement = HTMLElement & {
  getPlayerState?: () => number;
  getVideoData?: () => { video_id?: string; list?: string };
};
type Row = {
  element: HTMLElement;
  item: QueueItem;
  key: string;
  drawn: string;
  index: number;
  auto: boolean;
};

const ICONS = {
  remove: 'M6 6l12 12M18 6L6 18',
  more: 'M12 5.5v.01M12 12v.01M12 18.5v.01',
  save: 'M4 7h11M4 12h11M4 17h7M18 13v8M14 17h8',
};
const PLAYING = 1;
/** A song may play this long without a queue before it is asked for again. */
const REPAIR_AFTER_MS = 5000;
const MAX_REPAIRS = 2;

const textOf = (text?: { runs?: Run[] }) =>
  (text?.runs ?? []).map((run) => run.text).join('');

const rendererOf = (item: QueueItem): Renderer | undefined =>
  (item.playlistPanelVideoRenderer ??
    item.playlistPanelVideoWrapperRenderer?.primaryRenderer
      ?.playlistPanelVideoRenderer) as Renderer | undefined;

/** The first object with this name somewhere inside an answer. */
const findIn = (node: unknown, name: string, depth = 0): unknown => {
  if (!node || typeof node !== 'object' || depth > 14) return undefined;
  const own = (node as Record<string, unknown>)[name];
  if (own) return own;
  for (const value of Object.values(node)) {
    const found = findIn(value, name, depth + 1);
    if (found) return found;
  }
  return undefined;
};

const watchQueueOf = (queue: QueueElement, host: HTMLElement) => {
  const root = document.documentElement;
  const store = queue.queue.store.store;
  const pageQueue = queue.queue as unknown as PageQueue;
  const getState = () => store.getState().queue as unknown as State;
  // The page marks the current song in its entry. The number it keeps next to
  // that stays the same when a song is moved or removed above.
  const currentIndex = () => pageQueue.getCurrentItemIndex?.() ?? -1;
  const player = () => document.querySelector<PlayerElement>('#movie_player');
  const inSession = () => root.hasAttribute('data-lyra-session');

  // --- the parts
  const block = document.createElement('div');
  block.id = 'lyra-queue';
  const head = document.createElement('div');
  head.className = 'lyra-q-head';
  const source = document.createElement('div');
  source.className = 'lyra-q-source';
  const save = iconButton(ICONS.save, t('lyra.queue.save'), () => {
    host
      .querySelector<HTMLElement>(
        'ytmusic-queue-header-renderer #buttons :is(a, button)',
      )
      ?.click();
  });
  head.append(source, save);
  const chips = document.createElement('div');
  chips.className = 'lyra-q-chips';
  const list = document.createElement('div');
  list.className = 'lyra-q-list';
  list.setAttribute('role', 'list');
  const autoHead = document.createElement('div');
  autoHead.className = 'lyra-q-auto-head';
  autoHead.textContent = t('lyra.queue.autoplay');
  const autoList = document.createElement('div');
  autoList.className = 'lyra-q-list';
  autoList.setAttribute('role', 'list');
  const empty = document.createElement('div');
  empty.className = 'lyra-q-empty';
  block.append(head, chips, list, autoHead, autoList, empty);
  host.prepend(block);
  host.classList.add('lyra-queue-host');

  // --- what a row does
  const play = (row: Row) => {
    if (row.auto) {
      // songs that only follow by themselves are not in the queue yet: the
      // page moves them over when its own row is played
      const buttons = host.querySelectorAll<HTMLElement>(
        '#automix-contents ytmusic-play-button-renderer',
      );
      buttons[row.index]?.click();
      return;
    }
    if (row.index === currentIndex()) {
      const api = player() as unknown as {
        playVideo: () => void;
        pauseVideo: () => void;
      } | null;
      if (player()?.getPlayerState?.() === PLAYING) api?.pauseVideo();
      else api?.playVideo();
      return;
    }
    pageQueue.selectQueueItem?.(row.item);
  };
  const remove = (row: Row) => {
    const name = row.auto ? 'automixItems' : 'items';
    const count = () => getState()[name]?.length ?? 0;
    const before = count();
    // the page's own way knows a song by the id in the entry of its menu
    const itemId = (
      rendererOf(row.item)?.menu?.menuRenderer?.items ?? []
    )
      .flatMap((entry) => Object.values(entry))
      .map((data) => data?.serviceEndpoint?.removeFromQueueEndpoint?.itemId)
      .find(Boolean);
    if (itemId) pageQueue.removeItem?.(itemId);
    if (count() < before) return;

    if (!row.auto && row.index === currentIndex()) {
      document
        .querySelector<HTMLElement>('ytmusic-player-bar .next-button')
        ?.click();
    }
    const index = getState()[name]?.indexOf(row.item) ?? -1;
    // going on to the next song has marked the entry anew
    const at = index < 0 ? row.index : index;
    queue.dispatch({
      type: row.auto ? 'REMOVE_AUTOMIX_ITEM' : 'REMOVE_ITEM',
      payload: at,
    });
  };
  const move = (fromIndex: number, toIndex: number) => {
    const count = getState().items?.length ?? 0;
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= count) return;
    queue.dispatch({ type: 'MOVE_ITEM', payload: { fromIndex, toIndex } });
  };
  const openMenu = (row: Row, x: number, y: number) => {
    const renderer = rendererOf(row.item);
    if (!renderer) return;
    const icons = new Set(
      (renderer.menu?.menuRenderer?.items ?? []).flatMap((entry) =>
        Object.values(entry).map(
          (data) => data?.icon?.iconType ?? data?.defaultIcon?.iconType,
        ),
      ),
    );
    /** An entry of the page's own menu of this song. */
    const pageEntry = (label: string, icon: string): MenuEntry[] =>
      icons.has(icon)
        ? [
            {
              label,
              run: () => {
                const own = [
                  ...host.querySelectorAll<
                    HTMLElement & { data?: { videoId?: string } }
                  >('ytmusic-player-queue-item'),
                ].find((item) => item.data?.videoId === renderer.videoId);
                const menu = own?.querySelector('ytmusic-menu-renderer');
                if (menu) runMenuEntry(menu, icon);
              },
            },
          ]
        : [];
    const current = currentIndex();
    showMenu(x, y, [
      ...(!row.auto && current >= 0 && row.index !== current
        ? [
            {
              label: t('lyra.queue.play-next'),
              // taken out above the current song, that one moves up by one
              run: () =>
                move(row.index, row.index < current ? current : current + 1),
            },
          ]
        : []),
      ...pageEntry(t('lyra.shell.add-to-playlist'), 'ADD_TO_PLAYLIST'),
      ...pageEntry(t('lyra.queue.mix'), 'MIX'),
      ...pageEntry(t('lyra.shell.share'), 'SHARE'),
      { label: t('lyra.queue.remove'), run: () => remove(row) },
    ]);
  };

  // --- rows
  const rows = new Map<string, Row>();
  const rowOf = (element: EventTarget | null) => {
    const found =
      element instanceof Element
        ? element.closest<HTMLElement>('.lyra-q-row')
        : null;
    return found?.dataset.key ? rows.get(found.dataset.key) : undefined;
  };
  const makeRow = (key: string, item: QueueItem, auto: boolean): Row => {
    const element = document.createElement('div');
    element.className = 'lyra-q-row';
    element.dataset.key = key;
    element.setAttribute('role', 'listitem');
    element.draggable = !auto;
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'lyra-q-main';
    const cover = document.createElement('img');
    cover.alt = '';
    cover.loading = 'lazy';
    cover.draggable = false;
    const title = document.createElement('span');
    title.className = 'lyra-q-title';
    const artist = document.createElement('span');
    artist.className = 'lyra-q-artist';
    main.append(cover, title, artist);
    const length = document.createElement('span');
    length.className = 'lyra-q-length';
    const row: Row = { element, item, key, drawn: '', index: 0, auto };
    main.addEventListener('click', () => play(row));
    const more = iconButton(ICONS.more, t('lyra.shell.menu'), () => {
      const rect = more.getBoundingClientRect();
      openMenu(row, rect.left, rect.bottom + 4);
    });
    const drop = iconButton(ICONS.remove, t('lyra.queue.remove'), () =>
      remove(row),
    );
    element.append(main, length, more, drop);
    return row;
  };
  const drawRow = (row: Row, current: boolean) => {
    const renderer = rendererOf(row.item);
    const title = textOf(renderer?.title);
    const artist = textOf(
      renderer?.shortBylineText ?? renderer?.longBylineText,
    );
    const length = textOf(renderer?.lengthText);
    const cover = renderer?.thumbnail?.thumbnails?.[0]?.url ?? '';
    const drawn = JSON.stringify([title, artist, length, cover]);
    if (row.drawn !== drawn) {
      row.drawn = drawn;
      const [image, titleLine, artistLine] = [
        ...row.element.querySelectorAll<HTMLElement>('.lyra-q-main > *'),
      ];
      if (cover) image.setAttribute('src', cover);
      else image.removeAttribute('src');
      titleLine.textContent = title;
      artistLine.textContent = artist;
      row.element.title = artist ? `${title} – ${artist}` : title;
      const lengthLine = row.element.querySelector('.lyra-q-length');
      if (lengthLine) lengthLine.textContent = length;
    }
    if (row.element.hasAttribute('data-current') !== current) {
      row.element.toggleAttribute('data-current', current);
      if (current) row.element.setAttribute('aria-current', 'true');
      else row.element.removeAttribute('aria-current');
    }
  };
  const drawList = (
    target: HTMLElement,
    items: QueueItem[],
    selected: number,
    auto: boolean,
    used: Set<string>,
  ) => {
    // the same song can be in the queue more than once
    const seen = new Map<string, number>();
    let before: Element | null = target.firstElementChild;
    items.forEach((item, index) => {
      const id = rendererOf(item)?.videoId;
      if (!id) return;
      const count = seen.get(id) ?? 0;
      seen.set(id, count + 1);
      const key = `${auto ? 'a' : 'q'}:${id}:${count}`;
      used.add(key);
      let row = rows.get(key);
      if (!row) {
        row = makeRow(key, item, auto);
        rows.set(key, row);
      }
      row.item = item;
      row.index = index;
      drawRow(row, index === selected);
      if (row.element === before) before = before.nextElementSibling;
      else target.insertBefore(row.element, before);
    });
  };

  // --- drawing
  let last: unknown[] = [];
  let lastSelected = -1;
  let shownChips = '';
  let pointerInside = false;
  let dragged: Row | null = null;

  const showCurrent = () => {
    const current = list.querySelector<HTMLElement>('[data-current]');
    if (!current || pointerInside || dragged) return;
    const top = current.offsetTop - (block.clientHeight / 4);
    block.scrollTo({ top: Math.max(0, top) });
  };
  const drawChips = (state: State) => {
    const wanted = (state.steeringChips?.chips ?? []).map((chip) => ({
      text: textOf(chip.chipCloudChipRenderer?.text),
      on: !!chip.chipCloudChipRenderer?.isSelected,
    }));
    chips.toggleAttribute('data-busy', !!state.isFetchingChipSteer);
    const key = JSON.stringify(wanted);
    if (key === shownChips) return;
    shownChips = key;
    chips.hidden = wanted.length === 0;
    chips.replaceChildren(
      ...wanted.map(({ text, on }, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.setAttribute('aria-pressed', String(on));
        button.addEventListener('click', () => {
          const own = host.querySelectorAll<HTMLElement>(
            '#steering-chips #chips > ytmusic-chip-cloud-chip-renderer',
          )[index];
          (own?.querySelector<HTMLElement>('a, button') ?? own)?.click();
        });
        return button;
      }),
    );
  };

  const draw = () => {
    if (inSession()) return;
    const state = getState();
    const items = state.items ?? [];
    const automix = state.automixItems ?? [];
    const selected = currentIndex();
    const now = [
      state.items,
      state.automixItems,
      selected,
      state.header,
      state.steeringChips,
      state.isFetchingChipSteer,
    ];
    // the state changes many times a second while a song plays
    if (now.every((value, index) => value === last[index])) return;
    last = now;

    const used = new Set<string>();
    drawList(list, items, selected, false, used);
    drawList(autoList, automix, -1, true, used);
    for (const [key, row] of rows) {
      if (used.has(key)) continue;
      row.element.remove();
      rows.delete(key);
    }

    const from = textOf(state.header?.subtitle) || textOf(state.header?.title);
    if (source.textContent !== from) {
      source.textContent = from;
      source.title = from;
    }
    head.hidden = items.length === 0;
    autoHead.hidden = automix.length === 0;
    drawChips(state);
    empty.hidden = items.length > 0;
    if (items.length === 0) empty.textContent = t('lyra.queue.empty');

    if (selected !== lastSelected) {
      lastSelected = selected;
      showCurrent();
    }
  };

  let frame = 0;
  const later = () => {
    if (frame) return;
    frame = window.setTimeout(() => {
      frame = 0;
      draw();
    }, 16);
  };

  // --- no queue although a song plays: ask again
  let repairTimer: ReturnType<typeof setTimeout> | undefined;
  let repairedId = '';
  let repairs = 0;
  const needsRepair = () =>
    !inSession() &&
    (getState().items?.length ?? 0) === 0 &&
    player()?.getPlayerState?.() === PLAYING;
  /**
   * Changes the store without the page's player noticing: it would start the
   * running song again. It only looks at changes while it is ready.
   */
  const unnoticed = (change: () => void) => {
    const api = pageQueue.playerApi;
    if (!api) {
      change();
      return;
    }
    const own = Object.getOwnPropertyDescriptor(api, 'isReady');
    Object.defineProperty(api, 'isReady', {
      value: () => false,
      configurable: true,
      writable: true,
    });
    try {
      change();
    } finally {
      if (own) Object.defineProperty(api, 'isReady', own);
      else delete api.isReady;
    }
  };
  const repair = async () => {
    repairTimer = undefined;
    const data = player()?.getVideoData?.();
    const id = data?.video_id;
    if (!id || !needsRepair()) return;
    if (id !== repairedId) {
      repairedId = id;
      repairs = 0;
    }
    if (repairs >= MAX_REPAIRS) return;
    repairs += 1;
    try {
      const answer = await app()?.networkManager?.fetch('/next', {
        videoId: id,
        playlistId: data?.list ?? `RDAMVM${id}`,
        isAudioOnly: true,
      });
      const panel = findIn(answer, 'playlistPanelRenderer') as
        | { contents?: QueueItem[] }
        | undefined;
      const items = (panel?.contents ?? []).filter(
        (item) => !!rendererOf(item)?.videoId,
      );
      const index = items.findIndex(
        (item) => rendererOf(item)?.videoId === id,
      );
      items.forEach((item, at) => {
        const renderer = rendererOf(item);
        if (renderer) renderer.selected = at === index;
      });
      // meanwhile another song was chosen or the queue came after all
      if (
        index < 0 ||
        !needsRepair() ||
        player()?.getVideoData?.().video_id !== id
      ) {
        return;
      }
      // A failed request leaves two things behind in the page, and with either
      // of them no other song starts any more: the request itself, which
      // "next" waits for, and the song it was for, which counts as the current
      // one whatever the queue says.
      pageQueue.pendingFetchItemsRequest?.cancel?.('Lyra fetched the queue');
      pageQueue.pendingFetchItemsRequest = null;
      unnoticed(() => {
        queue.dispatch({
          type: 'UPDATE_ITEMS',
          payload: {
            items,
            nextQueueItemId: getState().nextQueueItemId ?? 0,
            shouldAssignIds: true,
            // everything after this place is replaced
            currentIndex: -1,
          },
        });
        queue.dispatch({ type: 'SET_PRELOADED_ENDPOINT', payload: null });
      });
    } catch (error) {
      console.warn('[lyra] queue', error);
    } finally {
      checkRepair();
    }
  };
  const checkRepair = () => {
    if (!needsRepair()) {
      clearTimeout(repairTimer);
      repairTimer = undefined;
    } else {
      repairTimer ??= setTimeout(() => {
        repair().catch(() => undefined);
      }, REPAIR_AFTER_MS);
    }
  };

  // --- events
  const onPlayState = () => {
    block.toggleAttribute(
      'data-playing',
      player()?.getPlayerState?.() === PLAYING,
    );
    checkRepair();
  };
  const clearMark = () =>
    list
      .querySelectorAll('[data-drop]')
      .forEach((element) => element.removeAttribute('data-drop'));
  const onDragStart = (event: DragEvent) => {
    const row = rowOf(event.target);
    if (!row || row.auto) return;
    dragged = row;
    row.element.setAttribute('data-dragging', '');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', row.element.title);
    }
  };
  const onDragOver = (event: DragEvent) => {
    if (!dragged) return;
    const row = rowOf(event.target);
    clearMark();
    if (!row || row.auto || row === dragged) return;
    event.preventDefault();
    const rect = row.element.getBoundingClientRect();
    row.element.setAttribute(
      'data-drop',
      event.clientY < rect.top + (rect.height / 2) ? 'before' : 'after',
    );
  };
  const onDragEnd = () => {
    clearMark();
    dragged?.element.removeAttribute('data-dragging');
    dragged = null;
  };
  const onDrop = (event: DragEvent) => {
    const row = rowOf(event.target);
    const where = row?.element.getAttribute('data-drop');
    const from = dragged;
    if (!row || !where || !from) return;
    event.preventDefault();
    onDragEnd();
    let to = where === 'after' ? row.index + 1 : row.index;
    // the place is counted without the song that is moved
    if (from.index < to) to -= 1;
    move(from.index, to);
  };
  const onContextMenu = (event: MouseEvent) => {
    const row = rowOf(event.target);
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    openMenu(row, event.clientX, event.clientY);
  };
  const onKey = (event: KeyboardEvent) => {
    const row = rowOf(event.target);
    if (!row) return;
    if (event.key === 'Delete') {
      const next = row.element.nextElementSibling;
      remove(row);
      next?.querySelector<HTMLElement>('.lyra-q-main')?.focus();
    } else if (
      !row.auto &&
      event.altKey &&
      (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    ) {
      move(row.index, row.index + (event.key === 'ArrowUp' ? -1 : 1));
      // moving the element takes the focus away
      setTimeout(
        () => row.element.querySelector<HTMLElement>('.lyra-q-main')?.focus(),
        40,
      );
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  block.addEventListener('dragstart', onDragStart);
  block.addEventListener('dragover', onDragOver);
  block.addEventListener('drop', onDrop);
  block.addEventListener('dragend', onDragEnd);
  block.addEventListener('contextmenu', onContextMenu);
  block.addEventListener('keydown', onKey);
  block.addEventListener('pointerenter', () => (pointerInside = true));
  block.addEventListener('pointerleave', () => (pointerInside = false));

  const onStore = () => {
    later();
    checkRepair();
  };
  const unsubscribe = store.subscribe(onStore);
  document.addEventListener('playing', onPlayState, true);
  document.addEventListener('pause', onPlayState, true);
  // the column or the player page opens, a session ends
  const rootObserver = new MutationObserver(() => {
    later();
    setTimeout(showCurrent, 60);
  });
  rootObserver.observe(root, {
    attributes: true,
    attributeFilter: ['data-lyra-queue', 'data-lyra-player', 'data-lyra-session'],
  });
  draw();
  onPlayState();

  return () => {
    if (typeof unsubscribe === 'function') (unsubscribe as () => void)();
    clearTimeout(frame);
    clearTimeout(repairTimer);
    document.removeEventListener('playing', onPlayState, true);
    document.removeEventListener('pause', onPlayState, true);
    rootObserver.disconnect();
    host.classList.remove('lyra-queue-host');
    block.remove();
  };
};

export const watchQueue = () => {
  const find = () => {
    const queue = document.querySelector<QueueElement>('#queue');
    const host = queue?.closest<HTMLElement>('#tab-renderer > div');
    return queue?.queue?.store?.store && host
      ? watchQueueOf(queue, host)
      : null;
  };
  let stop = find();
  let tries = 0;
  const timer = stop
    ? undefined
    : setInterval(() => {
        tries += 1;
        stop = find();
        if (stop || tries > 240) clearInterval(timer);
      }, 500);
  return () => {
    clearInterval(timer);
    stop?.();
  };
};
