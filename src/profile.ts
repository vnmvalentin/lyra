/*
 * Lyra keeps its data in a folder of its own. On the very first start it
 * takes over the profile of the app it was forked from (settings, plugin
 * options, the signed-in session), so nobody has to set everything up again.
 *
 * Imported by the settings store (config/store.ts), because it has to run
 * before that store reads its file. An import at the top of the main file
 * is too late: the bundler puts the store into a chunk that is evaluated
 * before the main file's own code.
 */
import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

/** Folder names earlier versions used inside the system's app data folder. */
const FORMER_PROFILE_NAMES = ['YouTube Music'];

/** Caches and locks: rebuilt by the browser engine, not worth copying. */
const SKIPPED = new Set([
  'Cache',
  'Code Cache',
  'GPUCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'ShaderCache',
  'CacheStorage',
  'ScriptCache',
  'GPUPersistentCache',
  'blob_storage',
  'DevToolsActivePort',
  'Crashpad',
  'logs',
  'lockfile',
  'SingletonLock',
  'SingletonCookie',
  'SingletonSocket',
]);

const copyTree = (from: string, to: string) => {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    try {
      if (entry.isDirectory()) {
        copyTree(source, target);
      } else if (entry.isFile()) {
        fs.copyFileSync(source, target);
      }
    } catch (error) {
      // A file the other app holds open right now. Everything else still
      // comes over; at worst the user signs in once more.
      console.warn('[profile] not taken over:', source, error);
    }
  }
};

const adoptFormerProfile = () => {
  const current = app.getPath('userData');
  if (fs.existsSync(path.join(current, 'config.json'))) return;

  for (const name of FORMER_PROFILE_NAMES) {
    const former = path.join(app.getPath('appData'), name);
    if (former === current) return;
    if (!fs.existsSync(path.join(former, 'config.json'))) continue;

    console.log('[profile] taking over', former);
    copyTree(former, current);
    return;
  }
};

try {
  // the store is also loaded outside the main process, where there is no app
  if (process.type === 'browser') adoptFormerProfile();
} catch (error) {
  // Never keep the app from starting: it then begins with a fresh profile.
  console.error('[profile] taking over the former profile failed', error);
}
