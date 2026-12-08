/*
 * Writes the Lyra keys into the plugin folder of the Stream Deck software and
 * takes them out again. Runs in the main process only.
 */
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import icon256 from '@assets/generated/icons/png/256x256.png?asset';
import icon512 from '@assets/generated/icons/png/512x512.png?asset';
import { app } from 'electron';

import { DECK_FOLDER, deckFiles } from './deck/files';
import inspectorHtml from './deck/inspector.html?raw';
import pluginJs from './deck/plugin.js?raw';

/** Where the Stream Deck software keeps its plugins; null where it has none. */
export const deckPluginsDir = (): string | null => {
  if (process.platform === 'win32') {
    return join(app.getPath('appData'), 'Elgato', 'StreamDeck', 'Plugins');
  }
  if (process.platform === 'darwin') {
    return join(app.getPath('appData'), 'com.elgato.StreamDeck', 'Plugins');
  }
  return null;
};

export type DeckStatus = 'no-deck' | 'not-installed' | 'installed';

export const deckStatus = (): DeckStatus => {
  const dir = deckPluginsDir();
  if (!dir || !existsSync(dir)) return 'no-deck';
  return existsSync(join(dir, DECK_FOLDER, 'manifest.json'))
    ? 'installed'
    : 'not-installed';
};

/** Writes or refreshes the plugin folder. Throws when it cannot be written. */
export const installDeck = () => {
  const dir = deckPluginsDir();
  if (!dir || !existsSync(dir)) throw new Error('Stream Deck not found');
  const target = join(dir, DECK_FOLDER);

  const files = deckFiles(app.getVersion(), pluginJs, inspectorHtml);
  for (const [path, content] of Object.entries(files)) {
    const file = join(target, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, 'utf8');
  }
  copyFileSync(icon256, join(target, 'images', 'plugin.png'));
  copyFileSync(icon512, join(target, 'images', 'plugin@2x.png'));
};

/** Removes the folder Lyra wrote, nothing else. */
export const removeDeck = () => {
  const dir = deckPluginsDir();
  if (!dir) return;
  rmSync(join(dir, DECK_FOLDER), { recursive: true, force: true });
};
