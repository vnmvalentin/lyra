import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import {
  defaultPresets,
  presetConfigs,
  type Preset,
  type FilterConfig,
} from './presets';

import type { MenuTemplate } from '@/menu';
import type { MenuContext } from '@/types/contexts';

export type EqualizerPluginConfig = {
  enabled: boolean;
  filters: FilterConfig[];
  presets: { [preset in Preset]: boolean };
};

let appliedFilters: BiquadFilterNode[] = [];
// Audio nodes of the player, known after the first 'peard:audio-can-play'
let audio: Compressor | null = null;
// True while we have taken away the direct source -> destination connection
let directPathRemoved = false;
let currentConfig: EqualizerPluginConfig | null = null;

const removeFilters = () => {
  if (!audio) {
    appliedFilters = [];
    return;
  }

  const { audioSource, audioContext } = audio;

  // Restore the direct path first so there is no gap in the sound
  if (directPathRemoved) {
    audioSource.connect(audioContext.destination);
    directPathRemoved = false;
  }

  if (appliedFilters.length > 0) {
    try {
      audioSource.disconnect(appliedFilters[0]);
    } catch {
      // was not connected
    }
    appliedFilters.forEach((filter) => filter.disconnect());
    appliedFilters = [];
  }
};

const applyFilters = () => {
  removeFilters();
  if (!audio || !currentConfig) return;

  const { audioSource, audioContext } = audio;
  const config = currentConfig;

  const filtersToApply = (config.filters ?? []).concat(
    defaultPresets
      .filter((preset) => config.presets?.[preset])
      .map((preset) => presetConfigs[preset]),
  );
  if (filtersToApply.length === 0) return;

  const filters = filtersToApply.map((filter) => {
    const biquadFilter = audioContext.createBiquadFilter();
    biquadFilter.type = filter.type;
    biquadFilter.frequency.value = filter.frequency; // filter frequency in Hz
    biquadFilter.Q.value = filter.Q;
    biquadFilter.gain.value = filter.gain; // filter gain in dB

    return biquadFilter;
  });

  // One chain: source -> filter 1 -> ... -> filter n -> destination
  audioSource.connect(filters[0]);
  filters.forEach((filter, index) => {
    filter.connect(filters[index + 1] ?? audioContext.destination);
  });
  appliedFilters = filters;

  // The app connects the source straight to the destination. Left in place,
  // the unfiltered sound is mixed with the filtered one.
  try {
    audioSource.disconnect(audioContext.destination);
    directPathRemoved = true;
  } catch {
    // No direct connection (another plugin, e.g. the audio compressor, has
    // already replaced it) - then it is not ours to restore either.
  }
};

const audioCanPlayHandler = ({ detail }: CustomEvent<Compressor>) => {
  // The event fires for every song with the same nodes; wire them only once
  if (audio?.audioSource === detail.audioSource && appliedFilters.length > 0) {
    return;
  }

  audio = detail;
  applyFilters();
};

export default createPlugin({
  name: () => t('plugins.equalizer.name'),
  description: () => t('plugins.equalizer.description'),
  restartNeeded: false,
  addedVersion: '3.7.X',
  config: {
    enabled: false,
    filters: [],
    presets: { 'bass-booster': false },
  } as EqualizerPluginConfig,
  menu: async ({
    getConfig,
    setConfig,
  }: MenuContext<EqualizerPluginConfig>): Promise<MenuTemplate> => {
    const config = await getConfig();

    return [
      {
        label: t('plugins.equalizer.menu.presets.label'),
        type: 'submenu',
        submenu: defaultPresets.map((preset) => ({
          label: t(`plugins.equalizer.menu.presets.list.${preset}`),
          // Presets are switched on and off independently. A radio item
          // cannot be unchecked again, so the menu and the config drifted
          // apart after the second click.
          type: 'checkbox',
          checked: config.presets[preset],
          async click(item: Electron.MenuItem) {
            // Read the config again: the one from above is as old as the menu
            const nowConfig = await getConfig();
            setConfig({
              presets: { ...nowConfig.presets, [preset]: item.checked },
            });
          },
        })),
      },
    ];
  },
  renderer: {
    async start({ getConfig }) {
      currentConfig = await getConfig();

      document.addEventListener('peard:audio-can-play', audioCanPlayHandler, {
        passive: true,
      });

      // Re-enabled at runtime: the nodes are already known
      applyFilters();
    },
    onConfigChange(newConfig) {
      currentConfig = newConfig;
      applyFilters();
    },
    stop() {
      document.removeEventListener('peard:audio-can-play', audioCanPlayHandler);
      removeFilters();
    },
  },
});
