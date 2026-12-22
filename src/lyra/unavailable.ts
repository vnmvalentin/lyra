/*
 * A song that cannot be played (removed, blocked in this country, private,
 * only for members) stops the page for good: the player shows "video
 * unavailable" and waits until someone presses "next". Lyra goes on to the
 * next song at once and says so for a moment.
 * Returns the function that takes everything back.
 */
import { t } from '@/i18n';

import { showToast } from './dom';

/** Without a song that played in between, skipping stops after this many. */
const MAX_SKIPS_IN_ROW = 5;
/** An error this long after the song before ended still counts as "playing on". */
const AFTER_END_MS = 10_000;

/** The player element; its listeners take the names of the player API. */
type PlayerApi = {
  addEventListener: (type: string, listener: (value: number) => void) => void;
  removeEventListener: (
    type: string,
    listener: (value: number) => void,
  ) => void;
  getVideoData?: () => { video_id?: string; title?: string };
};

const PLAYING = 1;
const ENDED = 0;
const BUFFERING = 3;

/** Listens to one player element, see watchUnavailable. */
const watchPlayer = (player: PlayerApi, bar: HTMLElement) => {
  let stopped = false;
  let skipsInRow = 0;
  /** The song the player went on to load: an error for it was meant to play. */
  let loadingId = '';
  let endedAt = 0;
  let lastSkippedId = '';

  const currentId = () => player.getVideoData?.()?.video_id ?? '';

  const onState = (state: number) => {
    if (stopped) return;
    if (state === PLAYING) {
      skipsInRow = 0;
      lastSkippedId = '';
    } else if (state === BUFFERING) {
      loadingId = currentId();
    } else if (state === ENDED) {
      endedAt = performance.now();
    }
  };

  const onError = () => {
    if (stopped) return;
    const id = currentId();
    // Only while music is meant to go on: a song that was chosen or came up
    // in the queue. A song merely put into the player (the last song at the
    // start of the app) is left as it is.
    const meantToPlay =
      (!!id && id === loadingId) || performance.now() - endedAt < AFTER_END_MS;
    if (!meantToPlay || id === lastSkippedId) return;
    // Without a connection every song fails; the page shows that itself.
    if (!navigator.onLine) return;

    const title =
      player.getVideoData?.()?.title ||
      bar.querySelector('.lyra-song-title')?.textContent?.trim() ||
      '';
    if (skipsInRow >= MAX_SKIPS_IN_ROW) {
      showToast(t('lyra.player.unavailable-stopped'));
      return;
    }
    skipsInRow += 1;
    lastSkippedId = id;
    // One note for a run of missing songs: the page would show every note
    // of the run one after the other, long after the music went on.
    if (skipsInRow === 1) {
      showToast(
        title
          ? t('lyra.player.unavailable-skipped', { title })
          : t('lyra.player.unavailable-skipped-untitled'),
      );
    }
    bar.querySelector<HTMLElement>('.next-button')?.click();
  };

  player.addEventListener('onStateChange', onState);
  player.addEventListener('onError', onError);

  return () => {
    stopped = true;
    player.removeEventListener('onStateChange', onState);
    player.removeEventListener('onError', onError);
  };
};

export const watchUnavailable = () => {
  const find = () => {
    const player = document.querySelector(
      '#movie_player',
    ) as unknown as PlayerApi | null;
    const bar = document.querySelector<HTMLElement>('ytmusic-player-bar');
    return player && bar ? watchPlayer(player, bar) : null;
  };
  let stop = find();
  if (stop) return () => stop?.();

  // The shell is built before the player exists when the app opens on a
  // song: the player is looked for until it is there.
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    stop = find();
    if (stop || tries > 240) clearInterval(timer);
  }, 500);
  return () => {
    clearInterval(timer);
    stop?.();
  };
};
