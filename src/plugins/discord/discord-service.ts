import { Client as DiscordClient } from '@xhayper/discord-rpc';
import { ActivityType } from 'discord-api-types/v10';
import is from 'electron-is';

import { t } from '@/i18n';
import {
  getCurrentSongInfo,
  SongInfoEvent,
  type SongInfo,
} from '@/providers/song-info';
import { LoggerPrefix } from '@/utils';

import {
  clientId,
  MIN_UPDATE_GAP_MS,
  PAUSE_DELAY_MS,
  SEEK_TOLERANCE_S,
  TimerKey,
} from './constants';
import { TimerManager } from './timer-manager';
import {
  buildDiscordButtons,
  padHangulFields,
  sanitizeActivityText,
} from './utils';

import type { DiscordPluginConfig } from './index';
import type { SetActivity } from '@xhayper/discord-rpc/dist/structures/ClientUser';

/**
 * What Discord shows right now: enough to tell whether a new song info
 * changes anything there.
 */
interface ShownActivity {
  videoId?: string;
  paused: boolean;
  /** Song position when it was sent, in seconds */
  elapsed: number;
  /** When it was sent (Date.now()) */
  at: number;
}

// Public API definition for the Discord Service
export class DiscordService {
  /**
   * Discord RPC client instance.
   */
  rpc!: DiscordClient;
  /**
   * Indicates if the service is ready to send activity updates.
   */
  ready = false;
  /**
   * Indicates if the service should attempt to reconnect automatically.
   */
  autoReconnect = true;
  /**
   * The newest song information (shown in Discord or about to be).
   */
  lastSongInfo?: SongInfo;
  /**
   * When lastSongInfo arrived: its elapsedSeconds is from that moment.
   */
  private lastSongInfoAt = 0;
  /**
   * What was sent to Discord last (undefined: nothing yet, or cleared).
   */
  private shown?: ShownActivity;
  /**
   * When the last activity was sent to Discord.
   */
  private lastSentAt = 0;
  /**
   * A pause is waiting to be shown (see PAUSE_DELAY_MS).
   */
  private pausePending = false;
  /**
   * Plugin configuration.
   */
  config?: DiscordPluginConfig;
  refreshCallbacks: (() => void)[] = [];
  timerManager = new TimerManager();

  mainWindow: Electron.BrowserWindow;

  /**
   * Initializes the Discord service with configuration and main window reference.
   * Sets up RPC event listeners.
   * @param mainWindow - Electron BrowserWindow instance.
   * @param config - Plugin configuration.
   */
  constructor(
    mainWindow: Electron.BrowserWindow,
    config?: DiscordPluginConfig,
  ) {
    this.config = config;
    this.mainWindow = mainWindow;
    this.autoReconnect = config?.autoReconnect ?? true; // Default autoReconnect to true

    this.initializeRpc();
  }

  private initializeRpc() {
    if (this.rpc) {
      try {
        // destroy() is async: a try/catch alone does not catch its rejection
        this.rpc.destroy().catch(() => {
          // ignored
        });
      } catch {
        // ignored
      }
      this.rpc.removeAllListeners();
    }

    this.rpc = new DiscordClient({ clientId });

    this.rpc.on('connected', () => {
      if (is.dev()) {
        console.log(LoggerPrefix, t('plugins.discord.backend.connected'));
      }
      this.refreshCallbacks.forEach((cb) => cb());
    });

    this.rpc.on('ready', () => {
      this.ready = true;
      this.shown = undefined;
      // lastSongInfo is wiped by every failed connection attempt, and songs
      // that came while Discord was closed never reached the service: when
      // Discord was started after the app, nothing showed up until the next
      // song. The song info provider always has the song playing now.
      const current = getCurrentSongInfo() ?? this.lastSongInfo;
      if (current && this.config) {
        this.updateActivity({ ...current });
      }
    });

    this.rpc.on('disconnected', () => {
      this.resetInfo();
      if (this.autoReconnect) {
        this.connectRecursive();
      }
    });
  }

  /**
   * Builds the SetActivity payload for Discord Rich Presence.
   * @param songInfo - Current song information.
   * @param config - Plugin configuration.
   * @returns The SetActivity object.
   */
  private buildActivityInfo(
    original: SongInfo,
    config: DiscordPluginConfig,
  ): SetActivity {
    // A copy: padding must not change the song info other plugins get
    const songInfo = { ...original };
    padHangulFields(songInfo);

    const activityInfo: SetActivity = {
      type: ActivityType.Listening,
      statusDisplayType: config.statusDisplayType,
      details: sanitizeActivityText(
        songInfo.alternativeTitle ?? songInfo.title,
      ), // Song title
      detailsUrl: songInfo.url ?? undefined,
      state: sanitizeActivityText(songInfo.tags?.at(0) ?? songInfo.artist), // Artist name
      stateUrl: songInfo.artistUrl,
      largeImageKey: songInfo.imageSrc ?? undefined,
      largeImageText: songInfo.album
        ? sanitizeActivityText(songInfo.album)
        : undefined,
      buttons: buildDiscordButtons(config, songInfo),
    };

    // Handle paused state display
    if (songInfo.isPaused) {
      activityInfo.largeImageText = '⏸︎';
    } else if (
      !config.hideDurationLeft &&
      songInfo.songDuration > 0 &&
      typeof songInfo.elapsedSeconds === 'number'
    ) {
      const songStartTime = Date.now() - (songInfo.elapsedSeconds * 1000);
      activityInfo.startTimestamp = Math.floor(songStartTime / 1000);
      activityInfo.endTimestamp = Math.floor(
        (songStartTime + (songInfo.songDuration * 1000)) / 1000,
      );
    }

    return activityInfo;
  }

  /**
   * Sets a timer to clear Discord activity if the music is paused for too long,
   * based on the plugin configuration.
   */
  private setActivityTimeout() {
    this.timerManager.clear(TimerKey.ClearActivity); // Clear any existing timeout

    if (
      this.lastSongInfo?.isPaused === true && // Music must be paused
      this.config?.activityTimeoutEnabled && // Timeout must be enabled in config
      this.config?.activityTimeoutTime && // Timeout duration must be set
      this.config.activityTimeoutTime > 0 // Timeout duration must be positive
    ) {
      this.timerManager.set(
        TimerKey.ClearActivity,
        () => {
          this.clearActivity();
        },
        this.config.activityTimeoutTime,
      );
    }
  }

  /**
   * Resets the internal state (except config and mainWindow), clears timers, and logs disconnection.
   */
  private resetInfo() {
    this.ready = false;
    this.lastSongInfo = undefined;
    this.shown = undefined;
    this.pausePending = false;
    this.timerManager.clearAll();
    if (is.dev()) {
      console.log(LoggerPrefix, t('plugins.discord.backend.disconnected'));
    }
  }

  /**
   * Attempts to connect to Discord RPC after a delay, used for retries.
   * @returns Promise that resolves on successful login or rejects on failure/cancellation.
   */
  private connectWithRetry(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.timerManager.set(
        TimerKey.DiscordConnectRetry,
        () => {
          // Stop retrying if auto-reconnect is disabled or already connected
          if (!this.autoReconnect || this.rpc.isConnected) {
            this.timerManager.clear(TimerKey.DiscordConnectRetry);
            if (this.rpc.isConnected) resolve();
            else
              reject(
                new Error('Auto-reconnect disabled or already connected.'),
              );
            return;
          }

          // Attempt to login
          this.rpc
            .login()
            .then(() => {
              this.timerManager.clear(TimerKey.DiscordConnectRetry); // Success, stop retrying
              resolve();
            })
            .catch(() => {
              this.initializeRpc();
              this.connectRecursive();
            });
        },
        5000, // 5-second delay before retrying
      );
    });
  }

  /**
   * Recursively attempts to connect to Discord RPC if auto-reconnect is enabled and not connected.
   */
  private connectRecursive = () => {
    if (!this.autoReconnect || this.rpc.isConnected) {
      this.timerManager.clear(TimerKey.DiscordConnectRetry);
      return;
    }
    this.connectWithRetry();
  };

  /**
   * Connects to Discord RPC. Shows an error dialog on failure if specified and not auto-reconnecting.
   * @param showErrorDialog - Whether to show an error dialog on initial connection failure.
   */
  connect(showErrorDialog = false): void {
    if (this.rpc.isConnected) {
      if (is.dev()) {
        console.log(
          LoggerPrefix,
          t('plugins.discord.backend.already-connected'),
        );
      }
      return;
    }
    if (!this.config) {
      return;
    }

    this.ready = false;
    this.timerManager.clear(TimerKey.DiscordConnectRetry);

    this.rpc.login().catch(() => {
      this.resetInfo();

      if (this.autoReconnect) {
        // For some reason @xhayper/discord-rpc leaves a dangling listener on connection failure
        // so we destroy and recreate the RPC client before reconnecting.
        this.initializeRpc();
        this.connectRecursive();
      } else if (showErrorDialog && this.mainWindow) {
        // connection failed
      }
    });
  }

  /**
   * Disconnects from Discord RPC, prevents auto-reconnection, and clears timers.
   */
  disconnect(): void {
    this.autoReconnect = false;
    this.timerManager.clear(TimerKey.DiscordConnectRetry);
    this.timerManager.clear(TimerKey.ClearActivity);
    // Listeners go first so that closing does not trigger a reconnect
    this.rpc.removeAllListeners();
    // Destroys the client and creates a fresh one: a destroyed client has
    // lost its listeners and never reports 'ready' again, so a later
    // connect() (plugin switched on again without a restart) did nothing.
    this.initializeRpc();
    this.resetInfo(); // Reset internal state
  }

  /**
   * Updates the Discord Rich Presence based on the current song information.
   *
   * Discord counts the song time on its own from the start and end time it
   * got, so an activity is sent only when what it shows would be wrong:
   * another song, a pause (shown after PAUSE_DELAY_MS), playing again, or a
   * song position that is off by more than SEEK_TOLERANCE_S (a seek, or the
   * song got stuck loading). Activities are at least MIN_UPDATE_GAP_MS apart.
   * @param songInfo - The current song information.
   * @param event - What changed (song, play/pause or time).
   */
  updateActivity(songInfo: SongInfo, event?: SongInfoEvent): void {
    if (!this.config) return;

    if (!songInfo.title && !songInfo.artist) {
      if (this.lastSongInfo?.videoId) {
        this.clearActivity();
      }
      return;
    }

    const now = Date.now();

    if (!this.rpc || !this.ready) {
      // Kept for 'ready'
      this.lastSongInfo = { ...songInfo };
      this.lastSongInfoAt = now;
      return;
    }

    const shown = this.shown;
    const paused = songInfo.isPaused === true;
    const elapsed = songInfo.elapsedSeconds ?? 0;
    // Where Discord counts the song to be now
    const expected = shown
      ? shown.elapsed + (shown.paused ? 0 : (now - shown.at) / 1000)
      : 0;

    if (
      event === SongInfoEvent.TimeChanged &&
      shown &&
      !shown.paused &&
      shown.videoId === songInfo.videoId &&
      elapsed < 3 &&
      expected > 5
    ) {
      // The next song has started, but its song info is not there yet: until
      // it is, the old song comes with the new song's time. Sending it showed
      // the old song at 0:00 for a moment. A real jump to the start is shown
      // a few seconds later, when the time has passed 3 seconds.
      return;
    }

    this.lastSongInfo = { ...songInfo };
    this.lastSongInfoAt = now;

    if (
      !shown ||
      shown.videoId !== songInfo.videoId ||
      event === SongInfoEvent.VideoSrcChanged
    ) {
      this.send();
      return;
    }

    if (paused) {
      if (shown.paused || this.pausePending) return;
      // Every song ends with a pause just before the next one starts: shown
      // at once, Discord flickered to "paused" between two songs.
      this.pausePending = true;
      this.timerManager.set(
        TimerKey.UpdateTimeout,
        () => this.send(),
        PAUSE_DELAY_MS,
      );
      return;
    }

    if (this.pausePending) {
      // Paused only for a moment: Discord never saw it
      this.pausePending = false;
      this.timerManager.clear(TimerKey.UpdateTimeout);
    }

    const countsTime =
      !this.config.hideDurationLeft && songInfo.songDuration > 0;
    if (
      shown.paused ||
      (countsTime && Math.abs(elapsed - expected) > SEEK_TOLERANCE_S)
    ) {
      this.send();
    }
  }

  /**
   * Sends lastSongInfo to Discord, or later when the last activity went out
   * less than MIN_UPDATE_GAP_MS ago (then the newest song info is sent).
   */
  private send(): void {
    const info = this.lastSongInfo;
    if (!info || !this.config || !this.ready) return;

    const now = Date.now();
    const wait = this.lastSentAt + MIN_UPDATE_GAP_MS - now;
    if (wait > 0) {
      this.timerManager.set(TimerKey.UpdateTimeout, () => this.send(), wait);
      return;
    }

    const paused = info.isPaused === true;
    // The song went on since its time arrived
    const elapsed =
      (info.elapsedSeconds ?? 0) +
      (paused ? 0 : (now - this.lastSongInfoAt) / 1000);

    this.timerManager.clear(TimerKey.UpdateTimeout);
    this.pausePending = false;
    this.lastSentAt = now;
    this.shown = { videoId: info.videoId, paused, elapsed, at: now };

    this.rpc.user
      ?.setActivity(
        this.buildActivityInfo(
          { ...info, elapsedSeconds: elapsed },
          this.config,
        ),
      )
      .catch((err) =>
        console.error(LoggerPrefix, 'Failed to set activity:', err),
      );

    this.setActivityTimeout();
  }

  /**
   * Clears the Discord Rich Presence activity.
   */
  clearActivity(): void {
    if (this.rpc.isConnected && this.ready) {
      this.rpc.user?.clearActivity();
    }
    this.lastSongInfo = undefined;
    this.shown = undefined;
    this.pausePending = false;
    this.timerManager.clear(TimerKey.ClearActivity);
    this.timerManager.clear(TimerKey.UpdateTimeout);
  }

  /**
   * Updates the configuration used by the service and re-evaluates activity/timeouts.
   * @param newConfig - The new plugin configuration.
   */
  onConfigChange(newConfig: DiscordPluginConfig): void {
    this.config = newConfig;
    this.autoReconnect = newConfig.autoReconnect ?? true;

    if (this.lastSongInfo && this.ready && this.rpc.isConnected) {
      // Sent again with the new settings (buttons, time shown or not)
      this.send();
    }

    this.setActivityTimeout();
  }

  /**
   * Registers a callback function to be called when the RPC connection status changes (connected/disconnected).
   * @param cb - The callback function.
   */
  registerRefreshCallback(cb: () => void): void {
    this.refreshCallbacks.push(cb);
  }

  /**
   * Checks if the Discord RPC client is currently connected and ready.
   * @returns True if connected and ready, false otherwise.
   */
  isConnected(): boolean {
    // Consider both connection and readiness state
    return this.rpc.isConnected && this.ready;
  }

  /**
   * Cleans up resources: disconnects RPC, clears all timers, and clears callbacks.
   * Should be called when the plugin stops or the application quits.
   */
  cleanup(): void {
    this.disconnect();
    this.refreshCallbacks = [];
  }
}
