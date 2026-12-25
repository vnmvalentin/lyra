/*
 * Keeps a guest at the same spot of the song as the host.
 *
 * The host reports song, state and position once a second and right away when
 * something changes. A report is already old when it arrives, and the two
 * computers do not agree on the time of day. So the guest first measures how
 * far its clock is from the host's (PING/PONG, the answer with the shortest
 * round trip counts). With that it knows from the last report where the host
 * is at any moment, and compares several times a second:
 *  - far off: jump there,
 *  - a little off: play a few percent faster or slower until it has caught up.
 *
 * What the guest does itself (pause, jump) is told apart from what this file
 * does to its player: only a change after both sides agreed is a wish.
 */
import type { MusicPlayer } from '@/types/music-player';

export type SongLabel = { title: string; artist: string };
export type ProgressPayload = {
  progress?: number;
  state?: number;
  index?: number;
  /** clock of the sender (ms) when `progress` was read */
  sentAt?: number;
  /** the song at `index`, in case the lists differ */
  videoId?: string;
  /** its name, for the display at the top */
  song?: SongLabel;
};
export type SyncState = 'waiting' | 'catching' | 'synced';

export const ENDED = 0;
export const PLAYING = 1;
export const PAUSED = 2;
const BUFFERING = 3;
const UNSTARTED = -1;

/** How often the guest compares itself with the last report. */
const FOLLOW_EVERY_MS = 200;
/** Without a report for this long the position of the host is unknown. */
const REPORT_VALID_MS = 15_000;
/** Further apart than this: jump. With and without a measured clock. */
const JUMP_SYNCED_S = 0.12;
const JUMP_UNSYNCED_S = 3;
/** Right after a jump a remaining difference is closed by speed, not by the
    next jump: every jump is a short gap in the sound. */
const JUMP_AGAIN_S = 0.8;
const JUMP_AGAIN_MS = 6000;
const MIN_JUMP_GAP_MS = 1200;
/** Further apart than this: catch up by speed, until closer than the second
    value. Two values, so the speed does not flip back and forth at the edge. */
const CHASE_FROM_S = 0.04;
const CHASE_UNTIL_S = 0.008;
const MIN_RATE_CHANGE = 0.005;
/** Largest change of the playback speed while catching up. */
const MAX_RATE_CHANGE = 0.08;
/** While paused there is no sound to disturb: be exact. */
const PAUSED_OFF_S = 0.05;
/** The display calls it "in sync" below this. */
const SYNCED_SHOWN_S = 0.06;
/** A jump needs a moment until sound comes again. How long is learned. */
const FIRST_LEAD_S = 0.15;
const MAX_LEAD_S = 1.2;
const LEARN_AFTER_MS = 500;
/** So long a wish of the guest may take until the host has done it. */
const WISH_MS = 2000;
const CLOCK_SAMPLES = 12;
const PING_FAST_MS = 250;
const PING_SLOW_MS = 5000;
const FAST_PINGS = 6;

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

const videoElement = () => document.querySelector<HTMLVideoElement>('video');

/* ---- guest: follow the last report ---- */
let report: (ProgressPayload & { arrived: number }) | null = null;
let followTimer: ReturnType<typeof setInterval> | undefined;
let lead = FIRST_LEAD_S;
/** A jump whose outcome has not been looked at yet. */
let jumpToLearn = false;
let jumpTarget = 0;
/** Both sides had the same song, state and place: from now on a change of the
    own player is something the listener did. */
let agreed = false;
let wish: { state?: number; progress?: number; until: number } | null = null;
let syncState: SyncState = 'waiting';
/** Whether the own player already has the song the queue is at. */
let hasSong: () => boolean = () => true;

export const getSyncState = () => syncState;
export const getReport = () => report;

/** The other song starts from nothing: nothing agreed yet. */
export const noteSongChange = () => {
  agreed = false;
  jumpToLearn = false;
  lastJump = 0;
  syncState = 'waiting';
};

/** Where the host is now, as far as the last report tells. */
export const hostPosition = () => {
  if (typeof report?.progress !== 'number') return null;
  if (report.state !== PLAYING) return report.progress;
  const offset = clockOffset();
  const age =
    offset !== null && typeof report.sentAt === 'number'
      ? Date.now() + offset - report.sentAt
      : Date.now() - report.arrived;
  return report.progress + (clamp(age, 0, REPORT_VALID_MS) / 1000);
};

const jump = (api: MusicPlayer, target: number, leadNow: number) => {
  lastJump = Date.now();
  jumpTarget = target + leadNow;
  jumpToLearn = leadNow > 0;
  chasing = false;
  setRate(videoElement(), 1);
  api.seekTo(jumpTarget);
};

const follow = (api: MusicPlayer) => {
  const video = videoElement();
  if (
    !report ||
    !video ||
    !hasSong() ||
    Date.now() - report.arrived > REPORT_VALID_MS
  ) {
    setRate(video, 1);
    syncState = 'waiting';
    return;
  }
  const hostState = report.state;
  const myState = api.getPlayerState();

  // --- playing or not
  if (hostState === PLAYING) {
    if (myState !== PLAYING && myState !== BUFFERING) api.playVideo();
  } else if (
    myState === PLAYING &&
    typeof hostState === 'number' &&
    hostState !== BUFFERING &&
    hostState !== UNSTARTED
  ) {
    // paused, put in place only or at the end: the guest waits for the host
    api.pauseVideo();
  }

  // --- the place in the song
  const target = hostPosition();
  if (target === null) {
    setRate(video, 1);
    syncState = 'waiting';
    return;
  }
  const synced = clockOffset() !== null && typeof report.sentAt === 'number';
  const drift = target - video.currentTime; // above zero: the guest is behind
  const apart = Math.abs(drift);
  const sinceJump = Date.now() - lastJump;
  const ready = !video.seeking && video.readyState >= 3;

  if (hostState === PLAYING) {
    if (myState !== PLAYING || !ready) {
      setRate(video, 1);
      syncState = 'catching';
      return;
    }
    // The first look after a jump tells how long it really took.
    if (jumpToLearn && sinceJump > LEARN_AFTER_MS) {
      jumpToLearn = false;
      if (apart < 1.5) lead = clamp(lead + (drift * 0.7), 0, MAX_LEAD_S);
    }
    const limit = !synced
      ? JUMP_UNSYNCED_S
      : sinceJump < JUMP_AGAIN_MS
        ? JUMP_AGAIN_S
        : JUMP_SYNCED_S;
    if (apart > limit) {
      if (sinceJump > MIN_JUMP_GAP_MS) jump(api, target, lead);
      syncState = 'catching';
      return;
    }
    if (synced) {
      if (apart > CHASE_FROM_S) chasing = true;
      else if (apart < CHASE_UNTIL_S) chasing = false;
      setRate(
        video,
        chasing
          ? 1 + (Math.sign(drift) * clamp(apart, MIN_RATE_CHANGE, MAX_RATE_CHANGE))
          : 1,
      );
    } else {
      setRate(video, 1);
    }
    syncState = !synced || apart < SYNCED_SHOWN_S ? 'synced' : 'catching';
    agreed = true;
    return;
  }

  setRate(video, 1);
  if (hostState === PAUSED && myState === PAUSED && ready) {
    if (apart > PAUSED_OFF_S) {
      if (sinceJump > MIN_JUMP_GAP_MS) jump(api, target, 0);
      syncState = 'catching';
      return;
    }
    syncState = 'synced';
    agreed = true;
  } else {
    syncState = 'waiting';
  }
};

/** Guest: a report of the host, already known to be about the own song. */
export const noteReport = (
  api: MusicPlayer | undefined,
  payload: ProgressPayload,
) => {
  if (wish) {
    // Reports from before the host has heard of the wish would undo it.
    const done =
      (wish.state === undefined || wish.state === payload.state) &&
      (wish.progress === undefined ||
        Math.abs((payload.progress ?? 0) - wish.progress) < 3);
    if (!done && Date.now() < wish.until) return;
    wish = null;
  }
  // starting again is a gap in the sound anyway: one jump more is free
  if (payload.state === PLAYING && report?.state !== PLAYING) lastJump = 0;
  report = { ...payload, arrived: Date.now() };
  if (api) follow(api);
};

export const startFollowing = (
  getApi: () => MusicPlayer | undefined,
  ownSongReady: () => boolean,
) => {
  releasePlayback();
  hasSong = ownSongReady;
  followTimer = setInterval(() => {
    const api = getApi();
    if (api && !wish) follow(api);
    else if (wish && Date.now() > wish.until) wish = null;
  }, FOLLOW_EVERY_MS);
};

/** Nothing to follow any more: normal speed again. */
export const releasePlayback = () => {
  clearInterval(followTimer);
  followTimer = undefined;
  setRate(videoElement(), 1);
  report = null;
  wish = null;
  lastJump = 0;
  chasing = false;
  noteSongChange();
};

/**
 * Guest: the own player went to another state. Returns the state the listener
 * wants for everyone, or null if this was no wish.
 */
export const wishedState = (state: number) => {
  if (!agreed || !report) return null;
  if (state !== PLAYING && state !== PAUSED) return null;
  if (state === report.state) return null;
  const video = videoElement();
  // at the end of a song the player pauses by itself
  if (video && video.duration - video.currentTime < 1.5) return null;
  report.state = state;
  report.progress = video?.currentTime ?? report.progress;
  report.sentAt = undefined;
  wish = { state, until: Date.now() + WISH_MS };
  return state;
};

/** Guest: the own player jumped. Returns the place the listener wants. */
export const wishedPosition = () => {
  const video = videoElement();
  if (!agreed || !report || !video) return null;
  const to = video.currentTime;
  if (Date.now() - lastJump < 3000 && Math.abs(to - jumpTarget) < 0.5) {
    return null;
  }
  const host = hostPosition();
  if (host === null || Math.abs(to - host) < 1) return null;
  wish = { progress: to, until: Date.now() + WISH_MS };
  return to;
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
