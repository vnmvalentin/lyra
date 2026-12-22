import type { QueueItem } from '@/types/datahost-get-state';
import type { PlayerOverlays } from '@/types/player-api-events';

export interface QueueResponse {
  items?: QueueItem[];
  /** Whether autoplay is switched on, so whether `automixItems` will play. */
  autoplay?: boolean;
  /** Upcoming autoplay suggestions, same item format as `items`. */
  automixItems?: unknown[];
  autoPlaying?: boolean;
  continuation?: string;
}

export interface WatchNextResponse {
  playerOverlays?: PlayerOverlays;
}
