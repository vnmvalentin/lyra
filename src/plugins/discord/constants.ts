/**
 * Application ID registered by @th-ch/pear-desktop dev team
 */
export const clientId = '1177081335727267940';
/**
 * How far (in seconds) the song may be from where Discord counts it before
 * the activity is sent again (a seek, or the song got stuck loading).
 */
export const SEEK_TOLERANCE_S = 2;
/**
 * A pause is shown only after it lasted this long: every song ends with a
 * pause just before the next one starts, which made the activity flicker.
 */
export const PAUSE_DELAY_MS = 2000;
/**
 * Shortest time between two activities (Discord takes five in 20 seconds).
 */
export const MIN_UPDATE_GAP_MS = 1500;
/**
 * Where the button "Lyra on GitHub" leads.
 */
export const REPOSITORY_URL = 'https://github.com/vnmvalentin/lyra';
/**
 * Filler character for padding short Hangul strings (Discord requires min 2 chars)
 */
export const HANGUL_FILLER = '\u3164';

/**
 * Enum for keys used in TimerManager.
 */
export enum TimerKey {
  ClearActivity = 'clearActivity', // Timer to clear activity when paused
  UpdateTimeout = 'updateTimeout', // Timer for delayed activity updates (pause, spacing)
  DiscordConnectRetry = 'discordConnectRetry', // Timer for Discord connection retries
}
