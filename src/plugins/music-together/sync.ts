/*
 * Keeps a guest at the same spot of the song as the host.
 *
 * The host reports its position once a second and right away when it plays,
 * pauses or jumps. A report is already old when it arrives, and the two
 * computers do not agree on the time of day. So the guest first measures how
 * far its clock is from the host's (PING/PONG, the answer with the shortest
 * round trip counts), works out where the host is *now*, and then
 *  - jumps there when it is far off,
 *  - otherwise plays a few percent faster or slower until it has caught up.
 * Small differences are closed without an audible jump that way.
 *
 * A host or guest without this code simply sends or reads no `sentAt`; the
 * old rule (jump when more than 3 s apart) applies then.
 */
import type { MusicPlayer } from '@/types/music-player';

export type ProgressPayload = {
  progress?: number;
  state?: number;
  index?: number;
  /** clock of the sender (ms) when `progress` was read */
  sentAt?: number;
};

const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;

/** Further apart than this: jump. With and without a measured clock. */
const JUMP_SYNCED_S = 1;
const JUMP_UNSYNCED_S = 3;
/** Further apart than this: catch up by speed, until closer than the second
    value. Two values, so the speed does not flip back and forth at the edge. */
const CHASE_FROM_S = 0.04;
const CHASE_UNTIL_S = 0.008;
const MIN_RATE_CHANGE = 0.005;
/** Largest change of the playback speed while catching up. */
const MAX_RATE_CHANGE = 0.06;
/** A jump needs a moment until sound comes again; aim a little ahead. */
const JUMP_LEAD_S = 0.25;
const MIN_JUMP_GAP_MS = 2500;
const CLOCK_SAMPLES = 12;
const PING_FAST_MS = 400;
const PING_SLOW_MS = 5000;
const FAST_PINGS = 5;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/* ---- clock of the host, seen from the guest ---- */
let samples: { rtt: number; offset: number }[] = [];
let pingTimer: ReturnType<typeof setTimeout> | undefined;
let lastJump = 0;
let chasing = false;

/** host clock minus own clock in ms, null until measured */
const clockOffset = () => {
  if (samples.length === 0) return null;
  let best = samples[0];
  for (const sample of samples) if (sample.rtt < best.rtt) best = sample;
  return best.offset;
};

export const notePong = (sentLocal: number, hostTime: number) => {
  const now = Date.now();
  const rtt = now - sentLocal;
  if (!Number.isFinite(rtt) || rtt < 0 || rtt > 10_000) return;
  // the answer left the host about half a round trip ago
  samples.push({ rtt, offset: hostTime + (rtt / 2) - now });
  if (samples.length > CLOCK_SAMPLES) samples.shift();
};

export const startPinging = (send: (sentLocal: number) => void) => {
  stopPinging();
  samples = [];
  let count = 0;
  const tick = () => {
    count += 1;
    send(Date.now());
    pingTimer = setTimeout(tick, count < FAST_PINGS ? PING_FAST_MS : PING_SLOW_MS);
  };
  tick();
};

export const stopPinging = () => {
  clearTimeout(pingTimer);
  pingTimer = undefined;
  samples = [];
};

const setRate = (video: HTMLVideoElement | null, rate: number) => {
  if (video && Math.abs(video.playbackRate - rate) > 0.001) {
    video.playbackRate = rate;
  }
};

/** Normal speed again, e.g. after leaving the session. */
export const releasePlayback = () => {
  setRate(document.querySelector('video'), 1);
  lastJump = 0;
  chasing = false;
};

/** Guest: bring the own player to where the host is. */
export const followHost = (
  api: MusicPlayer | undefined,
  payload: ProgressPayload | undefined,
) => {
  if (!api || !payload) return;
  const video = document.querySelector('video');
  const hostState = payload.state;
  const myState = api.getPlayerState();

  if (typeof payload.progress === 'number') {
    const offset = clockOffset();
    const hostPlaying = hostState === PLAYING;
    const synced = offset !== null && typeof payload.sentAt === 'number';
    // how long ago the host read its position; only moves on while it plays
    const age =
      hostPlaying && synced
        ? clamp((Date.now() + offset - payload.sentAt!) / 1000, 0, 5)
        : 0;
    const target = payload.progress + age;
    const current = video?.currentTime ?? api.getCurrentTime() ?? 0;
    const drift = target - current; // above zero: the guest is behind
    const settled = myState === PLAYING || myState === PAUSED;

    if (Math.abs(drift) > (synced ? JUMP_SYNCED_S : JUMP_UNSYNCED_S)) {
      setRate(video, 1);
      chasing = false;
      // not while the own player still loads, and not in quick succession:
      // every jump starts loading again
      if (settled && Date.now() - lastJump > MIN_JUMP_GAP_MS) {
        lastJump = Date.now();
        api.seekTo(target + (hostPlaying ? JUMP_LEAD_S : 0));
      }
    } else if (hostPlaying && synced && myState === PLAYING) {
      const apart = Math.abs(drift);
      if (apart > CHASE_FROM_S) chasing = true;
      else if (apart < CHASE_UNTIL_S) chasing = false;
      setRate(
        video,
        chasing
          ? 1 +
              (Math.sign(drift) *
                clamp(apart * 0.5, MIN_RATE_CHANGE, MAX_RATE_CHANGE))
          : 1,
      );
    } else {
      setRate(video, 1);
    }
  } else {
    setRate(video, 1);
  }

  if (myState !== hostState) {
    if (hostState === PLAYING) {
      api.playVideo();
    } else if (
      myState === PLAYING &&
      typeof hostState === 'number' &&
      hostState !== BUFFERING
    ) {
      // paused, not started yet or at the end: the guest waits for the host
      api.pauseVideo();
    }
  }
};

/* ---- host: report right away, not only once a second ---- */
let hostSender: (() => void) | null = null;
let lastSent = 0;
let pendingSend: ReturnType<typeof setTimeout> | undefined;

export const setHostSender = (sender: (() => void) | null) => {
  hostSender = sender;
  clearTimeout(pendingSend);
  pendingSend = undefined;
};

/** At most one report per 100 ms; a burst ends with one more report. */
export const sendHostProgressNow = () => {
  if (!hostSender) return;
  const wait = 100 - (Date.now() - lastSent);
  if (wait <= 0) {
    lastSent = Date.now();
    hostSender();
  } else if (pendingSend === undefined) {
    pendingSend = setTimeout(() => {
      pendingSend = undefined;
      lastSent = Date.now();
      hostSender?.();
    }, wait);
  }
};
