/*
 * The song everyone hears, in the top bar while a session is open: cover,
 * title and artist, the time, and whether this side is in step with the host.
 * It sits inside the button of the session, a click opens its menu.
 */
import { t } from '@/i18n';

import type { SongLabel, SyncState } from '../sync';

export type NowPlaying = {
  song: SongLabel | null;
  videoId?: string;
  /** seconds, null while the place is not known */
  position: number | null;
  duration: number;
  playing: boolean;
  /** names of the others in the session */
  people: string[];
  status: SyncState | 'host' | 'missing';
};

/** The song as Lyra shows it in the player bar (src/lyra/song.ts). */
export const ownSong = (): SongLabel | null => {
  const read = (name: string) =>
    document
      .querySelector(`ytmusic-player-bar .lyra-song-${name}`)
      ?.textContent?.trim() ?? '';
  const title = read('title');
  return title ? { title, artist: read('artist') } : null;
};

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  const rest = String(whole % 60).padStart(2, '0');
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes}:${rest}`;
  const hours = Math.floor(minutes / 60);
  return `${hours}:${String(minutes % 60).padStart(2, '0')}:${rest}`;
};

const text = (key: string, options: Record<string, string> = {}) =>
  t(`plugins.music-together.now-playing.${key}`, options);

const peopleText = (people: string[]) => {
  if (people.length === 0) return text('alone');
  if (people.length <= 2) return text('with', { names: people.join(', ') });
  return text('more', {
    name: people[0],
    count: String(people.length - 1),
  });
};

export const createNowPlaying = () => {
  const make = (name: string, parent: HTMLElement, tag = 'div') => {
    const created = document.createElement(tag);
    created.className = `music-together-now-${name}`;
    parent.append(created);
    return created;
  };
  const element = document.createElement('div');
  element.className = 'music-together-now';
  element.hidden = true;

  const cover = make('cover', element, 'img') as HTMLImageElement;
  cover.alt = '';
  const names = make('names', element);
  const title = make('title', names);
  const artist = make('artist', names);
  const side = make('side', element);
  const time = make('time', side);
  const status = make('status', side);
  const line = make('line', element);

  const set = (target: HTMLElement, value: string) => {
    if (target.textContent !== value) target.textContent = value;
  };

  return {
    element,
    show(now: NowPlaying | null) {
      element.hidden = !now;
      if (!now) return;

      set(title, now.song?.title ?? text('nothing'));
      set(artist, now.song?.artist ?? '');
      const src = now.videoId
        ? `https://i.ytimg.com/vi/${encodeURIComponent(now.videoId)}/mqdefault.jpg`
        : '';
      if ((cover.getAttribute('src') ?? '') !== src) {
        if (src) cover.src = src;
        else cover.removeAttribute('src');
      }

      const known = Number.isFinite(now.duration) && now.duration > 0;
      const position =
        now.position === null
          ? null
          : Math.min(now.position, known ? now.duration : Infinity);
      set(
        time,
        position === null
          ? ''
          : clock(position) + (known ? ` / ${clock(now.duration)}` : ''),
      );
      const share = known && position !== null ? position / now.duration : 0;
      line.style.transform = `scaleX(${share.toFixed(4)})`;

      const people = peopleText(now.people);
      set(status, now.status === 'host' ? people : text(now.status));
      element.dataset.status = now.status;
      element.toggleAttribute('data-paused', !now.playing);

      const label = [
        [now.song?.title, now.song?.artist].filter(Boolean).join(' – '),
        people,
        text('open'),
      ]
        .filter(Boolean)
        .join('\n');
      if (element.title !== label) element.title = label;
    },
  };
};
