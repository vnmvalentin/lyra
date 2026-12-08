import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { injectRm3 } from './scripts/rm3';

export default createPlugin({
  name: () => t('plugins.performance-improvement.name'),
  description: () => t('plugins.performance-improvement.description'),
  restartNeeded: true,
  addedVersion: '3.9.X',
  config: {
    enabled: true,
  },
  renderer() {
    injectRm3();
    // The "CPU tamer" script is left out on purpose. It keeps a 1 ms
    // animation running for ever to drive the timers of the page; every
    // tick makes the browser prepare a whole new frame. Measured in Lyra at
    // rest: about 85 % of the main thread with it, about 5 % without.
  },
});
