import { app } from 'electron';

import {
  getCurrentSongInfo,
  registerCallback,
  SongInfoEvent,
} from '@/providers/song-info';
import { createBackend } from '@/utils';

import { TIME_UPDATE_DEBOUNCE_MS } from './constants';
import { DiscordService } from './discord-service';

import type { DiscordPluginConfig } from './index';

export let discordService = null as DiscordService | null;

// start() runs again every time the plugin is enabled at runtime, but the
// listeners below cannot be removed again, so they are registered only once.
let listenersRegistered = false;
// False while the plugin is disabled
let running = false;

export const backend = createBackend<
  {
    config?: DiscordPluginConfig;
    lastTimeUpdateSent: number;
  },
  DiscordPluginConfig
>({
  lastTimeUpdateSent: 0,

  async start(ctx) {
    // Get initial configuration from the context
    const config = await ctx.getConfig();
    if (discordService) {
      // Enabled again: keep the service (the menu holds on to it) and give
      // it the current config, which also undoes the "no auto-reconnect"
      // that disconnect() left behind.
      discordService.onConfigChange(config);
    } else {
      discordService = new DiscordService(ctx.window, config);
    }
    running = true;

    if (!listenersRegistered) {
      listenersRegistered = true;

      registerCallback((songInfo, event) => {
        if (!running || !discordService?.isConnected()) return;

        if (event !== SongInfoEvent.TimeChanged) {
          discordService?.updateActivity(songInfo);
          this.lastTimeUpdateSent = Date.now();
        } else {
          const now = Date.now();
          if (now - this.lastTimeUpdateSent > TIME_UPDATE_DEBOUNCE_MS) {
            discordService?.updateActivity(songInfo);
            this.lastTimeUpdateSent = now; // Record the time of this debounced update
          }
        }
      });

      ctx.ipc.on('peard:player-api-loaded', () => {
        if (!running) return;
        ctx.ipc.send('peard:setup-time-changed-listener');
      });

      app.on('before-quit', () => {
        discordService?.cleanup();
      });
    }

    if (config.enabled) {
      if (ctx.window.webContents.getURL()) {
        // The page is already loaded, so the plugin was enabled at runtime:
        // 'ready-to-show' and 'peard:player-api-loaded' fired long ago and
        // will not come again. Connect right away and show the song that is
        // playing now instead of waiting for the next one.
        ctx.ipc.send('peard:setup-time-changed-listener');

        const currentSongInfo = getCurrentSongInfo();
        if (currentSongInfo) {
          // Picked up by the service as soon as Discord reports 'ready'
          discordService.lastSongInfo = { ...currentSongInfo };
        }
        discordService.connect(!config.autoReconnect);
      } else {
        ctx.window.once('ready-to-show', () => {
          if (!running) return;
          discordService?.connect(!config.autoReconnect);
        });
      }
    }
  },

  stop() {
    running = false;
    // Closing the connection also removes the activity in Discord
    discordService?.disconnect();
  },

  onConfigChange(newConfig) {
    discordService?.onConfigChange(newConfig);

    const currentlyConnected = discordService?.isConnected() ?? false;
    if (newConfig.enabled && !currentlyConnected) {
      discordService?.connect(!newConfig.autoReconnect);
    } else if (!newConfig.enabled && currentlyConnected) {
      discordService?.disconnect();
    }
  },
});
