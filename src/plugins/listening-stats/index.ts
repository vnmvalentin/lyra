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
      const video = document.querySelector('video');
      if (!video) return;

      let currentId = '';
      let lastTime = 0;
      let pending = 0;
      let heard = 0;
      let counted = false;
      let playPending = false;

      const report = () => {
        if (!currentId || (pending < 1 && !playPending)) return;
        const details = api.getVideoData();
        ipc
          .invoke('listening-stats:add', {
            videoId: currentId,
            seconds: Math.round(pending * 10) / 10,
            play: playPending,
            title: details?.title,
            artist: details?.author,
          })
          .catch(() => undefined);
        pending = 0;
        playPending = false;
      };

      const onTime = () => {
        const id = api.getVideoData()?.video_id ?? '';
        const time = video.currentTime;
        if (id !== currentId) {
          report();
          currentId = id;
          heard = 0;
          counted = false;
          lastTime = time;
          return;
        }

        // Only time that really played: a jump on the timeline is not
        // listening, neither is the song starting over.
        const delta = time - lastTime;
        lastTime = time;
        if (delta <= 0 || delta > 2 || video.paused) return;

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
      // a song on repeat starts over without a new id
      const onEnded = () => {
        heard = 0;
        counted = false;
      };

      video.addEventListener('timeupdate', onTime);
      video.addEventListener('ended', onEnded);
      window.addEventListener('pagehide', report);
      reportTimer = setInterval(report, REPORT_EVERY_MS);

      const previous = detach;
      detach = () => {
        previous?.();
        report();
        clearInterval(reportTimer);
        video.removeEventListener('timeupdate', onTime);
        video.removeEventListener('ended', onEnded);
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
