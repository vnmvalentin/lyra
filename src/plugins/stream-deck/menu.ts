import { dialog } from 'electron';

import * as config from '@/config';
import { t } from '@/i18n';

import { deckStatus, installDeck, removeDeck } from './install';

import type { StreamDeckConfig } from './index';
import type { MenuTemplate } from '@/menu';
import type { MenuContext } from '@/types/contexts';

export const onMenu = ({
  window,
  refresh,
}: MenuContext<StreamDeckConfig>): MenuTemplate => {
  const status = deckStatus();

  const say = (message: string, detail?: string, type: 'info' | 'error' = 'info') =>
    dialog.showMessageBox(window, {
      type,
      title: t('plugins.stream-deck.name'),
      message,
      detail,
      buttons: ['OK'],
    });

  const install = async () => {
    try {
      installDeck();
    } catch (error) {
      await say(
        t('plugins.stream-deck.dialog.failed'),
        error instanceof Error ? error.message : String(error),
        'error',
      );
      return;
    }
    // The keys talk to Lyra through the API server; without it they do nothing.
    if (!(await config.plugins.isEnabled('api-server'))) {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        title: t('plugins.stream-deck.name'),
        message: t('plugins.stream-deck.dialog.api-off'),
        buttons: [
          t('plugins.stream-deck.dialog.api-enable'),
          t('plugins.stream-deck.dialog.api-later'),
        ],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) config.plugins.enable('api-server');
    }
    await say(
      t('plugins.stream-deck.dialog.installed'),
      t('plugins.stream-deck.dialog.installed-detail'),
    );
    await refresh();
  };

  const remove = async () => {
    try {
      removeDeck();
      await say(
        t('plugins.stream-deck.dialog.removed'),
        t('plugins.stream-deck.dialog.removed-detail'),
      );
    } catch (error) {
      // while the Stream Deck software runs it keeps the files open
      await say(
        t('plugins.stream-deck.dialog.remove-failed'),
        error instanceof Error ? error.message : String(error),
        'error',
      );
    }
    await refresh();
  };

  if (status === 'no-deck') {
    return [{ label: t('plugins.stream-deck.menu.no-deck'), enabled: false }];
  }
  if (status === 'not-installed') {
    return [
      { label: t('plugins.stream-deck.menu.not-installed'), enabled: false },
      { label: t('plugins.stream-deck.menu.install'), click: install },
    ];
  }
  return [
    { label: t('plugins.stream-deck.menu.installed'), enabled: false },
    { label: t('plugins.stream-deck.menu.reinstall'), click: install },
    { label: t('plugins.stream-deck.menu.remove'), click: remove },
  ];
};
