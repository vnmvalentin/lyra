/*
 * The page of the listening stats (renderer): a button in the top bar and
 * a dialog with the numbers of a chosen range.
 */
import { t } from '@/i18n';

import type { Summary } from './store';

type Loader = (rangeDays: number) => Promise<unknown>;

const RANGES = [7, 30, 365, 0] as const;
const STORAGE_KEY = 'lyra-stats-range';

let button: HTMLElement | null = null;
let buttonTimer: ReturnType<typeof setInterval> | undefined;
let dialog: HTMLElement | null = null;
let onKey: ((event: KeyboardEvent) => void) | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const svgIcon = (paths: string[]) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.8');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  }
  return svg;
};

/** 3725 -> "1 h 02 min", 185 -> "3 min", 40 -> "40 s" */
const duration = (seconds: number) => {
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
};

const bucketLabel = (key: string, bucket: Summary['bucket'], long: boolean) => {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day || 1);
  if (bucket === 'month') {
    return date.toLocaleDateString(undefined, {
      month: long ? 'long' : 'short',
      year: long ? 'numeric' : undefined,
    });
  }
  return date.toLocaleDateString(
    undefined,
    long
      ? { weekday: 'long', day: 'numeric', month: 'long' }
      : { day: 'numeric', month: 'numeric' },
  );
};

const isSummary = (value: unknown): value is Summary =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Summary).series) &&
  Array.isArray((value as Summary).topSongs) &&
  Array.isArray((value as Summary).topArtists);

const tile = (label: string, value: string) => {
  const box = el('div', 'lyra-stats-tile');
  box.append(el('div', 'lyra-stats-tile-value', value));
  box.append(el('div', 'lyra-stats-tile-label', label));
  return box;
};

/** Listening time per day or month: one series, bars from a common baseline. */
const chart = (summary: Summary) => {
  const box = el('section', 'lyra-stats-section');
  box.append(
    el(
      'h3',
      undefined,
      t(`plugins.listening-stats.view.per-${summary.bucket}`),
    ),
  );

  const plot = el('div', 'lyra-stats-plot');
  const max = Math.max(...summary.series.map((point) => point.seconds), 1);
  const tip = el('div', 'lyra-stats-tip');
  tip.hidden = true;

  // a label under every bar only while they fit; otherwise first, middle, last
  const count = summary.series.length;
  const step = count <= 12 ? 1 : Math.ceil(count / 6);

  summary.series.forEach((point, index) => {
    const column = el('div', 'lyra-stats-column');
    column.tabIndex = 0;
    const bar = el('div', 'lyra-stats-bar');
    bar.style.height = `${(point.seconds / max) * 100}%`;
    if (point.seconds === 0) bar.classList.add('is-empty');
    column.append(bar);
    const label = el(
      'div',
      'lyra-stats-axis',
      index % step === 0 || index === count - 1
        ? bucketLabel(point.key, summary.bucket, false)
        : '',
    );
    column.append(label);

    const text = `${bucketLabel(point.key, summary.bucket, true)}: ${duration(point.seconds)}`;
    column.setAttribute('aria-label', text);
    const show = () => {
      tip.textContent = text;
      tip.hidden = false;
      const left = column.offsetLeft + (column.offsetWidth / 2);
      tip.style.left = `${Math.min(Math.max(left, 90), plot.clientWidth - 90)}px`;
    };
    const hide = () => {
      tip.hidden = true;
    };
    column.addEventListener('mouseenter', show);
    column.addEventListener('focus', show);
    column.addEventListener('mouseleave', hide);
    column.addEventListener('blur', hide);
    plot.append(column);
  });

  plot.append(tip);
  box.append(plot);
  return box;
};

const list = (
  heading: string,
  rows: { title: string; sub: string; cover?: string; seconds: number }[],
) => {
  const box = el('section', 'lyra-stats-section');
  box.append(el('h3', undefined, heading));
  const max = Math.max(...rows.map((row) => row.seconds), 1);

  const table = el('ol', 'lyra-stats-list');
  rows.forEach((row, index) => {
    const item = el('li');
    item.append(el('span', 'lyra-stats-rank', String(index + 1)));
    if (row.cover !== undefined) {
      const cover = el('span', 'lyra-stats-cover');
      if (row.cover) cover.style.backgroundImage = `url("${row.cover}")`;
      item.append(cover);
    }
    const text = el('span', 'lyra-stats-text');
    text.append(el('span', 'lyra-stats-title', row.title));
    text.append(el('span', 'lyra-stats-sub', row.sub));
    // share of the longest entry, so the list can be compared at a glance
    const meter = el('span', 'lyra-stats-meter');
    const fill = el('span');
    fill.style.width = `${(row.seconds / max) * 100}%`;
    meter.append(fill);
    text.append(meter);
    item.append(text);
    item.append(el('span', 'lyra-stats-time', duration(row.seconds)));
    table.append(item);
  });
  box.append(table);
  return box;
};

const plays = (count: number) =>
  t('plugins.listening-stats.view.plays-count', { count });

const fill = (body: HTMLElement, summary: Summary) => {
  body.replaceChildren();

  if (summary.totalSeconds < 1) {
    body.append(
      el('p', 'lyra-stats-empty', t('plugins.listening-stats.view.empty')),
    );
    return;
  }

  const tiles = el('div', 'lyra-stats-tiles');
  tiles.append(
    tile(
      t('plugins.listening-stats.view.time'),
      duration(summary.totalSeconds),
    ),
    tile(t('plugins.listening-stats.view.plays'), String(summary.plays)),
    tile(t('plugins.listening-stats.view.songs'), String(summary.songs)),
    tile(t('plugins.listening-stats.view.artists'), String(summary.artists)),
  );
  body.append(tiles, chart(summary));

  const columns = el('div', 'lyra-stats-columns');
  columns.append(
    list(
      t('plugins.listening-stats.view.top-songs'),
      summary.topSongs.map((song) => ({
        title: song.title,
        sub: [song.artist, plays(song.plays)].filter(Boolean).join(' · '),
        cover: song.cover ?? '',
        seconds: song.seconds,
      })),
    ),
    list(
      t('plugins.listening-stats.view.top-artists'),
      summary.topArtists.map((artist) => ({
        title: artist.name,
        sub: plays(artist.plays),
        seconds: artist.seconds,
      })),
    ),
  );
  body.append(columns);

  if (summary.since) {
    const [year, month, day] = summary.since.split('-').map(Number);
    body.append(
      el(
        'p',
        'lyra-stats-note',
        t('plugins.listening-stats.view.since', {
          date: new Date(year, month - 1, day).toLocaleDateString(),
        }),
      ),
    );
  }
};

export const closeView = () => {
  if (onKey) window.removeEventListener('keydown', onKey, true);
  onKey = null;
  dialog?.remove();
  dialog = null;
};

export const openView = (load: Loader) => {
  if (dialog) {
    closeView();
    return;
  }

  let range = Number(localStorage.getItem(STORAGE_KEY) ?? 30);
  if (!RANGES.includes(range as (typeof RANGES)[number])) range = 30;

  const backdrop = el('div');
  backdrop.id = 'lyra-stats';
  const panel = el('div', 'lyra-stats-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', t('plugins.listening-stats.view.title'));

  const head = el('header');
  head.append(el('h2', undefined, t('plugins.listening-stats.view.title')));
  const ranges = el('div', 'lyra-stats-ranges');
  ranges.setAttribute('role', 'tablist');
  const close = el('button', 'lyra-stats-close');
  close.type = 'button';
  close.setAttribute('aria-label', t('plugins.listening-stats.view.close'));
  close.append(svgIcon(['M6 6l12 12M18 6L6 18']));
  close.addEventListener('click', closeView);
  head.append(ranges, close);

  const body = el('div', 'lyra-stats-body');
  panel.append(head, body);
  backdrop.append(panel);

  let request = 0;
  const show = async () => {
    const mine = ++request;
    for (const tab of ranges.children) {
      tab.setAttribute(
        'aria-selected',
        String(tab.getAttribute('data-range') === String(range)),
      );
    }
    try {
      const summary = await load(range);
      if (mine !== request) return; // another range was chosen meanwhile
      if (!isSummary(summary)) throw new Error('unexpected answer');
      fill(body, summary);
    } catch (error) {
      if (mine !== request) return;
      console.error('[listening-stats]', error);
      body.replaceChildren(
        el('p', 'lyra-stats-empty', t('plugins.listening-stats.view.error')),
      );
    }
  };

  for (const days of RANGES) {
    const tab = el(
      'button',
      undefined,
      t(`plugins.listening-stats.view.range.${days}`),
    );
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('data-range', String(days));
    tab.addEventListener('click', () => {
      range = days;
      localStorage.setItem(STORAGE_KEY, String(days));
      show().catch(() => undefined);
    });
    ranges.append(tab);
  }

  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeView();
  });
  onKey = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeView();
    }
  };
  window.addEventListener('keydown', onKey, true);

  document.body.append(backdrop);
  dialog = backdrop;
  close.focus();
  show().catch(() => undefined);
};

export const mountButton = (open: () => void) => {
  unmountButton();
  const created = el('button');
  created.id = 'lyra-stats-button';
  created.type = 'button';
  created.title = t('plugins.listening-stats.view.title');
  created.setAttribute('aria-label', t('plugins.listening-stats.view.title'));
  created.append(svgIcon(['M5 20V11', 'M12 20V4', 'M19 20v-6']));
  created.addEventListener('click', open);
  button = created;

  // in the top bar, in front of the settings and the account picture
  const place = () => {
    const right = document.querySelector('ytmusic-nav-bar > .right-content');
    if (!right) return false;
    const before =
      right.querySelector(':scope > #lyra-app-menu') ??
      right.querySelector(':scope > ytmusic-settings-button');
    right.insertBefore(created, before);
    return true;
  };
  if (!place()) {
    let tries = 0;
    buttonTimer = setInterval(() => {
      tries += 1;
      if (place() || tries > 240) clearInterval(buttonTimer);
    }, 250);
  }
};

export const unmountButton = () => {
  clearInterval(buttonTimer);
  button?.remove();
  button = null;
};
