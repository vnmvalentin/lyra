/*
 * The player bar, the queue column and the player page:
 *  - the two times at the ends of the timeline
 *  - the queue button and the queue as a column on every page
 *  - the menu of the song on a right click on its title or cover
 *  - cover and title fade over when the song changes
 *  - the player page shows cover, lyrics and queue side by side
 * Returns the function that takes everything back.
 */
import { t } from '@/i18n';

import { iconButton, runMenuEntry } from './dom';
import { watchSong } from './song';

const QUEUE_STORAGE_KEY = 'lyra-queue-open';
/** Pixels per second of a line that runs through. */
const RUN_SPEED = 32;
/** How long after a click the player page may not open by itself. */
const QUIET_MS = 4000;
/** How long the last cover stays while the page has none for the new song. */
const COVER_HOLD_MS = 6000;
const ICONS = {
  queue: 'M4 6h12M4 11h12M4 16h7M16 14v6l5-3z',
  close: 'M6 6l12 12M18 6L6 18',
  down: 'M6 9l6 6 6-6',
  addToPlaylist: 'M4 7h11M4 12h11M4 17h7M18 13v8M14 17h8',
  share: 'M13 5l7 6.5-7 6.5v-4c-5 0-7.5 1.5-9 4.5.5-6 3.5-9.5 9-10z',
};

const fadeIn = (element: Element | null | undefined) => {
  element?.animate(
    [
      { opacity: 0, transform: 'translateY(4px)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 260, easing: 'ease-out' },
  );
};

/**
 * Lays the cover from before over the new one and lets it fade away once the
 * new one has arrived. While the new one has no address yet, the old one
 * stays for up to COVER_HOLD_MS.
 */
const crossFade = (image: HTMLImageElement, oldSrc: string) => {
  const holder = image.parentElement;
  if (!holder || !oldSrc) return;
  holder.querySelector('.lyra-old-cover')?.remove();

  const old = document.createElement('img');
  old.className = 'lyra-old-cover';
  old.alt = '';
  old.src = oldSrc;
  holder.append(old);

  let started = false;
  const remove = () => old.remove();
  const start = () => {
    if (started) return;
    started = true;
    const fade = old.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 380,
      easing: 'ease',
    });
    fade.onfinish = remove;
    fade.oncancel = remove;
  };
  if (!image.getAttribute('src')) {
    // replaced by the next cross fade as soon as the address comes
    setTimeout(start, COVER_HOLD_MS);
    return;
  }
  // the old picture stays until the new one has arrived
  if (image.complete) {
    start();
  } else {
    image.addEventListener('load', start, { once: true });
    image.addEventListener('error', start, { once: true });
  }
  // a picture that never arrives must not keep the old one forever
  setTimeout(start, 2500);
};

export const watchBar = () => {
  const bar = document.querySelector<HTMLElement>('ytmusic-player-bar');
  const layout = document.querySelector<HTMLElement>('ytmusic-app-layout');
  const page = document.querySelector<HTMLElement>('ytmusic-player-page');
  if (!bar || !layout) return () => undefined;

  const root = document.documentElement;
  const undo: (() => void)[] = [];

  // --- the two times of the timeline
  const timeNow = document.createElement('span');
  timeNow.id = 'lyra-time-now';
  timeNow.className = 'lyra-time';
  const timeTotal = document.createElement('span');
  timeTotal.id = 'lyra-time-total';
  timeTotal.className = 'lyra-time';
  bar.append(timeNow, timeTotal);

  const timeInfo = bar.querySelector('.time-info');
  const updateTime = () => {
    // the page writes "0:08 / 3:24" into one element
    const [now = '', total = ''] = (timeInfo?.textContent ?? '')
      .split('/')
      .map((part) => part.trim());
    if (timeNow.textContent !== now) timeNow.textContent = now;
    if (timeTotal.textContent !== total) timeTotal.textContent = total;
  };
  const timeObserver = new MutationObserver(updateTime);
  if (timeInfo) {
    timeObserver.observe(timeInfo, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }
  updateTime();
  undo.push(() => {
    timeObserver.disconnect();
    timeNow.remove();
    timeTotal.remove();
  });

  // --- the queue as a column on the right of every page
  const setQueue = (open: boolean) => {
    root.toggleAttribute('data-lyra-queue', open);
    queueButton.setAttribute('aria-pressed', String(open));
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, open ? '1' : '0');
    } catch {
      // not stored: the column starts closed next time
    }
  };
  const queueButton = iconButton(
    ICONS.queue,
    t('lyra.shell.queue'),
    (event) => {
      // a click on the bar itself opens the player page
      event.stopPropagation();
      setQueue(!root.hasAttribute('data-lyra-queue'));
    },
  );
  queueButton.id = 'lyra-queue-button';
  bar.append(queueButton);

  const queueHead = document.createElement('div');
  queueHead.id = 'lyra-queue-head';
  const queueTitle = document.createElement('span');
  queueTitle.textContent = t('lyra.shell.queue');
  queueHead.append(
    queueTitle,
    iconButton(ICONS.close, t('lyra.shell.queue-close'), () =>
      setQueue(false),
    ),
  );
  page?.querySelector('#side-panel')?.prepend(queueHead);

  let wasOpen = false;
  try {
    wasOpen = localStorage.getItem(QUEUE_STORAGE_KEY) === '1';
  } catch {
    // storage blocked
  }
  setQueue(wasOpen);
  undo.push(() => {
    queueButton.remove();
    queueHead.remove();
    root.removeAttribute('data-lyra-queue');
  });

  // --- add to a playlist and share, left of the queue button: both run the
  // entry of the song's own menu, so the page's dialogs open as usual
  const songMenu = () =>
    bar.querySelector('.middle-controls-buttons ytmusic-menu-renderer');
  const actions = document.createElement('div');
  actions.id = 'lyra-song-actions';
  const actionButton = (path: string, label: string, iconType: string) =>
    iconButton(path, label, (event) => {
      // a click on the bar itself opens the player page
      event.stopPropagation();
      const menu = songMenu();
      if (menu) runMenuEntry(menu, iconType);
    });
  actions.append(
    actionButton(
      ICONS.addToPlaylist,
      t('lyra.shell.add-to-playlist'),
      'ADD_TO_PLAYLIST',
    ),
    actionButton(ICONS.share, t('lyra.shell.share'), 'SHARE'),
  );
  bar.append(actions);
  undo.push(() => actions.remove());

  // --- right click on the song: its menu
  const onContextMenu = (event: MouseEvent) => {
    const target = event.target as Element | null;
    if (
      !target?.closest(
        'ytmusic-player-bar .content-info-wrapper, ytmusic-player-bar .thumbnail-image-wrapper',
      )
    ) {
      return;
    }
    // the three dots of the song; like and dislike come first in that element
    const opener = [
      ...bar.querySelectorAll<HTMLElement>(
        '.middle-controls-buttons ytmusic-menu-renderer button',
      ),
    ].find((candidate) => !candidate.closest('#top-level-buttons'));
    if (!opener) return;
    event.preventDefault();
    opener.click();
  };
  bar.addEventListener('contextmenu', onContextMenu);
  undo.push(() => bar.removeEventListener('contextmenu', onContextMenu));

  // --- cover and title fade over when the song changes
  // The address as written in the element: an empty one reads as the
  // address of the page through .src, which as a picture is a broken one.
  let lastCover =
    bar.querySelector<HTMLImageElement>('img.image')?.getAttribute('src') ??
    '';
  let lastTitle = '';
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  // title and artist come from song.ts; a cover of its own, shown while the
  // page has none, is the one the next cover fades over
  undo.push(
    watchSong(bar, (src) => {
      clearTimeout(holdTimer);
      holdTimer = undefined;
      lastCover = src;
    }),
  );
  lastTitle = bar.querySelector('.lyra-song-title')?.textContent ?? '';
  const onSongChange = () => {
    const image = bar.querySelector<HTMLImageElement>('img.image');
    const src = image?.getAttribute('src') ?? '';
    if (image && src !== lastCover) {
      if (src) {
        clearTimeout(holdTimer);
        holdTimer = undefined;
        crossFade(image, lastCover);
        lastCover = src;
      } else if (!holdTimer) {
        // The page clears the cover while the queue of another playlist
        // loads. The last one stays meanwhile; a song that gets none at all
        // shows the empty tile afterwards.
        crossFade(image, lastCover);
        holdTimer = setTimeout(() => {
          holdTimer = undefined;
          lastCover = '';
        }, COVER_HOLD_MS);
      }
    }
    const title = bar.querySelector('.lyra-song-title')?.textContent ?? '';
    if (title !== lastTitle) {
      lastTitle = title;
      fadeIn(bar.querySelector('.content-info-wrapper'));
      fadeIn(document.querySelector('#lyra-now'));
      fadeIn(page?.querySelector('#song-image'));
    }
  };
  const songObserver = new MutationObserver(onSongChange);
  const middle = bar.querySelector('.middle-controls');
  if (middle) {
    songObserver.observe(middle, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['src'],
    });
  }
  undo.push(() => {
    songObserver.disconnect();
    clearTimeout(holdTimer);
    bar.querySelectorAll('.lyra-old-cover').forEach((old) => old.remove());
  });

  // --- a title or artist line that is too long runs through
  const runs = new Map<HTMLElement, { key: string; animation: Animation }>();
  const stopRun = (line: HTMLElement) => {
    runs.get(line)?.animation.cancel();
    runs.delete(line);
    line.removeAttribute('data-lyra-run');
  };
  const syncRuns = () => {
    const lines = [
      bar.querySelector<HTMLElement>('.lyra-song-title'),
      bar.querySelector<HTMLElement>('.lyra-song-artist'),
    ];
    for (const line of lines) {
      if (!line) continue;
      // the room is that of the box around the line: the artist line is
      // only as wide as its text
      const room = line.parentElement?.clientWidth ?? line.clientWidth;
      // the width of the text itself: the line is moved while it runs, so
      // its scroll width would change with the animation
      const range = document.createRange();
      range.selectNodeContents(line);
      const full = Math.ceil(range.getBoundingClientRect().width);
      const key = `${line.textContent ?? ''}|${room}|${full}`;
      if (runs.get(line)?.key === key) continue;
      stopRun(line);
      if (room === 0 || full <= room) continue;
      // not while the bar shows no song (player page)
      if (getComputedStyle(line).visibility === 'hidden') continue;
      // waits, leaves on the left, comes back in from the right
      const wait = 2500;
      const out = (full / RUN_SPEED) * 1000;
      const back = (room / RUN_SPEED) * 1000;
      const total = wait + out + back;
      line.setAttribute('data-lyra-run', '');
      const animation = line.animate(
        [
          { textIndent: '0px', offset: 0 },
          { textIndent: '0px', offset: wait / total },
          { textIndent: `-${full}px`, offset: (wait + out) / total },
          { textIndent: `${room}px`, offset: (wait + out) / total },
          { textIndent: '0px', offset: 1 },
        ],
        { duration: total },
      );
      runs.set(line, { key, animation });
      // measured again after every round: the room may have changed
      animation.onfinish = () => {
        if (runs.get(line)?.animation !== animation) return;
        runs.delete(line);
        syncRuns();
      };
    }
    for (const line of runs.keys()) {
      if (!line.isConnected) stopRun(line);
    }
  };
  const runObserver = new MutationObserver(syncRuns);
  if (middle) {
    runObserver.observe(middle, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }
  // the room for the lines changes with the window
  const runResize = new ResizeObserver(syncRuns);
  const info = bar.querySelector('.content-info-wrapper');
  if (info) runResize.observe(info);
  syncRuns();
  undo.push(() => {
    runObserver.disconnect();
    runResize.disconnect();
    [...runs.keys()].forEach(stopRun);
  });

  // --- a drag on a slider never opens the player page
  // Let go of the volume or the timeline above or below its line, and the
  // browser sends the click to the element both ends share: the bar, whose
  // click opens the player page. That click is not meant, it is dropped.
  const sliders = () =>
    bar.querySelectorAll<HTMLElement>('#volume-slider, #progress-bar');
  let dragFrom: HTMLElement | null = null;
  let dropClick = false;
  const onSliderDown = (event: PointerEvent) => {
    dropClick = false;
    // the window itself can be the target, it is not a node
    const target = event.target instanceof Node ? event.target : null;
    dragFrom =
      [...sliders()].find((slider) => !!target && slider.contains(target)) ??
      null;
  };
  const onSliderUp = (event: PointerEvent) => {
    const from = dragFrom;
    dragFrom = null;
    const target = event.target as Node | null;
    if (!from || (target && from.contains(target))) return;
    dropClick = true;
    // the click comes right after the release, in the same task
    setTimeout(() => {
      dropClick = false;
    }, 0);
  };
  const onSliderClick = (event: MouseEvent) => {
    if (!dropClick) return;
    dropClick = false;
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  window.addEventListener('pointerdown', onSliderDown, true);
  window.addEventListener('pointerup', onSliderUp, true);
  window.addEventListener('click', onSliderClick, true);
  undo.push(() => {
    window.removeEventListener('pointerdown', onSliderDown, true);
    window.removeEventListener('pointerup', onSliderUp, true);
    window.removeEventListener('click', onSliderClick, true);
  });

  // --- the player page: lyrics in the middle, the queue on the right
  const closeButton = iconButton(
    ICONS.down,
    t('lyra.shell.player-close'),
    () =>
      bar.querySelector<HTMLElement>('.toggle-player-page-button')?.click(),
  );
  closeButton.id = 'lyra-player-close';
  const closeLabel = document.createElement('span');
  closeLabel.textContent = t('lyra.shell.player-close-short');
  closeButton.append(closeLabel);
  closeButton.title = `${t('lyra.shell.player-close')} (Esc)`;
  page?.prepend(closeButton);

  // Esc closes the player page, unless it closes something else first
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!layout.hasAttribute('player-page-open')) return;
    if (page?.hasAttribute('player-fullscreened')) return;
    const target = event.target as Element | null;
    if (target?.closest('input, textarea, [contenteditable]')) return;
    if (
      document.querySelector(
        "ytmusic-popup-container tp-yt-iron-dropdown:not([aria-hidden='true']), ytmusic-popup-container tp-yt-paper-dialog:not([aria-hidden='true']), #lyra-pl-menu",
      )
    ) {
      return;
    }
    bar.querySelector<HTMLElement>('.toggle-player-page-button')?.click();
  };
  document.addEventListener('keydown', onKey);
  undo.push(() => document.removeEventListener('keydown', onKey));

  // --- the bar stays while a song is loaded
  // After quick clicks on songs the page sometimes takes the bar away
  // (layout without "player-visible") although a song plays. Then it is
  // kept in place until the page shows it again by itself.
  type Player = HTMLElement & { getPlayerState?: () => number };
  const keepBar = () => {
    const state = document
      .querySelector<Player>('#movie_player')
      ?.getPlayerState?.();
    // 1 playing, 2 paused, 3 loading
    const loaded = state === 1 || state === 2 || state === 3;
    root.toggleAttribute(
      'data-lyra-keep-bar',
      loaded && !layout.hasAttribute('player-visible'),
    );
  };
  const barObserver = new MutationObserver(keepBar);
  barObserver.observe(layout, {
    attributes: true,
    attributeFilter: ['player-visible', 'player-ui-state'],
  });
  // media events do not bubble; caught on their way down
  document.addEventListener('playing', keepBar, true);
  document.addEventListener('pause', keepBar, true);
  keepBar();
  undo.push(() => {
    barObserver.disconnect();
    document.removeEventListener('playing', keepBar, true);
    document.removeEventListener('pause', keepBar, true);
    root.removeAttribute('data-lyra-keep-bar');
  });

  // --- a song started from a list plays in the bar
  // YouTube Music opens the player page by itself when a song starts with a
  // new queue (another playlist, an album, a search result). Here it opens
  // only from the bar: a player page that opens shortly after a click
  // anywhere else is kept unseen and closed again at once.
  let quietUntil = 0;
  let quietTries = 0;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  const endQuiet = () => {
    quietUntil = 0;
    quietTries = 0;
    clearTimeout(quietTimer);
    root.removeAttribute('data-lyra-quiet-play');
  };
  const onIntent = (event: Event) => {
    if (event instanceof KeyboardEvent && !['Enter', ' '].includes(event.key)) {
      return;
    }
    const target = event.target as Element | null;
    if (!target?.closest) return;
    // the bar and the page itself open and close it on purpose
    if (target.closest('ytmusic-player-bar, ytmusic-player-page')) {
      endQuiet();
      return;
    }
    quietUntil = performance.now() + QUIET_MS;
    quietTries = 0;
  };
  document.addEventListener('pointerdown', onIntent, true);
  document.addEventListener('keydown', onIntent, true);
  undo.push(() => {
    document.removeEventListener('pointerdown', onIntent, true);
    document.removeEventListener('keydown', onIntent, true);
    endQuiet();
  });
  /** True while an unwanted player page is being closed. */
  const closeQuietly = () => {
    if (!layout.hasAttribute('player-page-open')) {
      // closing: stays unseen until it is shut
      return root.hasAttribute('data-lyra-quiet-play');
    }
    if (performance.now() >= quietUntil || quietTries >= 5) {
      endQuiet();
      return false;
    }
    quietTries += 1;
    root.setAttribute('data-lyra-quiet-play', '');
    clearTimeout(quietTimer);
    // a moment later: the page is still busy opening it
    quietTimer = setTimeout(() => {
      if (layout.hasAttribute('player-page-open')) {
        bar.querySelector<HTMLElement>('.toggle-player-page-button')?.click();
      }
      quietTimer = setTimeout(() => {
        // still open: once more, or given up (then it shows as usual)
        if (!layout.hasAttribute('player-page-open')) endQuiet();
        syncPlayer();
      }, 400);
    }, 30);
    return true;
  };

  const syncPlayer = () => {
    if (closeQuietly()) return;
    const open = layout.hasAttribute('player-page-open');
    if (root.hasAttribute('data-lyra-player') !== open) {
      root.toggleAttribute('data-lyra-player', open);
      // the bar is taller below the player page; the page measures it on resize
      window.dispatchEvent(new Event('resize'));
    }

    // The tabs of the page (next, lyrics, comments, related) are not shown.
    // The lyrics tab is the one that is open, because the lyrics load when
    // their tab is chosen; the queue is laid next to it by the stylesheet.
    const tabs = page
      ? [...page.querySelectorAll<HTMLElement>('tp-yt-paper-tab')]
      : [];
    const lyrics = tabs[1];
    const hasLyrics =
      !!lyrics && lyrics.getAttribute('aria-disabled') !== 'true';
    // nothing found for this song (set by the lyrics plugin): the room of
    // the lyrics goes to cover and queue as well
    root.toggleAttribute(
      'data-lyra-no-lyrics',
      !hasLyrics || root.hasAttribute('data-lyrics-empty'),
    );
    if (!open || tabs.length === 0) return;
    const wanted = hasLyrics ? lyrics : tabs[0];
    if (!wanted.classList.contains('iron-selected')) wanted.click();
  };
  const playerObserver = new MutationObserver(syncPlayer);
  playerObserver.observe(layout, {
    attributes: true,
    attributeFilter: ['player-page-open'],
  });
  const tabStrip = page?.querySelector('tp-yt-paper-tabs');
  if (tabStrip) {
    // lyrics come and go with the song
    playerObserver.observe(tabStrip, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-disabled'],
    });
  }
  playerObserver.observe(root, {
    attributes: true,
    attributeFilter: ['data-lyrics-empty'],
  });
  syncPlayer();
  undo.push(() => {
    playerObserver.disconnect();
    closeButton.remove();
    root.removeAttribute('data-lyra-player');
    root.removeAttribute('data-lyra-no-lyrics');
  });

  return () => undo.forEach((run) => run());
};
