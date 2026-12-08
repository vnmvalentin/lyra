import type { QueueItem } from '@/types/datahost-get-state';
import type { PlayerOverlays } from '@/types/player-api-events';

export interface QueueResponse {
  items?: QueueItem[];
  /** Upcoming autoplay suggestions, same item format as `items`. */
  automixItems?: unknown[];
  autoPlaying?: boolean;
  continuation?: string;
}

export interface WatchNextResponse {
  playerOverlays?: PlayerOverlays;
}
