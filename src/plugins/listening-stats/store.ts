/*
 * Listening history of the stats plugin (main process).
 * One file in the profile folder; nothing leaves the computer.
 *
 * days:  local date -> video id -> [seconds listened, plays]
 * songs: video id -> what to show for it
 */
import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

export type SongMeta = {
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  /** when the song was heard last, in milliseconds */
  last?: number;
};

type Data = {
  version: 1;
  songs: Record<string, SongMeta>;
  days: Record<string, Record<string, [number, number]>>;
};

export type Addition = {
  videoId: string;
  seconds: number;
  /** true once per playback, when enough of the song was heard */
  play: boolean;
  title?: string;
  artist?: string;
};

export type Summary = {
  totalSeconds: number;
  plays: number;
  songs: number;
  artists: number;
  /** first day anything was recorded, null when the history is empty */
  since: string | null;
  bucket: 'day' | 'month';
  series: { key: string; seconds: number }[];
  topSongs: (SongMeta & { id: string; seconds: number; plays: number })[];
  topArtists: { name: string; seconds: number; plays: number }[];
  /** the songs heard last, newest first; not limited to the range */
  recent: (SongMeta & { id: string })[];
};

const SAVE_DELAY_MS = 30_000;
const TOP_COUNT = 10;

let data: Data = { version: 1, songs: {}, days: {} };
let loaded = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const file = () => path.join(app.getPath('userData'), 'listening-stats.json');

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const isData = (value: unknown): value is Data =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Data).songs === 'object' &&
  typeof (value as Data).days === 'object' &&
  (value as Data).songs !== null &&
  (value as Data).days !== null;

export const load = () => {
  if (loaded) return;
  loaded = true;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (isData(parsed)) {
      data = { version: 1, songs: parsed.songs, days: parsed.days };
    }
  } catch (error) {
    // No file yet is the normal first start. A damaged file is kept aside
    // instead of being overwritten by an empty history.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[listening-stats] history unreadable', error);
      try {
        fs.renameSync(file(), `${file()}.damaged-${Date.now()}`);
      } catch {
        // nothing more to do
      }
    }
  }
};

export const flush = () => {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!loaded) return;
  try {
    // written next to the file and moved over it, so a crash in between
    // cannot leave half a file
    const temp = `${file()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data));
    fs.renameSync(temp, file());
  } catch (error) {
    console.error('[listening-stats] history not saved', error);
  }
};

const saveSoon = () => {
  saveTimer ??= setTimeout(flush, SAVE_DELAY_MS);
};

/** Title, artist and cover as the app knows them for the current song. */
export const remember = (videoId: string, meta: SongMeta) => {
  if (!videoId || !meta.title) return;
  const known = data.songs[videoId];
  if (
    known &&
    known.title === meta.title &&
    known.artist === meta.artist &&
    known.cover === meta.cover &&
    known.album === meta.album
  ) {
    return;
  }
  data.songs[videoId] = known?.last ? { ...meta, last: known.last } : meta;
  // only worth a write when the song is also in the history
  if (known) saveSoon();
};

/** When the last addition came in (ms), to check the next one against. */
let lastAddAt = 0;

export const add = (addition: Addition) => {
  const { videoId, play } = addition;
  const requested = Number(addition.seconds);
  if (typeof videoId !== 'string' || !videoId) return;
  if (!Number.isFinite(requested) || requested < 0) return;
  // A report usually covers 15 seconds, but in a hidden window the timers of
  // the page run only about once a minute, or less while a game takes the
  // computer. More than went by since the last report (at double speed)
  // cannot have been heard; that much is kept instead of throwing the whole
  // report away.
  const now = Date.now();
  const since = lastAddAt || now - process.uptime() * 1000;
  const limit = ((now - since) / 1000) * 2 + 20;
  lastAddAt = now;
  const seconds = Math.min(requested, limit);
  if (seconds === 0 && !play) return;

  data.songs[videoId] ??= {
    title: addition.title || videoId,
    artist: addition.artist || '',
  };

  data.songs[videoId].last = Date.now();

  const today = (data.days[dayKey(new Date())] ??= {});
  const entry = (today[videoId] ??= [0, 0]);
  entry[0] += seconds;
  if (play) entry[1] += 1;
  saveSoon();
};

/** @param rangeDays the last n days including today, 0 = everything */
export const summarize = (rangeDays: number): Summary => {
  const allDays = Object.keys(data.days).sort();
  const since = allDays[0] ?? null;

  const now = new Date();
  let from: string | null = null;
  if (rangeDays > 0) {
    const start = new Date(now);
    start.setDate(start.getDate() - (rangeDays - 1));
    from = dayKey(start);
  }

  const perSong = new Map<string, [number, number]>();
  const perBucket = new Map<string, number>();
  const bucket: Summary['bucket'] =
    rangeDays > 0 && rangeDays <= 31 ? 'day' : 'month';

  for (const day of allDays) {
    if (from && day < from) continue;
    const key = bucket === 'day' ? day : day.slice(0, 7);
    for (const [id, [seconds, plays]] of Object.entries(data.days[day])) {
      const sum = perSong.get(id) ?? [0, 0];
      sum[0] += seconds;
      sum[1] += plays;
      perSong.set(id, sum);
      perBucket.set(key, (perBucket.get(key) ?? 0) + seconds);
    }
  }

  // every day or month of the range, also the silent ones
  const series: Summary['series'] = [];
  if (bucket === 'day') {
    for (let back = rangeDays - 1; back >= 0; back--) {
      const date = new Date(now);
      date.setDate(date.getDate() - back);
      const key = dayKey(date);
      series.push({ key, seconds: perBucket.get(key) ?? 0 });
    }
  } else {
    const first = from ?? since ?? dayKey(now);
    const cursor = new Date(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1, 1);
    while (cursor <= now) {
      const key = dayKey(cursor).slice(0, 7);
      series.push({ key, seconds: perBucket.get(key) ?? 0 });
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  const perArtist = new Map<string, [number, number]>();
  let totalSeconds = 0;
  let plays = 0;
  for (const [id, [seconds, count]] of perSong) {
    totalSeconds += seconds;
    plays += count;
    const artist = data.songs[id]?.artist;
    if (!artist) continue;
    const sum = perArtist.get(artist) ?? [0, 0];
    sum[0] += seconds;
    sum[1] += count;
    perArtist.set(artist, sum);
  }

  const topSongs = [...perSong]
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, TOP_COUNT)
    .map(([id, [seconds, count]]) => ({
      id,
      seconds,
      plays: count,
      ...(data.songs[id] ?? { title: id, artist: '' }),
    }));
  const topArtists = [...perArtist]
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, TOP_COUNT)
    .map(([name, [seconds, count]]) => ({ name, seconds, plays: count }));
  const recent = Object.entries(data.songs)
    .filter(([, song]) => typeof song.last === 'number')
    .sort((a, b) => (b[1].last ?? 0) - (a[1].last ?? 0))
    .slice(0, TOP_COUNT)
    .map(([id, song]) => ({ id, ...song }));

  return {
    totalSeconds,
    plays,
    songs: perSong.size,
    artists: perArtist.size,
    since,
    bucket,
    series,
    topSongs,
    topArtists,
    recent,
  };
};
