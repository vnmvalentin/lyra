/*
 * The song in the player bar, as the player itself knows it.
 *
 * The page writes title, artist and cover from its queue. The queue is empty
 * while the one of a newly clicked song loads (for good when that answer
 * never comes), and it can fall behind the player: then the bar showed no
 * song at all, or the one before, while another one was playing. Lyra draws
 * title and artist itself and asks the player which song it is; the queue
 * only adds what the player does not know (links, album, the cover).
 */
import { app } from './dom';

import type { QueueItem } from '@/types/datahost-get-state';
import type { QueueElement } from '@/types/queue';

type Run = {
  text: string;
  navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
};
type Item = {
  videoId?: string;
  selected?: boolean;
  title?: { runs?: Run[] };
  longBylineText?: { runs?: Run[] };
  shortBylineText?: { runs?: Run[] };
};
type PlayerElement = HTMLElement & {
  getVideoData?: () => { video_id?: string; title?: string; author?: string };
};
type BarElement = HTMLElement & {
  isAdvertisement?: boolean;
  displayedMetadata?: { title?: { runs?: Run[]; simpleText?: string } };
};

type Song = {
  id: string;
  title: string;
  byline: Run[];
  /** The page shows the cover of this song, or will do so by itself. */
  known: boolean;
  /** Address of the cover, if one is known apart from the page's own. */
  cover?: string;
};

/** The data of a song in a list of the page: a row, or a tile. */
type Thumbnail = {
  musicThumbnailRenderer?: {
    thumbnail?: { thumbnails?: { url?: string }[] };
  };
};
type PlayButton = {
  musicItemThumbnailOverlayRenderer?: {
    content?: {
      musicPlayButtonRenderer?: {
        playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
      };
    };
  };
};
type EntryElement = HTMLElement & {
  data?: {
    playlistItemData?: { videoId?: string };
    navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
    overlay?: PlayButton;
    thumbnailOverlay?: PlayButton;
    flexColumns?: {
      musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Run[] } };
    }[];
    title?: { runs?: Run[] };
    subtitle?: { runs?: Run[] };
    thumbnail?: Thumbnail;
    thumbnailRenderer?: Thumbnail;
  };
};

/** How long the last song stays while the player has no title for the new one. */
const UNKNOWN_HOLD_MS = 1500;

const textOf = (runs?: Run[]) => (runs ?? []).map((run) => run.text).join('');

/**
 * With videos the line goes on with views and likes. Shown is what belongs
 * to the song: everything up to the last linked part, with an album also
 * the year behind it.
 */
const tidyByline = (runs: Run[]) => {
  const idAt = (run: Run) =>
    run.navigationEndpoint?.browseEndpoint?.browseId ?? '';
  if (runs.some((run) => idAt(run).startsWith('MPRE'))) return runs;
  const count = runs.reduce(
    (end, run, index) => (idAt(run) === '' ? end : index + 1),
    0,
  );
  return count === 0 ? runs : runs.slice(0, count);
};

/** One queue entry holds the song and, with some, also its video. */
const versionsOf = (item: QueueItem): Item[] => {
  const wrapper = item.playlistPanelVideoWrapperRenderer;
  return [
    item.playlistPanelVideoRenderer,
    wrapper?.primaryRenderer?.playlistPanelVideoRenderer,
    ...(wrapper?.counterpart ?? []).map(
      (other) => other.counterpartRenderer?.playlistPanelVideoRenderer,
    ),
  ].filter((version) => !!version) as Item[];
};

/** The song of a row or tile, as far as its data tell. */
const songOfEntry = ({ data }: EntryElement): Song | null => {
  const playButton = (data?.overlay ?? data?.thumbnailOverlay)
    ?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
  const id =
    data?.playlistItemData?.videoId ??
    data?.navigationEndpoint?.watchEndpoint?.videoId ??
    playButton?.playNavigationEndpoint?.watchEndpoint?.videoId;
  const columns = data?.flexColumns?.map(
    (column) =>
      column.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [],
  ) ?? [data?.title?.runs ?? [], data?.subtitle?.runs ?? []];
  const title = textOf(columns[0]);
  if (!id || !title) return null;
  // the other columns also name the kind, the album, the length: of these
  // only the artists are taken, they link to a channel
  const artists = columns
    .slice(1)
    .flat()
    .filter((run) =>
      run.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'),
    );
  return {
    id,
    title,
    byline: artists.flatMap((run, index) =>
      index > 0 ? [{ text: ', ' }, run] : [run],
    ),
    known: false,
    cover: (
      data?.thumbnail ?? data?.thumbnailRenderer
    )?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url,
  };
};

const songNow = (bar: BarElement, clicked: Song | null): Song | null => {
  if (bar.isAdvertisement) {
    const title = bar.displayedMetadata?.title;
    const text = title?.simpleText ?? textOf(title?.runs);
    return text ? { id: '', title: text, byline: [], known: true } : null;
  }

  const data = document
    .querySelector<PlayerElement>('#movie_player')
    ?.getVideoData?.();
  const id = data?.video_id ?? '';
  const entries = (
    document
      .querySelector<QueueElement>('#queue')
      ?.queue?.store?.store?.getState?.().queue?.items ?? []
  ).map(versionsOf);
  const selected = entries.find((entry) => entry.some((it) => it.selected));

  const isPlaying = (it: Item) => it.videoId === id;
  // the selected entry first: the same song may be in the queue twice
  const item = id
    ? (selected?.find(isPlaying) ?? entries.flat().find(isPlaying))
    : selected?.[0];
  if (item) {
    return {
      id: item.videoId ?? '',
      title: textOf(item.title?.runs) || (data?.title ?? ''),
      byline: tidyByline(
        item.longBylineText?.runs ?? item.shortBylineText?.runs ?? [],
      ),
      known: !id || !!selected?.some(isPlaying),
    };
  }
  if (!id) return null;
  // While a song loads the player knows only its id: then what stood in the
  // row that was clicked.
  const author = (data?.author ?? '').replace(/\s*- topic$/i, '');
  const byline = author ? [{ text: author }] : [];
  if (clicked?.id === id) {
    // not every row links its artist
    return clicked.byline.length > 0 ? clicked : { ...clicked, byline };
  }
  return { id, title: data?.title ?? '', byline, known: false };
};

/**
 * Draws the song into the bar and keeps it right. `onCover` is called with
 * the address of a cover of Lyra's own, shown while the page has none.
 */
export const watchSong = (
  bar: HTMLElement,
  onCover: (src: string) => void,
): (() => void) => {
  const info = bar.querySelector('.content-info-wrapper');
  if (!info) return () => undefined;

  const block = document.createElement('div');
  block.id = 'lyra-song';
  const title = document.createElement('div');
  title.className = 'lyra-song-title';
  title.setAttribute('role', 'heading');
  title.setAttribute('aria-level', '2');
  const artist = document.createElement('div');
  artist.className = 'lyra-song-artist';
  block.append(title, artist);
  info.append(block);

  const cover = document.createElement('img');
  cover.id = 'lyra-cover';
  cover.alt = '';
  cover.hidden = true;

  let shown = '';
  let clicked: Song | null = null;
  const onClick = (event: Event) => {
    const entry =
      event.target instanceof Element
        ? event.target.closest<EntryElement>(
            'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer',
          )
        : null;
    const song = entry && songOfEntry(entry);
    if (song) clicked = song;
  };
  document.addEventListener('click', onClick, true);

  let holdTimer: ReturnType<typeof setTimeout> | undefined;

  const drawByline = (runs: Run[]) => {
    artist.replaceChildren(
      ...runs.map((run) => {
        const browseId = run.navigationEndpoint?.browseEndpoint?.browseId;
        if (!browseId) return document.createTextNode(run.text);
        const link = document.createElement('a');
        link.textContent = run.text;
        link.tabIndex = 0;
        link.setAttribute('role', 'link');
        const open = (event: Event) => {
          // a click on the bar itself opens the player page
          event.stopPropagation();
          event.preventDefault();
          app()?.navigate?.(browseId);
        };
        link.addEventListener('click', open);
        link.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') open(event);
        });
        return link;
      }),
    );
  };

  const draw = (song: Song | null) => {
    const key = song
      ? JSON.stringify([
          song.title,
          song.byline.map((run) => [
            run.text,
            run.navigationEndpoint?.browseEndpoint?.browseId,
          ]),
        ])
      : '';
    if (key !== shown) {
      shown = key;
      title.textContent = song?.title ?? '';
      title.title = song?.title ?? '';
      drawByline(song?.byline ?? []);
      artist.title = textOf(song?.byline);
    }

    const image = bar.querySelector<HTMLImageElement>('img.image');
    const own =
      !!song?.id && !!image && (!song.known || !image.getAttribute('src'));
    if (own) {
      const src =
        song.cover ??
        `https://i.ytimg.com/vi/${encodeURIComponent(song.id)}/mqdefault.jpg`;
      if (cover.getAttribute('src') !== src) cover.src = src;
      if (cover.parentElement !== image.parentElement) {
        image.parentElement?.append(cover);
      }
      if (cover.hidden) cover.hidden = false;
      onCover(src);
    } else if (!cover.hidden) {
      cover.hidden = true;
    }
  };

  const update = () => {
    const song = songNow(bar, clicked);
    if (song?.title) {
      clearTimeout(holdTimer);
      holdTimer = undefined;
      draw(song);
    } else {
      holdTimer ??= setTimeout(() => {
        holdTimer = undefined;
        draw(songNow(bar, clicked));
      }, UNKNOWN_HOLD_MS);
    }
  };

  // several of the signals below come together: once per task is enough
  let pending = false;
  let stopped = false;
  const later = () => {
    if (pending || stopped) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      if (!stopped) update();
    }, 0);
  };

  // the queue: may not be there yet when the bar is
  let unsubscribe: unknown;
  const subscribe = () => {
    if (unsubscribe) return;
    unsubscribe = document
      .querySelector<QueueElement>('#queue')
      ?.queue?.store?.store?.subscribe?.(later);
  };
  const onPlayer = () => {
    subscribe();
    later();
  };
  // the player: "videodatachange" is passed on by song-info-front.ts, media
  // events do not bubble and are caught on their way down
  const mediaEvents = ['loadstart', 'loadedmetadata', 'playing', 'pause'];
  document.addEventListener('videodatachange', onPlayer);
  for (const name of mediaEvents) {
    document.addEventListener(name, onPlayer, true);
  }
  // the page: the cover arrives or goes away
  const observer = new MutationObserver(later);
  const pageCover = bar.querySelector('img.image');
  if (pageCover) {
    observer.observe(pageCover, { attributes: true, attributeFilter: ['src'] });
  }
  onPlayer();

  return () => {
    stopped = true;
    document.removeEventListener('click', onClick, true);
    clearTimeout(holdTimer);
    if (typeof unsubscribe === 'function') (unsubscribe as () => void)();
    document.removeEventListener('videodatachange', onPlayer);
    for (const name of mediaEvents) {
      document.removeEventListener(name, onPlayer, true);
    }
    observer.disconnect();
    block.remove();
    cover.remove();
  };
};
