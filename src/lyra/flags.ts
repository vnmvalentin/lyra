/*
 * YouTube Music is trying out another player bar: some visits get an element
 * of a different kind in its place (ytmusic-miniplayer). Everything here that
 * works on the bar (its look, next / volume / shuffle of the interface, the
 * plugins) needs the known one. Both come with the same program and are
 * chosen by switches in the settings of the page; these are kept off.
 *
 * Has to be loaded before the scripts of the page: renderer.ts is run ahead
 * of them, and the settings are read when the page's own program starts.
 */
const OFF = [
  'music_web_enable_wiz_miniplayer',
  'music_web_enable_contained_content_layout',
];

type Flags = Record<string, unknown>;
type Config = {
  set?: (...args: unknown[]) => void;
  get?: (key: string) => unknown;
};

const switchOff = (flags: unknown) => {
  if (!flags || typeof flags !== 'object') return;
  for (const name of OFF) {
    if ((flags as Flags)[name]) (flags as Flags)[name] = false;
  }
};

export const keepKnownPlayerBar = () => {
  if (location.hostname !== 'music.youtube.com') return;
  let config: Config | undefined;
  try {
    Object.defineProperty(window, 'ytcfg', {
      configurable: true,
      get: () => config,
      set: (value: Config) => {
        config = value;
        const original = value?.set;
        if (typeof original !== 'function') return;
        value.set = (...args: unknown[]) => {
          original.apply(value, args);
          switchOff(value.get?.('EXPERIMENT_FLAGS'));
        };
      },
    });
  } catch (error) {
    // already defined for good: the page then decides on its own
    console.warn('[lyra] player bar switches', error);
  }
};
