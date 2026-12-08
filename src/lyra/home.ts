/*
 * The top of the start page: the own playlists as tiles, the songs heard
 * last and the artists heard most this week. The last two come from the
 * listening stats kept on this computer; without them they are left out.
 */
import { t } from '@/i18n';

import { app, playSong, searchFor } from './dom';
import { orderedPlaylists } from './library';

type Song = { id: string; title: string; artist: string; cover?: string };
type Stats = {
  recent?: Song[];
  topSongs?: Song[];
  topArtists?: { name: string }[];
};

const TILES = 6;
const SONGS = 5;
const ARTISTS = 6;

let block: HTMLElement | null = null;
/** What the block shows, to leave it alone when nothing changed. */
let shown = '';
let shownPlaylists = '';
let loading = false;

const section = (title: string, className: string, items: HTMLElement[]) => {
  const wrap = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = title;
  const row = document.createElement('div');
  row.className = className;
  row.append(...items);
  wrap.append(heading, row);
  return wrap;
};

const picture = (className: string, image: string) => {
  const box = document.createElement('span');
  box.className = className;
  if (image) box.style.backgroundImage = image;
  return box;
};

const text = (className: string, value: string) => {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = value;
  return span;
};

const tile = (className: string, label: string, run: () => void) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.title = label;
  button.addEventListener('click', run);
  return button;
};

const build = (stats: Stats | null) => {
  if (!block) return;
  const playlists = orderedPlaylists().slice(0, TILES);
  const recent = (stats?.recent ?? []).slice(0, SONGS);
  const artists = (stats?.topArtists ?? []).slice(0, ARTISTS);
  const songs = [...(stats?.recent ?? []), ...(stats?.topSongs ?? [])];

  shownPlaylists = JSON.stringify(playlists);
  const state = JSON.stringify([playlists, recent, artists]);
  if (state === shown) return;
  shown = state;

  const sections: HTMLElement[] = [];
  if (playlists.length > 0) {
    sections.push(
      section(
        t('lyra.shell.home-continue'),
        'lyra-home-tiles',
        playlists.map(({ id, title, art }) => {
          const button = tile('lyra-home-tile', title, () =>
            app()?.navigate?.(id),
          );
          button.append(picture('lyra-home-art', art), text('', title));
          return button;
        }),
      ),
    );
  }
  if (recent.length > 0) {
    sections.push(
      section(
        t('lyra.shell.home-recent'),
        'lyra-home-songs',
        recent.map(({ id, title, artist, cover }) => {
          const button = tile('lyra-home-song', `${title} – ${artist}`, () =>
            playSong(id),
          );
          button.append(
            picture('lyra-home-art', cover ? `url("${cover}")` : ''),
            text('lyra-home-name', title),
            text('lyra-home-by', artist),
          );
          return button;
        }),
      ),
    );
  }
  if (artists.length > 0) {
    sections.push(
      section(
        t('lyra.shell.home-artists'),
        'lyra-home-artists',
        artists.map(({ name }) => {
          // the stats know no pictures of artists: the cover of one of
          // their songs stands in
          const cover = songs.find((song) => song.artist === name)?.cover;
          const button = tile('lyra-home-artist', name, () => searchFor(name));
          button.append(
            picture('lyra-home-art', cover ? `url("${cover}")` : ''),
            text('lyra-home-name', name),
          );
          return button;
        }),
      ),
    );
  }
  block.replaceChildren(...sections);
  block.hidden = sections.length === 0;
};

/** Called when the start page is shown and when the playlists changed. */
export const refreshHome = () => {
  const list = document.querySelector(
    'ytmusic-browse-response ytmusic-section-list-renderer',
  );
  if (!list?.parentElement) return;
  if (!block) {
    block = document.createElement('div');
    block.id = 'lyra-home';
    block.hidden = true;
  }
  if (block.nextElementSibling !== list) {
    list.parentElement.insertBefore(block, list);
  }
  if (loading) return;
  loading = true;
  window.ipcRenderer
    .invoke('listening-stats:get', 7)
    .then((stats: Stats) => build(stats))
    // the listening stats are switched off: the playlists alone
    .catch(() => build(null))
    .finally(() => {
      loading = false;
    });
};

/** The sidebar fills after the start page: its playlists become the tiles. */
export const refreshHomePlaylists = () => {
  if (!block || loading) return;
  if (JSON.stringify(orderedPlaylists().slice(0, TILES)) !== shownPlaylists) {
    refreshHome();
  }
};

export const unmountHome = () => {
  block?.remove();
  block = null;
  shown = '';
  shownPlaylists = '';
};
