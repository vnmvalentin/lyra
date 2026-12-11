import { app } from 'electron';

import { t } from '@/i18n';
import { registerCallback } from '@/providers/song-info';
import { createPlugin } from '@/utils';

import { add, flush, load, remember, summarize, type Addition } from './store';
import style from './style.css?inline';
import { closeView, mountButton, openView, unmountButton } from './view';

import type { MusicPlayer } from '@/types/music-player';

export type ListeningStatsConfig = {
  enabled: boolean;
};

/** A playback counts as one play after this much of the song was heard. */
const PLAY_AFTER_SECONDS = 30;
const REPORT_EVERY_MS = 15_000;

// main process: whether the history is being written (the song callback
// cannot be taken back once registered)
let recording = false;
let callbackRegistered = false;

// renderer
let reportTimer: ReturnType<typeof setInterval> | undefined;
let detach: (() => void) | undefined;

export default createPlugin({
  name: () => t('plugins.listening-stats.name'),
  description: () => t('plugins.listening-stats.description'),
  restartNeeded: false,
  config: {
    enabled: true,
  } as ListeningStatsConfig,
  stylesheets: [style],
  menu: ({ window }) => [
    {
      label: t('plugins.listening-stats.menu.open'),
      click() {
        window.webContents.send('listening-stats:open');
      },
    },
  ],
  backend: {
    start({ ipc }) {
      load();
      recording = true;

      if (!callbackRegistered) {
        callbackRegistered = true;
        registerCallback((info) => {
          if (!recording || !info.videoId) return;
          remember(info.videoId, {
            title: info.title,
            artist: info.artist,
            album: info.album ?? undefined,
            cover: info.imageSrc ?? undefined,
          });
        });
        app.on('before-quit', flush);
      }

      ipc.removeHandler('listening-stats:add');
      ipc.removeHandler('listening-stats:get');
      ipc.handle('listening-stats:add', (addition: Addition) => {
        if (recording) add(addition);
      });
      ipc.handle('listening-stats:get', (rangeDays: number) =>
        summarize(Number.isFinite(rangeDays) && rangeDays > 0 ? rangeDays : 0),
      );
    },
    stop() {
      recording = false;
      flush();
    },
  },
  renderer: {
    start({ ipc }) {
      const load = (rangeDays: number) =>
        ipc.invoke('listening-stats:get', rangeDays);
      const open = () => openView(load);

      mountButton(open);
      ipc.on('listening-stats:open', open);
      // other plugins (command palette) open the page with this event
      document.addEventListener('lyra:open-stats', open);
      const previous = detach;
      detach = () => {
        previous?.();
        document.removeEventListener('lyra:open-stats', open);
        ipc.removeAllListeners('listening-stats:open');
      };
    },
    onPlayerApiReady(api: MusicPlayer, { ipc }) {
      let currentId = '';
      // where the song was and when, at the last look
      let lastTime = 0;
      let lastClock = 0;
      let pending = 0;
      let heard = 0;
      let counted = false;
      let playPending = false;
      // the title of the song the pending time belongs to
      let currentTitle: string | undefined;
      let currentArtist: string | undefined;

      const report = () => {
        if (!currentId || (pending < 1 && !playPending)) return;
        ipc
          .invoke('listening-stats:add', {
            videoId: currentId,
            seconds: Math.round(pending * 10) / 10,
            play: playPending,
            title: currentTitle,
            artist: currentArtist,
          })
          .catch(() => undefined);
        pending = 0;
        playPending = false;
      };

      /** The video of the player; the page may swap the element. */
      const playerVideo = (event: Event) => {
        const target = event.target;
        return target instanceof HTMLVideoElement &&
          target.closest('#movie_player')
          ? target
          : null;
      };

      const onTime = (event: Event) => {
        const video = playerVideo(event);
        if (!video) return;
        const details = api.getVideoData();
        const id = details?.video_id ?? '';
        const time = video.currentTime;
        const clock = performance.now();
        if (id !== currentId) {
          report();
          currentId = id;
          currentTitle = details?.title;
          currentArtist = details?.author;
          heard = 0;
          counted = false;
          lastTime = time;
          lastClock = clock;
          return;
        }
        // right after the change the page may not know the title yet
        currentTitle ||= details?.title;
        currentArtist ||= details?.author;

        // Only time that really played: a jump on the timeline is not
        // listening, neither is the song starting over. In a hidden window
        // the page reports the time less often, so a step may be longer
        // than usual; it may not be longer than the time that went by.
        const delta = time - lastTime;
        const passed = ((clock - lastClock) / 1000) * (video.playbackRate || 1);
        lastTime = time;
        lastClock = clock;
        if (delta <= 0 || delta > passed + 1.5 || video.paused) return;

        pending += delta;
        heard += delta;
        const half = Number.isFinite(video.duration) ? video.duration / 2 : 0;
        if (
          !counted &&
          (heard >= PLAY_AFTER_SECONDS || (half > 0 && heard >= half))
        ) {
          counted = true;
          playPending = true;
        }
      };
      // a jump on the timeline starts the measuring anew
      const onSeeking = (event: Event) => {
        const video = playerVideo(event);
        if (!video) return;
        lastTime = video.currentTime;
        lastClock = performance.now();
      };
      // a song on repeat starts over without a new id
      const onEnded = (event: Event) => {
        if (!playerVideo(event)) return;
        report();
        heard = 0;
        counted = false;
      };
      const onPause = (event: Event) => {
        if (playerVideo(event)) report();
      };
      // timers run seldom in a hidden window: what was heard goes out before
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') report();
      };

      // Media events do not bubble; caught on their way down instead, so a
      // video element the page puts in place of the first one counts too.
      document.addEventListener('timeupdate', onTime, true);
      document.addEventListener('seeking', onSeeking, true);
      document.addEventListener('ended', onEnded, true);
      document.addEventListener('pause', onPause, true);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', report);
      reportTimer = setInterval(report, REPORT_EVERY_MS);

      const previous = detach;
      detach = () => {
        previous?.();
        report();
        clearInterval(reportTimer);
        document.removeEventListener('timeupdate', onTime, true);
        document.removeEventListener('seeking', onSeeking, true);
        document.removeEventListener('ended', onEnded, true);
        document.removeEventListener('pause', onPause, true);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pagehide', report);
      };
    },
    stop() {
      detach?.();
      detach = undefined;
      closeView();
      unmountButton();
    },
  },
});
