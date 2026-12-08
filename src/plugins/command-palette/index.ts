import {
  type BrowserWindow,
  Menu,
  type MenuItem,
  type WebContents,
} from 'electron';

import { t } from '@/i18n';
import { createPlugin } from '@/utils';

import { closePalette, togglePalette, type MenuEntry } from './palette';
import style from './style.css?inline';

export type CommandPaletteConfig = {
  enabled: boolean;
};

const RUNNABLE = new Set(['normal', 'checkbox', 'radio']);

/** Every entry of the application menu that can be run, with its path. */
const flatten = (): MenuEntry[] => {
  const entries: MenuEntry[] = [];
  const walk = (items: MenuItem[], trail: string[]) => {
    for (const item of items) {
      if (!item.visible || !item.enabled || !item.label) continue;
      const label = item.label.replaceAll('&', '');
      if (item.submenu) {
        walk(item.submenu.items, [...trail, label]);
      } else if (RUNNABLE.has(item.type)) {
        entries.push({
          id: item.commandId,
          label,
          path: trail,
          checked: item.type === 'normal' ? undefined : item.checked,
        });
      }
    }
  };
  walk(Menu.getApplicationMenu()?.items ?? [], []);
  return entries;
};

const find = (commandId: number): MenuItem | null => {
  const stack = [...(Menu.getApplicationMenu()?.items ?? [])];
  while (stack.length > 0) {
    const item = stack.shift();
    if (!item) continue;
    if (item.submenu) stack.push(...item.submenu.items);
    else if (item.commandId === commandId) return item;
  }
  return null;
};

let onKey: ((event: KeyboardEvent) => void) | undefined;

export default createPlugin({
  name: () => t('plugins.command-palette.name'),
  description: () => t('plugins.command-palette.description'),
  restartNeeded: false,
  config: {
    enabled: true,
  } as CommandPaletteConfig,
  stylesheets: [style],
  backend: {
    start({ ipc, window }) {
      ipc.removeHandler('command-palette:menu');
      ipc.removeHandler('command-palette:run');
      ipc.handle('command-palette:menu', () => flatten());
      ipc.handle('command-palette:run', (commandId: number) => {
        const item = find(Number(commandId));
        if (!item || !item.enabled) return false;
        const contents: WebContents = window.webContents;
        (
          item.click as (
            event: unknown,
            window: BrowserWindow | null,
            contents: WebContents,
          ) => void
        )(undefined, window, contents);
        return true;
      });
    },
    stop({ ipc }) {
      ipc.removeHandler('command-palette:menu');
      ipc.removeHandler('command-palette:run');
    },
  },
  renderer: {
    start({ ipc }) {
      const source = {
        menu: () => ipc.invoke('command-palette:menu') as Promise<unknown>,
        run: (id: number) =>
          ipc.invoke('command-palette:run', id) as Promise<unknown>,
      };
      onKey = (event) => {
        if (
          event.key.toLowerCase() === 'k' &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          togglePalette(source);
        }
      };
      window.addEventListener('keydown', onKey, true);
    },
    stop() {
      if (onKey) window.removeEventListener('keydown', onKey, true);
      onKey = undefined;
      closePalette();
    },
  },
});
