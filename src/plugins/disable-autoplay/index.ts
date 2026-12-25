import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import type { MusicPlayer } from '@/types/music-player';
import type { VideoDataChanged } from '@/types/video-data-changed';

export type DisableAutoPlayPluginConfig = {
  enabled: boolean;
  applyOnce: boolean;
};

// Commands from outside the page (tray, shortcuts, API server) that mean
// "the user wants music now".
const PLAY_COMMANDS = [
  'peard:play',
  'peard:toggle-play',
  'peard:next-video',
  'peard:previous-video',
  'peard:set-queue-index',
];

let releasePlayGuard: (() => void) | null = null;
/** The user has started something: the start of the app is over. */
let guardLifted = false;

/**
 * Holds playback back from the very start instead of pausing after the
 * song has already been audible for a moment. `play()` is rejected the same
 * way a browser rejects blocked autoplay, which the player handles by
 * staying paused. The first click, key press or play command lifts it.
 */
const installPlayGuard = () => {
  if (releasePlayGuard) return;

  const proto = HTMLMediaElement.prototype;
  // Kept only to be put back on the prototype, never called detached.
  // oxlint-disable-next-line typescript/unbound-method
  const originalPlay = proto.play;
  const guardedPlay = () =>
    Promise.reject(
      new DOMException('Playback waits for the user', 'NotAllowedError'),
    );
  proto.play = guardedPlay;

  const release = () => {
    if (proto.play === guardedPlay) proto.play = originalPlay;
    window.removeEventListener('pointerdown', release, true);
    window.removeEventListener('keydown', release, true);
    releasePlayGuard = null;
    guardLifted = true;
  };
  window.addEventListener('pointerdown', release, true);
  window.addEventListener('keydown', release, true);
  for (const channel of PLAY_COMMANDS) {
    window.ipcRenderer.on(channel, release);
  }

  releasePlayGuard = release;
};

export default createPlugin<
  unknown,
  unknown,
  {
    config: DisableAutoPlayPluginConfig | null;
    api: MusicPlayer | null;
    eventListener: (event: CustomEvent<VideoDataChanged>) => void;
    timeUpdateListener: (e: Event) => void;
  },
  DisableAutoPlayPluginConfig
>({
  name: () => t('plugins.disable-autoplay.name'),
  description: () => t('plugins.disable-autoplay.description'),
  restartNeeded: false,
  config: {
    enabled: false,
    applyOnce: false,
  },
  menu: async ({ getConfig, setConfig }) => {
    const config = await getConfig();

    return [
      {
        label: t('plugins.disable-autoplay.menu.apply-once'),
        type: 'checkbox',
        checked: config.applyOnce,
        async click() {
          const nowConfig = await getConfig();
          setConfig({
            applyOnce: !nowConfig.applyOnce,
          });
        },
      },
    ];
  },
  renderer: {
    config: null,
    api: null,
    eventListener(event: CustomEvent<VideoDataChanged>) {
      if (this.config?.applyOnce) {
        document.removeEventListener('videodatachange', this.eventListener);
      }

      // While the guard holds playback back nothing has started, so there
      // is nothing to pause. Arming the pause anyway would stop the first
      // song the user starts on purpose after a fraction of a second.
      if (releasePlayGuard) return;
      // "Only at the start" has done its part once the user picks a song.
      if (this.config?.applyOnce && guardLifted) return;

      if (event.detail.name === 'dataloaded') {
        this.api?.pauseVideo();
        document
          .querySelector<HTMLVideoElement>('video')
          ?.addEventListener('timeupdate', this.timeUpdateListener, {
            once: true,
          });
      }
    },
    timeUpdateListener(e: Event) {
      if (e.target instanceof HTMLVideoElement) {
        e.target.pause();
      }
    },
    async start({ getConfig }) {
      // Only while nothing has been played yet. Whether the player element
      // already exists says nothing: at app start it sometimes does before
      // this runs. When the plugin is switched on later, a song has played
      // and must not be cut off.
      const video = document.querySelector<HTMLVideoElement>('video');
      if (!video || (video.paused && video.played.length === 0)) {
        installPlayGuard();
      }
      this.config = await getConfig();
    },
    onPlayerApiReady(api) {
      this.api = api;

      document.addEventListener('videodatachange', this.eventListener);
    },
    stop() {
      releasePlayGuard?.();
      document.removeEventListener('videodatachange', this.eventListener);
    },
    onConfigChange(newConfig) {
      this.config = newConfig;
    },
  },
});
