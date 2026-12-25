import { t } from '@/i18n';

import { getMusicQueueRenderer } from './song';
import { mapQueueItem } from './utils';

import { getDefaultProfile, type Profile, type VideoData } from '../types';

import type { ConnectionEventUnion } from '@/plugins/music-together/connection';
import type { QueueItem } from '@/types/datahost-get-state';
import type { QueueElement, Store } from '@/types/queue';

const getHeaderPayload = (() => {
  let payload: {
    items?: QueueItem[] | undefined;
    title: {
      runs: {
        text: string;
      }[];
    };
    subtitle: {
      runs: {
        text: string;
      }[];
    };
    buttons: {
      chipCloudChipRenderer: {
        style: {
          styleType: string;
        };
        text: {
          runs: {
            text: string;
          }[];
        };
        navigationEndpoint: {
          saveQueueToPlaylistCommand: unknown;
        };
        icon: {
          iconType: string;
        };
        accessibilityData: {
          accessibilityData: {
            label: string;
          };
        };
        isSelected: boolean;
        uniqueId: string;
      };
    }[];
  } | null = null;

  return () => {
    if (!payload) {
      payload = {
        title: {
          runs: [
            {
              text: t('plugins.music-together.internal.track-source'),
            },
          ],
        },
        subtitle: {
          runs: [
            {
              text: t('plugins.music-together.name'),
            },
          ],
        },
        buttons: [
          {
            chipCloudChipRenderer: {
              style: {
                styleType: 'STYLE_TRANSPARENT',
              },
              text: {
                runs: [
                  {
                    text: t('plugins.music-together.internal.save'),
                  },
                ],
              },
              navigationEndpoint: {
                saveQueueToPlaylistCommand: {},
              },
              icon: {
                iconType: 'ADD_TO_PLAYLIST',
              },
              accessibilityData: {
                accessibilityData: {
                  label: t('plugins.music-together.internal.save'),
                },
              },
              isSelected: false,
              uniqueId: t('plugins.music-together.internal.save'),
            },
          },
        ],
      };
    }

    return payload;
  };
})();

/**
 * The server answers in an order of its own (songs that are in the list
 * twice come last). Bring the answer into the order that was asked for, so
 * that every listener has the same song at the same place.
 */
const inOrderOf = (videoIds: string[], contents: QueueItem[]) => {
  const byId = new Map<string, QueueItem[]>();
  mapQueueItem((it) => it?.videoId, contents).forEach((id, index) => {
    if (!id) return;
    const list = byId.get(id) ?? [];
    list.push(contents[index]);
    byId.set(id, list);
  });
  const result: QueueItem[] = [];
  for (const id of videoIds) {
    const list = byId.get(id);
    if (!list || list.length === 0) continue; // not playable here
    // the same song again and the server sent it once: use a copy
    result.push(list.length > 1 ? list.shift()! : structuredClone(list[0]));
  }
  return result;
};

export type QueueOptions = {
  videoList?: VideoData[];
  owner?: Profile;
  queue?: QueueElement;
  getProfile: (id: string) => Profile | undefined;
};
export type QueueEventListener = (event: ConnectionEventUnion) => void;

export class Queue {
  private readonly queue: QueueElement;

  private originalDispatch?: (obj: {
    type: string;
    payload?: { items?: QueueItem[] | undefined };
  }) => void;

  private internalDispatch = false;
  private ignoreFlag = false;
  private listeners: QueueEventListener[] = [];

  private owner: Profile | null;
  private readonly getProfile: (id: string) => Profile | undefined;

  constructor(options: QueueOptions) {
    this.getProfile = options.getProfile;
    this.queue =
      options.queue ?? document.querySelector<QueueElement>('#queue')!;
    this.owner = options.owner ?? null;
    this._videoList = options.videoList ?? [];
  }

  private _videoList: VideoData[] = [];
  /** The list last asked for, and what of it can be played here. */
  private loadedList = '';
  private loadedResult = '';

  /* utils */
  get videoList() {
    return this._videoList;
  }

  get selectedIndex() {
    return (
      mapQueueItem(
        (it) => it?.selected,
        this.queue.queue.store.store.getState().queue.items,
      ).findIndex(Boolean) ?? 0
    );
  }

  /** The song the queue is at, with all its versions (song, video). */
  get selectedVideoIds() {
    const item = this.rawItems?.[this.selectedIndex];
    if (!item) return [];
    const wrapper = item.playlistPanelVideoWrapperRenderer;
    return [
      item.playlistPanelVideoRenderer?.videoId,
      wrapper?.primaryRenderer?.playlistPanelVideoRenderer?.videoId,
      ...(wrapper?.counterpart ?? []).map(
        (it) => it.counterpartRenderer?.playlistPanelVideoRenderer?.videoId,
      ),
    ].filter((id): id is string => !!id);
  }

  get rawItems() {
    return this.queue?.queue.store.store.getState().queue.items;
  }

  get flatItems() {
    return mapQueueItem((it) => it, this.rawItems);
  }

  setOwner(owner: Profile) {
    this.owner = owner;
  }

  /* public */
  async setVideoList(videoList: VideoData[], sync = true) {
    this._videoList = videoList;
    if (!sync) return;

    // The host sends its list again with every song. Loading the same songs
    // anew each time would disturb the one that is just starting.
    const wanted = videoList.map((it) => it.videoId).join();
    const shown = this.flatItems?.map((it) => it?.videoId).join() ?? '';
    if (
      wanted === shown ||
      (wanted === this.loadedList && shown === this.loadedResult)
    ) {
      this.syncQueueOwner();
      return;
    }
    if (await this.syncVideo()) {
      this.loadedList = wanted;
      this.loadedResult = this.flatItems.map((it) => it?.videoId).join();
    }
  }

  async addVideos(videos: VideoData[], index?: number) {
    const response = await getMusicQueueRenderer(
      videos.map((it) => it.videoId),
    );
    if (!response) return false;

    const items = inOrderOf(
      videos.map((it) => it.videoId),
      response.queueDatas
        .map((it) => it?.content as QueueItem | undefined)
        .filter((it): it is QueueItem => !!it),
    );

    this.internalDispatch = true;
    this._videoList = this._videoList.map(
      (it) =>
        ({
          videoId: it.videoId,
          ownerId: it.ownerId ?? this.owner!.id,
        }) satisfies VideoData,
    );

    const state = this.queue.queue.store.store.getState();

    this.queue?.dispatch({
      type: 'ADD_ITEMS',
      payload: {
        nextQueueItemId: state.queue.nextQueueItemId,
        index:
          index ??
          (state.queue.items.length ? state.queue.items.length - 1 : null) ??
          0,
        items,
        shuffleEnabled: false,
        shouldAssignIds: true,
      },
    });

    const insertedItem = this._videoList[index ?? this._videoList.length];
    if (
      !insertedItem ||
      (insertedItem.videoId !== videos[0].videoId &&
        insertedItem.ownerId !== videos[0].ownerId)
    ) {
      this._videoList.splice(
        index ?? this._videoList.length,
        0,
        ...videos.map((it) => ({
          ...it,
          ownerId: it.ownerId ?? this.owner?.id,
        })),
      );
    }

    this.internalDispatch = false;
    setTimeout(() => {
      this.initQueue();
      this.syncQueueOwner();
    }, 0);

    return true;
  }

  removeVideo(index: number) {
    this.internalDispatch = true;
    this._videoList.splice(index, 1);
    this.queue?.dispatch({
      type: 'REMOVE_ITEM',
      payload: index,
    });
    this.internalDispatch = false;
    setTimeout(() => {
      this.initQueue();
      this.syncQueueOwner();
    }, 0);
  }

  setIndex(index: number) {
    this.internalDispatch = true;
    this.queue?.dispatch({
      type: 'SET_INDEX',
      payload: index,
    });
    this.internalDispatch = false;
  }

  moveItem(fromIndex: number, toIndex: number) {
    this.internalDispatch = true;
    const data = this._videoList.splice(fromIndex, 1)[0];
    this._videoList.splice(toIndex, 0, data);
    this.queue?.dispatch({
      type: 'MOVE_ITEM',
      payload: {
        fromIndex,
        toIndex,
      },
    });
    this.internalDispatch = false;
    setTimeout(() => {
      this.initQueue();
      this.syncQueueOwner();
    }, 0);
  }

  clear() {
    this.internalDispatch = true;
    this._videoList = [];
    this.queue?.dispatch({
      type: 'CLEAR',
    });
    this.internalDispatch = false;
  }

  on(listener: QueueEventListener) {
    if (!this.listeners.includes(listener)) {
      this.listeners.push(listener);
    }
  }

  off(listener: QueueEventListener) {
    this.listeners = this.listeners.filter((it) => it !== listener);
  }

  rollbackInjection() {
    document.documentElement.removeAttribute('data-lyra-session');
    if (!this.queue) {
      console.error('Queue is not initialized!');
      return;
    }

    if (this.originalDispatch)
      this.queue.queue.store.store.dispatch = this
        .originalDispatch as Store['dispatch'];
    this.originalDispatch = undefined;
  }

  injection(role: 'host' | 'guest') {
    if (!this.queue) {
      console.error('Queue is not initialized!');
      return;
    }

    // Lyra shows the page's own queue meanwhile, its rows name the listeners
    document.documentElement.setAttribute('data-lyra-session', role);
    this.originalDispatch = this.queue.queue.store.store.dispatch;
    this.queue.queue.store.store.dispatch = (event) => {
      if (!this.queue || !this.owner) {
        console.error('Queue is not initialized!');
        return;
      }

      if (!this.internalDispatch) {
        if (event.type === 'CLEAR') {
          this.ignoreFlag = true;
          this.broadcast({
            type: 'CLEAR_QUEUE',
            payload: null,
          });
          return;
        }
        if (event.type === 'ADD_ITEMS') {
          if (this.ignoreFlag) {
            this.ignoreFlag = false;
            const videoList = mapQueueItem(
              (it) =>
                ({
                  videoId: it!.videoId,
                  ownerId: this.owner!.id,
                }) satisfies VideoData,
              (
                event.payload! as {
                  items: QueueItem[];
                }
              ).items,
            );
            const index = this._videoList.length;

            if (videoList.length > 0) {
              this._videoList = [
                ...videoList.map((it) => ({
                  ...it,
                  ownerId: it.ownerId ?? this.owner?.id,
                })),
              ];
              this.broadcast({
                // play
                type: 'ADD_SONGS',
                payload: {
                  videoList,
                },
                after: [
                  {
                    type: 'SET_INDEX',
                    payload: {
                      index,
                    },
                  },
                ],
              });
            }
          } else if (
            (
              event.payload as {
                items: unknown[];
              }
            ).items.length === 1
          ) {
            const videoList = mapQueueItem(
              (it) =>
                ({
                  videoId: it!.videoId,
                  ownerId: this.owner!.id,
                }) satisfies VideoData,
              (
                event.payload! as {
                  items: QueueItem[];
                }
              ).items,
            );
            this._videoList.splice(
              event.payload && Object.hasOwn(event.payload, 'index')
                ? (
                    event.payload as {
                      index: number;
                    }
                  ).index
                : this._videoList.length,
              0,
              ...videoList.map((it) => ({
                ...it,
                ownerId: it.ownerId ?? this.owner?.id,
              })),
            );
            this.broadcast({
              // add playlist
              type: 'ADD_SONGS',
              payload: {
                index:
                  event.payload && Object.hasOwn(event.payload, 'index')
                    ? (
                        event.payload as {
                          index: number;
                        }
                      ).index
                    : undefined,
                videoList,
              },
            });
          }

          return;
        }

        if (event.type === 'MOVE_ITEM') {
          this.broadcast({
            type: 'MOVE_SONG',
            payload: {
              fromIndex: (
                event.payload as {
                  fromIndex: number;
                }
              ).fromIndex,
              toIndex: (
                event.payload as {
                  toIndex: number;
                }
              ).toIndex,
            },
          });
          return;
        }
        if (event.type === 'REMOVE_ITEM') {
          this.broadcast({
            type: 'REMOVE_SONG',
            payload: {
              index: event.payload as number,
            },
          });
          return;
        }
        if (event.type === 'SET_INDEX') {
          this.broadcast({
            type: 'SYNC_PROGRESS',
            payload: {
              index: event.payload as number,
            },
          });
          return;
        }

        if (event.type === 'SET_HEADER') event.payload = getHeaderPayload();
        if (event.type === 'ADD_STEERING_CHIPS') {
          event.type = 'CLEAR_STEERING_CHIPS';
          event.payload = undefined;
        }
        if (event.type === 'SET_PLAYER_UI_STATE') {
          if (
            (event.payload as string) === 'INACTIVE' &&
            this.videoList.length > 0
          ) {
            return;
          }
        }
        if (event.type === 'HAS_SHOWN_AUTOPLAY') return;
        if (event.type === 'ADD_AUTOMIX_ITEMS') return;
      }

      const fakeContext = {
        ...this.queue,
        queue: {
          ...this.queue.queue,
          store: {
            ...this.queue.queue.store,
            dispatch: this.originalDispatch,
          },
        },
      };
      this.originalDispatch?.call(
        fakeContext,
        event as {
          type: string;
          payload?: { items?: QueueItem[] | undefined } | undefined;
        },
      );
    };
  }

  /* sync */
  initQueue() {
    if (!this.queue) return;

    this.internalDispatch = true;
    this.queue.dispatch({
      type: 'HAS_SHOWN_AUTOPLAY',
      payload: false,
    });
    this.queue.dispatch({
      type: 'SET_HEADER',
      payload: getHeaderPayload(),
    });
    this.queue.dispatch({
      type: 'CLEAR_STEERING_CHIPS',
    });
    this.internalDispatch = false;
  }

  async syncVideo() {
    const response = await getMusicQueueRenderer(
      this._videoList.map((it) => it.videoId),
    );
    if (!response) return false;

    const items = inOrderOf(
      this._videoList.map((it) => it.videoId),
      response.queueDatas
        .map((it) => it?.content as QueueItem | undefined)
        .filter((it): it is QueueItem => !!it),
    );

    // The song that is playing stays the current one, if it is still there:
    // the page knows the current entry by its mark, not by a number.
    const current = this.selectedVideoIds;
    const before = this.selectedIndex;
    let keep = -1;
    mapQueueItem((it) => it?.videoId, items).forEach((id, index) => {
      if (!id || !current.includes(id)) return;
      if (keep < 0 || Math.abs(index - before) < Math.abs(keep - before)) {
        keep = index;
      }
    });
    mapQueueItem((it) => it, items).forEach((it, index) => {
      if (it) it.selected = index === keep;
    });

    this.internalDispatch = true;
    this.queue?.dispatch({
      type: 'UPDATE_ITEMS',
      payload: {
        items: items,
        nextQueueItemId:
          this.queue.queue.store.store.getState().queue.nextQueueItemId,
        shouldAssignIds: true,
        // all entries are new; with a number the ones up to it would stay
        currentIndex: -1,
      },
    });
    this.internalDispatch = false;
    setTimeout(() => {
      this.initQueue();
      this.syncQueueOwner();
    }, 0);

    return true;
  }

  syncQueueOwner() {
    const allQueue = document.querySelectorAll('#queue');

    allQueue.forEach((queue) => {
      const list = Array.from(
        queue?.querySelectorAll<HTMLElement>(
          '#contents > ytmusic-player-queue-item,#contents > ytmusic-playlist-panel-video-wrapper-renderer > #primary-renderer > ytmusic-player-queue-item',
        ) ?? [],
      );

      list.forEach((item, index: number | undefined) => {
        if (typeof index !== 'number') return;

        const id = this._videoList[index]?.ownerId;
        let data = this.getProfile(id);

        const profile =
          item.querySelector<HTMLImageElement>('.music-together-owner') ??
          document.createElement('img');
        profile.classList.add('music-together-owner');
        profile.dataset.id = id;
        profile.dataset.index = index.toString();

        const name =
          item.querySelector<HTMLElement>('.music-together-name') ??
          document.createElement('div');
        name.classList.add('music-together-name');
        name.textContent =
          data?.name ?? t('plugins.music-together.internal.unknown-user');

        if (!data?.name && !data?.handleId) {
          data = getDefaultProfile(data?.id ?? '');
        }

        if (data) {
          profile.dataset.thumbnail = data.thumbnail ?? '';
          profile.dataset.name = data.name ?? '';
          profile.dataset.handleId = data.handleId ?? '';
          profile.dataset.id = data.id ?? '';

          profile.src = data.thumbnail ?? '';
          profile.title = data.name ?? '';
          profile.alt = data.handleId ?? '';
        }

        if (!profile.isConnected) item.append(profile);
        if (!name.isConnected) item.append(name);
      });
    });
  }

  removeQueueOwner() {
    const allQueue = document.querySelectorAll('#queue');

    allQueue.forEach((queue) => {
      const list = Array.from(
        queue?.querySelectorAll<HTMLElement>('ytmusic-player-queue-item') ?? [],
      );

      list.forEach((item) => {
        const profile = item.querySelector<HTMLImageElement>(
          '.music-together-owner',
        );
        const name = item.querySelector<HTMLElement>('.music-together-name');
        profile?.remove();
        name?.remove();
      });
    });
  }

  /* private */
  private broadcast(event: ConnectionEventUnion) {
    this.listeners.forEach((listener) => listener(event));
  }
}
