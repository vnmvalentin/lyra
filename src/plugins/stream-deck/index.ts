import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { deckStatus, installDeck } from './install';
import { onMenu } from './menu';

export type StreamDeckConfig = {
  enabled: boolean;
};

const defaultConfig: StreamDeckConfig = { enabled: false };

export default createPlugin({
  name: () => t('plugins.stream-deck.name'),
  description: () => t('plugins.stream-deck.description'),
  restartNeeded: false,
  config: defaultConfig,
  menu: onMenu,
  backend: {
    start() {
      // A newer Lyra brings newer keys: refresh a folder that is already there.
      // Nothing is written before the user has chosen "set up" in the menu.
      if (deckStatus() !== 'installed') return;
      try {
        installDeck();
      } catch (error) {
        console.warn('[stream-deck] could not refresh the keys', error);
      }
    },
  },
});
