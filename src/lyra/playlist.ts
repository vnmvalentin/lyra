/*
 * The page of a playlist: a field that filters its songs and the headings
 * of the columns above the list. Both are created once and stay; the page
 * reuses its head and its list for every playlist.
 */
import { t } from '@/i18n';

import { icon } from './dom';

const HEAD = 'ytmusic-browse-response ytmusic-responsive-header-renderer';
const SHELF = 'ytmusic-browse-response ytmusic-playlist-shelf-renderer';
const ROWS = `${SHELF} ytmusic-responsive-list-item-renderer`;
const ICON_SEARCH = 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13zM16 16l4 4';

let field: HTMLLabelElement | null = null;
let input: HTMLInputElement | null = null;
let columns: HTMLElement | null = null;
let rowObserver: MutationObserver | null = null;
let observedList: Element | null = null;
/** The playlist the text in the field belongs to. */
let filteredPage = '';

const pageId = () => `${location.pathname}${location.search}`;

const applyFilter = () => {
  const query = (input?.value ?? '').trim().toLowerCase();
  for (const row of document.querySelectorAll<HTMLElement>(ROWS)) {
    const hide =
      query !== '' &&
      !(row.querySelector('.flex-columns')?.textContent ?? '')
        .toLowerCase()
        .includes(query);
    if (row.hasAttribute('data-lyra-filtered') !== hide) {
      row.toggleAttribute('data-lyra-filtered', hide);
    }
  }
};

/** Called after every navigation, a few times while the page builds up. */
export const refreshPlaylistTools = () => {
  const head = document.querySelector<HTMLElement>(HEAD);
  const shelf = document.querySelector<HTMLElement>(SHELF);

  if (!field) {
    field = document.createElement('label');
    field.id = 'lyra-pl-search';
    input = document.createElement('input');
    input.type = 'search';
    input.placeholder = t('lyra.shell.playlist-search');
    input.setAttribute('aria-label', t('lyra.shell.playlist-search'));
    input.addEventListener('input', applyFilter);
    // the page has shortcuts on plain letters (space, m, …)
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape' && input) {
        input.value = '';
        applyFilter();
        input.blur();
      }
    });
    field.append(icon(ICON_SEARCH), input);
  }
  if (!columns) {
    columns = document.createElement('div');
    columns.id = 'lyra-pl-cols';
    for (const [name, text] of [
      ['nr', '#'],
      ['title', t('lyra.shell.col-title')],
      ['album', t('lyra.shell.col-album')],
      ['duration', t('lyra.shell.col-duration')],
    ]) {
      const cell = document.createElement('span');
      cell.className = `lyra-col-${name}`;
      cell.textContent = text;
      columns.append(cell);
    }
  }

  // another playlist: the text typed for the one before does not apply
  if (filteredPage !== pageId()) {
    filteredPage = pageId();
    if (input && input.value !== '') input.value = '';
  }

  const usable = !!head && !!shelf;
  field.hidden = !usable;
  if (!usable) {
    applyFilter();
    return;
  }
  if (field.parentElement !== head) head.append(field);
  const slot = shelf.querySelector('#header');
  if (slot && columns.parentElement !== slot) slot.append(columns);

  // only playlists whose songs mostly name an album get that column
  const rows = [...document.querySelectorAll(ROWS)];
  const withAlbum = rows.filter((row) =>
    row
      .querySelector('.secondary-flex-columns > .flex-column:nth-child(2)')
      ?.textContent?.trim(),
  ).length;
  const hasAlbum = rows.length > 0 && withAlbum * 2 >= rows.length;
  if (shelf.hasAttribute('data-lyra-album') !== hasAlbum) {
    shelf.toggleAttribute('data-lyra-album', hasAlbum);
  }

  // long playlists load their songs bit by bit
  const list = shelf.querySelector('#contents');
  if (list && list !== observedList) {
    rowObserver?.disconnect();
    rowObserver = new MutationObserver(() => {
      if (input?.value) applyFilter();
    });
    rowObserver.observe(list, { childList: true });
    observedList = list;
  }
  applyFilter();
};

export const unmountPlaylistTools = () => {
  rowObserver?.disconnect();
  rowObserver = null;
  observedList = null;
  field?.remove();
  columns?.remove();
  field = null;
  input = null;
  columns = null;
  filteredPage = '';
  document
    .querySelectorAll('[data-lyra-filtered]')
    .forEach((row) => row.removeAttribute('data-lyra-filtered'));
  document
    .querySelectorAll('[data-lyra-album]')
    .forEach((shelf) => shelf.removeAttribute('data-lyra-album'));
};
