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

import { iconButton } from './dom';

const QUEUE_STORAGE_KEY = 'lyra-queue-open';
/** Pixels per second of a line that runs through. */
const RUN_SPEED = 32;
const ICONS = {
  queue: 'M4 6h12M4 11h12M4 16h7M16 14v6l5-3z',
  close: 'M6 6l12 12M18 6L6 18',
  down: 'M6 9l6 6 6-6',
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

/** Lays the cover from before over the new one and lets it fade away. */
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
  // the old picture stays until the new one has arrived
  if (image.complete) start();
  else image.addEventListener('load', start, { once: true });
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
  let lastCover =
    bar.querySelector<HTMLImageElement>('img.image')?.currentSrc ?? '';
  let lastTitle = bar.querySelector('.title')?.textContent ?? '';
  const onSongChange = () => {
    const image = bar.querySelector<HTMLImageElement>('img.image');
    const src = image?.src ?? '';
    if (image && src && src !== lastCover) {
      crossFade(image, lastCover);
      lastCover = src;
    }
    const title = bar.querySelector('.title')?.textContent ?? '';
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
      bar.querySelector<HTMLElement>('.content-info-wrapper .title'),
      bar.querySelector<HTMLElement>('.content-info-wrapper .byline'),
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

  const syncPlayer = () => {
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
