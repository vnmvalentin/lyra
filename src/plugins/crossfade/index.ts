import prompt from 'custom-electron-prompt';
import { Howl } from 'howler';
import { Innertube } from '\u0079\u006f\u0075\u0074\u0075\u0062\u0065i.js';

import { t } from '@/i18n';
import { getNetFetchAsFetch } from '@/plugins/utils/main';
import promptOptions from '@/providers/prompt-options';
import { createPlugin } from '@/utils';

import { VolumeFader } from './fader';

import type { RendererContext } from '@/types/contexts';
import type { BrowserWindow } from 'electron';

export type CrossfadePluginConfig = {
  enabled: boolean;
  fadeInDuration: number;
  fadeOutDuration: number;
  secondsBeforeEnd: number;
  fadeScaling: 'linear' | 'logarithmic' | number;
};

// VolumeFader throws on a duration that is not a positive number, and the
// options prompt allows 0 ("no fade"). Use the shortest possible fade then.
const toFadeDuration = (duration?: number) =>
  typeof duration === 'number' && Number.isFinite(duration)
    ? Math.max(1, duration)
    : undefined;

export default createPlugin<
  unknown,
  unknown,
  {
    config?: CrossfadePluginConfig;
    ipc?: RendererContext<CrossfadePluginConfig>['ipc'];
    // Removes everything onPlayerApiReady() added (listeners, Howler audio)
    cleanup?: () => void;
  },
  CrossfadePluginConfig
>({
  name: () => t('plugins.crossfade.name'),
  description: () => t('plugins.crossfade.description'),
  restartNeeded: true,
  config: {
    enabled: false,
    /**
     * The duration of the fade in and fade out in milliseconds.
     *
     * @default 1500ms
     */
    fadeInDuration: 1500,
    /**
     * The duration of the fade in and fade out in milliseconds.
     *
     * @default 5000ms
     */
    fadeOutDuration: 5000,
    /**
     * The duration of the fade in and fade out in seconds.
     *
     * @default 10s
     */
    secondsBeforeEnd: 10,
    /**
     * The scaling algorithm to use for the fade.
     * (or a positive number in dB)
     *
     * @default 'linear'
     */
    fadeScaling: 'linear',
  },
  menu({ window, getConfig, setConfig }) {
    const promptCrossfadeValues = async (
      win: BrowserWindow,
      options: CrossfadePluginConfig,
    ): Promise<Omit<CrossfadePluginConfig, 'enabled'> | undefined> => {
      const res = await prompt(
        {
          title: t('plugins.crossfade.prompt.options'),
          type: 'multiInput',
          multiInputOptions: [
            {
              label: t(
                'plugins.crossfade.prompt.options.multi-input.fade-in-duration',
              ),
              value: options.fadeInDuration,
              inputAttrs: {
                type: 'number',
                required: true,
                min: '0',
                step: '100',
              },
            },
            {
              label: t(
                'plugins.crossfade.prompt.options.multi-input.fade-out-duration',
              ),
              value: options.fadeOutDuration,
              inputAttrs: {
                type: 'number',
                required: true,
                min: '0',
                step: '100',
              },
            },
            {
              label: t(
                'plugins.crossfade.prompt.options.multi-input.seconds-before-end',
              ),
              value: options.secondsBeforeEnd,
              inputAttrs: {
                type: 'number',
                required: true,
                min: '0',
              },
            },
            {
              label: t(
                'plugins.crossfade.prompt.options.multi-input.fade-scaling.label',
              ),
              selectOptions: {
                linear: t(
                  'plugins.crossfade.prompt.options.multi-input.fade-scaling.linear',
                ),
                logarithmic: t(
                  'plugins.crossfade.prompt.options.multi-input.fade-scaling.logarithmic',
                ),
              },
              value: options.fadeScaling,
            },
          ],
          resizable: true,
          height: 360,
          ...promptOptions(),
        },
        win,
      ).catch(console.error);

      if (!res) {
        return undefined;
      }

      let fadeScaling: 'linear' | 'logarithmic' | number;
      if (res[3] === 'linear' || res[3] === 'logarithmic') {
        fadeScaling = res[3];
      } else if (isFinite(Number(res[3]))) {
        fadeScaling = Number(res[3]);
      } else {
        fadeScaling = options.fadeScaling;
      }

      return {
        fadeInDuration: Number(res[0]),
        fadeOutDuration: Number(res[1]),
        secondsBeforeEnd: Number(res[2]),
        fadeScaling,
      };
    };

    return [
      {
        label: t('plugins.crossfade.menu.advanced'),
        async click() {
          const newOptions = await promptCrossfadeValues(
            window,
            await getConfig(),
          );
          if (newOptions) {
            setConfig(newOptions);
          }
        },
      },
    ];
  },

  async backend({ ipc }) {
    const yt = await Innertube.create({
      fetch: getNetFetchAsFetch(),
    });

    ipc.handle('audio-url', async (videoID: string) => {
      const info = await yt.getBasicInfo(videoID);
      return info.streaming_data?.formats[0].decipher(yt.session.player);
    });
  },

  renderer: {
    async start({ ipc, getConfig }) {
      this.config = await getConfig();
      this.ipc = ipc;
    },
    onConfigChange(newConfig) {
      this.config = newConfig;
    },
    stop() {
      this.cleanup?.();
      this.cleanup = undefined;
    },
    onPlayerApiReady() {
      // Called again when the plugin is re-enabled at runtime
      this.cleanup?.();

      let transitionAudio: Howl | undefined; // Howler audio used to fade out the current music
      let firstVideo = true;
      let waitForTransition: Promise<unknown>;
      let stopped = false;

      // Listeners that live as long as the plugin / as long as one song
      const pluginListeners = new AbortController();
      let songListeners: AbortController | undefined;

      const getStreamURL = async (videoID: string): Promise<string> =>
        this.ipc?.invoke('audio-url', videoID) as Promise<string>;

      const getVideoIDFromURL = (url: string) =>
        new URLSearchParams(url.split('?')?.at(-1)).get('v');

      const isReadyToCrossfade = () =>
        !!transitionAudio && transitionAudio.state() === 'loaded';

      const watchVideoIDChanges = (cb: (id: string) => void) => {
        window.navigation.addEventListener(
          'navigate',
          (event) => {
            const currentVideoID = getVideoIDFromURL(
              (event.currentTarget as Navigation).currentEntry?.url ?? '',
            );
            const nextVideoID = getVideoIDFromURL(event.destination.url ?? '');

            if (
              nextVideoID &&
              currentVideoID &&
              (firstVideo || nextVideoID !== currentVideoID)
            ) {
              if (isReadyToCrossfade()) {
                crossfade(() => {
                  cb(nextVideoID);
                });
              } else {
                cb(nextVideoID);
                firstVideo = false;
              }
            }
          },
          { signal: pluginListeners.signal },
        );
      };

      const createAudioForCrossfade = (url: string) => {
        if (transitionAudio) {
          transitionAudio.unload();
        }

        const audio = new Howl({
          src: url,
          html5: true,
          volume: 0,
        });
        transitionAudio = audio;
        syncVideoWithTransitionAudio(audio);
      };

      const syncVideoWithTransitionAudio = (audio: Howl) => {
        const video = document.querySelector('video')!;

        // The video element is reused for every song: without removing the
        // listeners of the previous song they pile up, and several faders
        // end up fighting over the volume.
        songListeners?.abort();
        songListeners = new AbortController();
        const { signal } = songListeners;

        const videoFader = new VolumeFader(video, {
          fadeScaling: this.config?.fadeScaling,
          fadeDuration: toFadeDuration(this.config?.fadeInDuration),
        });

        audio.play();
        audio.seek(video.currentTime);

        video.addEventListener(
          'seeking',
          () => {
            audio.seek(video.currentTime);
          },
          { signal },
        );

        video.addEventListener(
          'pause',
          () => {
            audio.pause();
          },
          { signal },
        );

        video.addEventListener(
          'play',
          () => {
            audio.play();
            audio.seek(video.currentTime);

            // Fade in
            const videoVolume = video.volume;
            video.volume = 0;
            videoFader.fadeTo(videoVolume);
          },
          { signal },
        );

        // Exit just before the end for the transition
        const transitionBeforeEnd = () => {
          // Listening together as a guest: the host goes on to the next song.
          if (document.documentElement.dataset.lyraSession === 'guest') return;

          const { duration } = video;
          const secondsBeforeEnd = this.config?.secondsBeforeEnd ?? 0;

          // The duration is NaN (or 0) until the metadata is known and
          // Infinity for live streams; a song shorter than the lead time
          // would be skipped the moment it starts.
          if (!Number.isFinite(duration) || duration <= secondsBeforeEnd) {
            return;
          }

          if (
            video.currentTime >= duration - secondsBeforeEnd &&
            isReadyToCrossfade()
          ) {
            video.removeEventListener('timeupdate', transitionBeforeEnd);

            // Go to next video - XXX: does not support "repeat 1" mode
            document.querySelector<HTMLButtonElement>('.next-button')?.click();
          }
        };

        video.addEventListener('timeupdate', transitionBeforeEnd, { signal });
      };

      const crossfade = (cb: () => void) => {
        if (!transitionAudio || !isReadyToCrossfade()) {
          cb();
          return;
        }

        const video = document.querySelector('video')!;

        // Created before waitForTransition is replaced: if this throws, the
        // next song must not wait for a transition that never ends.
        const fader = new VolumeFader(transitionAudio._sounds[0]._node, {
          initialVolume: video.volume,
          fadeScaling: this.config?.fadeScaling,
          fadeDuration: toFadeDuration(this.config?.fadeOutDuration),
        });

        let resolveTransition: () => void;
        waitForTransition = new Promise<void>((resolve) => {
          resolveTransition = resolve;
        });

        // Fade out the music
        video.volume = 0;
        fader.fadeOut(() => {
          resolveTransition();
          cb();
        });
      };

      watchVideoIDChanges(async (videoID) => {
        await waitForTransition;
        const url = await getStreamURL(videoID);
        if (!url || stopped) {
          return;
        }

        createAudioForCrossfade(url);
      });

      this.cleanup = () => {
        stopped = true;
        pluginListeners.abort();
        songListeners?.abort();
        transitionAudio?.unload();
        transitionAudio = undefined;
      };
    },
  },
});
