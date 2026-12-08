import { t } from '@/i18n';
import { createAddToToastAction } from '@/plugins/utils/renderer';
import { createPlugin } from '@/utils';
import { waitForElement } from '@/utils/wait-for-element';

import { Connection, type ConnectionEventUnion } from './connection';
import { Queue } from './queue';
import style from './style.css?inline';
import {
  followHost,
  notePong,
  releasePlayback,
  sendHostProgressNow,
  setHostSender,
  startPinging,
  stopPinging,
} from './sync';
import settingHTML from './templates/setting.html?raw';
import {
  getDefaultProfile,
  type Permission,
  type Profile,
  type VideoData,
} from './types';
import { createGuestPopup } from './ui/guest';
import { createHostPopup } from './ui/host';
import { createSettingPopup } from './ui/setting';

import type { RendererContext } from '@/types/contexts';
import type { MusicPlayer } from '@/types/music-player';
import type { AppElement } from '@/types/queue';
import type { VideoDataChanged } from '@/types/video-data-changed';
import type { DataConnection } from 'peerjs';

type RawAccountData = {
  accountName: {
    runs: { text: string }[];
  };
  accountPhoto: {
    thumbnails: { url: string; width: number; height: number }[];
  };
  settingsEndpoint: unknown;
  manageAccountTitle: unknown;
  trackingParams: string;
  channelHandle: {
    runs: { text: string }[];
  };
};

export default createPlugin<
  unknown,
  unknown,
  {
    connection?: Connection;
    ipc?: RendererContext<never>['ipc'];
    api: AppElement | null;
    queue?: Queue;
    playerApi?: MusicPlayer;
    popups: {
      host: ReturnType<typeof createHostPopup>;
      guest: ReturnType<typeof createGuestPopup>;
      setting: ReturnType<typeof createSettingPopup>;
    };
    elements: {
      setting: HTMLElement;
      icon: SVGElement;
      spinner: HTMLElement;
    };
    stateInterval?: number;
    updateNext: boolean;
    ignoreChange: boolean;
    rollbackInjector?: () => void;
    me?: Omit<Profile, 'id'>;
    profiles: Record<string, Profile>;
    permission: Permission;
    videoChangeListener: (
      event: CustomEvent<VideoDataChanged>,
    ) => Promise<void>;
    videoStateChangeListener: () => Promise<void>;
    onHost: () => Promise<boolean>;
    onJoin: (id: string) => Promise<boolean>;
    onStop: () => void;
    putProfile: (id: string, profile?: Profile) => void;
    showSpinner: () => void;
    hideSpinner: () => void;
    initMyProfile: () => void;
  }
>({
  name: () => t('plugins.music-together.name'),
  description: () => t('plugins.music-together.description'),
  restartNeeded: false,
  addedVersion: '3.2.X',
  config: {
    enabled: false,
  },
  stylesheets: [style],
  renderer: {
    updateNext: false,
    ignoreChange: false,
    permission: 'playlist',
    popups: {} as {
      host: ReturnType<typeof createHostPopup>;
      guest: ReturnType<typeof createGuestPopup>;
      setting: ReturnType<typeof createSettingPopup>;
    },
    elements: {} as {
      setting: HTMLElement;
      icon: SVGElement;
      spinner: HTMLElement;
    },
    profiles: {},
    api: null,

    /* events */
    async videoChangeListener(event: CustomEvent<VideoDataChanged>) {
      if (event.detail.name === 'dataloaded' || this.updateNext) {
        if (this.connection?.mode === 'host') {
          const videoList: VideoData[] =
            this.queue?.flatItems.map(
              (it, index) =>
                ({
                  videoId: it!.videoId,
                  ownerId:
                    this.queue?.videoList[index]?.ownerId ??
                    this.connection!.id,
                }) satisfies VideoData,
            ) ?? [];

          this.queue?.setVideoList(videoList, false);
          this.queue?.syncQueueOwner();
          await this.connection.broadcast('SYNC_QUEUE', {
            videoList,
          });

          this.updateNext = event.detail.name === 'dataloaded';
        }
      }
    },

    async videoStateChangeListener() {
      if (this.connection?.mode === 'host') {
        sendHostProgressNow();
        return;
      }
      if (this.connection?.mode !== 'guest') return;
      if (this.ignoreChange) return;
      if (this.permission !== 'all') return;

      const state = this.playerApi?.getPlayerState();
      if (state !== 1 && state !== 2) return;

      await this.connection.broadcast('SYNC_PROGRESS', {
        // progress: this.playerApi?.getCurrentTime(),
        state: this.playerApi?.getPlayerState(),
        // index: this.queue?.selectedIndex ?? 0,
      });
    },

    /* connection */
    async onHost() {
      this.connection = await Connection.create();
      const wait = await this.connection.waitForReady().catch(() => null);
      if (!wait) return false;

      if (!this.me) this.me = getDefaultProfile(this.connection.id);

      this.profiles = {};
      this.putProfile(this.connection.id, {
        id: this.connection.id,
        ...this.me,
      });

      this.queue?.setOwner({
        id: this.connection.id,
        ...this.me,
      });
      const rawItems =
        this.queue?.flatItems?.map(
          (it) =>
            ({
              videoId: it!.videoId,
              ownerId: this.connection!.id,
            }) satisfies VideoData,
        ) ?? [];
      this.queue?.setVideoList(rawItems, false);
      this.queue?.syncQueueOwner();
      this.queue?.initQueue();
      this.queue?.injection();

      this.connection.onConnections((connection) => {
        if (!connection) {
          this.api?.handleAddToToastAction?.(
            createAddToToastAction(
              t('plugins.music-together.toast.disconnected'),
            ),
          );
          this.onStop();
          return;
        }

        if (!connection.open) {
          this.api?.handleAddToToastAction?.(
            createAddToToastAction(
              t('plugins.music-together.toast.user-disconnected', {
                name: this.profiles[connection.peer]?.name,
              }),
            ),
          );
          this.putProfile(connection.peer, undefined);
        }
      });

      const listener = async (
        event: ConnectionEventUnion,
        conn?: DataConnection | null,
      ) => {
        this.ignoreChange = true;

        switch (event.type) {
          case 'CLEAR_QUEUE': {
            if (conn && this.permission === 'host-only') {
              await this.connection?.broadcast('SYNC_QUEUE', {
                videoList: this.queue?.videoList ?? [],
              });
              return;
            }

            this.queue?.clear();
            await this.connection?.broadcast('CLEAR_QUEUE', null);
            break;
          }
          case 'SET_INDEX': {
            // A guest must not switch the song for everyone in host-only
            // mode; send the host's current song back instead.
            if (conn && this.permission === 'host-only') {
              await this.connection?.broadcast('SET_INDEX', {
                index: this.queue?.selectedIndex ?? 0,
              });
              return;
            }

            this.queue?.setIndex(event.payload.index);
            await this.connection?.broadcast('SET_INDEX', {
              index: event.payload.index,
            });
            break;
          }
          case 'ADD_SONGS': {
            if (conn && this.permission === 'host-only') {
              await this.connection?.broadcast('SYNC_QUEUE', {
                videoList: this.queue?.videoList ?? [],
              });
              return;
            }

            const videoList: VideoData[] = event.payload.videoList.map(
              (it) => ({
                ...it,
                ownerId: it.ownerId ?? conn?.peer ?? this.connection!.id,
              }),
            );

            await this.queue?.addVideos(videoList, event.payload.index);
            await this.connection?.broadcast(
              'ADD_SONGS',
              {
                ...event.payload,
                videoList,
              },
              event.after,
            );

            const afterevent = event.after?.at(0);
            if (afterevent?.type === 'SET_INDEX') {
              this.queue?.setIndex(afterevent.payload.index);
            }

            break;
          }
          case 'REMOVE_SONG': {
            if (conn && this.permission === 'host-only') {
              await this.connection?.broadcast('SYNC_QUEUE', {
                videoList: this.queue?.videoList ?? [],
              });
              return;
            }

            this.queue?.removeVideo(event.payload.index);
            await this.connection?.broadcast('REMOVE_SONG', event.payload);
            break;
          }
          case 'MOVE_SONG': {
            if (conn && this.permission === 'host-only') {
              await this.connection?.broadcast('SYNC_QUEUE', {
                videoList: this.queue?.videoList ?? [],
              });
              break;
            }

            this.queue?.moveItem(
              event.payload.fromIndex,
              event.payload.toIndex,
            );
            await this.connection?.broadcast('MOVE_SONG', event.payload);
            break;
          }
          case 'IDENTIFY': {
            if (!event.payload || !conn) {
              console.warn(
                'Music Together [Host]: Received "IDENTIFY" event without payload or connection',
              );
              break;
            }

            this.api?.handleAddToToastAction?.(
              createAddToToastAction(
                t('plugins.music-together.toast.user-connected', {
                  name: event.payload.profile.name,
                }),
              ),
            );
            this.putProfile(conn.peer, event.payload.profile);
            break;
          }
          case 'SYNC_PROFILE': {
            await this.connection?.broadcast('SYNC_PROFILE', {
              profiles: this.profiles,
            });

            break;
          }
          case 'PERMISSION': {
            await this.connection?.broadcast('PERMISSION', this.permission);
            this.popups.guest.setPermission(this.permission);
            this.popups.host.setPermission(this.permission);
            break;
          }
          case 'SYNC_QUEUE': {
            await this.connection?.broadcast('SYNC_QUEUE', {
              videoList: this.queue?.videoList ?? [],
            });
            break;
          }
          case 'SYNC_PROGRESS': {
            let permissionLevel = 0;
            if (this.permission === 'all') permissionLevel = 2;
            if (this.permission === 'playlist') permissionLevel = 1;
            if (this.permission === 'host-only') permissionLevel = 0;
            if (!conn) permissionLevel = 3;

            if (permissionLevel >= 2) {
              if (typeof event.payload?.progress === 'number') {
                const currentTime = this.playerApi?.getCurrentTime() ?? 0;
                if (Math.abs(event.payload.progress - currentTime) > 3)
                  this.playerApi?.seekTo(event.payload.progress);
              }
              if (this.playerApi?.getPlayerState() !== event.payload?.state) {
                if (event.payload?.state === 2) this.playerApi?.pauseVideo();
                if (event.payload?.state === 1) this.playerApi?.playVideo();
              }
            }
            if (permissionLevel >= 1) {
              if (typeof event.payload?.index === 'number') {
                const nowIndex = this.queue?.selectedIndex ?? 0;

                if (nowIndex !== event.payload.index) {
                  this.queue?.setIndex(event.payload.index);
                }
              }
            }

            break;
          }
          case 'PING': {
            // only to the guest who asked: it measures its clock against this
            conn?.send({
              type: 'PONG',
              payload: { t: event.payload.t, hostTime: Date.now() },
            });
            break;
          }
          case 'PONG': {
            break;
          }
          case 'CONNECTION_CLOSED': {
            this.queue?.off(listener);
            break;
          }
          default: {
            console.warn('Music Together [Host]: Unknown Event', event);
            break;
          }
        }

        if (event.after) {
          const now = event.after.shift();
          if (now) {
            now.after = event.after;
            await listener(now, conn);
          }
        }
      };
      this.connection.on(listener);
      this.queue?.on(listener);

      setTimeout(() => {
        this.ignoreChange = false;
      }, 16); // wait 1 frame
      return true;
    },

    async onJoin(id: string) {
      this.connection = await Connection.create();
      // A failed or cancelled join must not leave the peer open: it would
      // stay registered as "host" and the button would open the wrong menu.
      const abort = () => {
        this.connection?.disconnect();
        return false;
      };

      const wait = await this.connection.waitForReady().catch(() => null);
      if (!wait) return abort();

      this.profiles = {};

      const connection = await this.connection
        .connect(id.trim())
        .catch(() => false);
      if (!connection) return abort();
      this.connection.onConnections((connection) => {
        if (!connection?.open) {
          this.api?.handleAddToToastAction?.(
            createAddToToastAction(
              t('plugins.music-together.toast.disconnected'),
            ),
          );
          this.onStop();
        }
      });

      let resolveIgnore: number | null = null;
      const queueListener = async (event: ConnectionEventUnion) => {
        this.ignoreChange = true;
        switch (event.type) {
          case 'CLEAR_QUEUE': {
            await this.connection?.broadcast('CLEAR_QUEUE', null);
            break;
          }
          case 'SET_INDEX': {
            await this.connection?.broadcast('SET_INDEX', {
              index: event.payload.index,
            });
            break;
          }
          case 'ADD_SONGS': {
            await this.connection?.broadcast(
              'ADD_SONGS',
              {
                ...event.payload,
                videoList: event.payload.videoList.map((it) => ({
                  ...it,
                  ownerId: it.ownerId ?? this.connection!.id,
                })),
              },
              event.after,
            );
            break;
          }
          case 'REMOVE_SONG': {
            await this.connection?.broadcast('REMOVE_SONG', event.payload);
            break;
          }
          case 'MOVE_SONG': {
            await this.connection?.broadcast('MOVE_SONG', event.payload);
            break;
          }
          case 'SYNC_PROGRESS': {
            if (this.permission === 'host-only')
              await this.connection?.broadcast('SYNC_QUEUE', undefined);
            else
              await this.connection?.broadcast('SYNC_PROGRESS', event.payload);
            break;
          }
        }

        if (typeof resolveIgnore === 'number') clearTimeout(resolveIgnore);
        resolveIgnore = window.setTimeout(() => {
          this.ignoreChange = false;
        }, 16); // wait 1 frame
      };
      const listener = async (event: ConnectionEventUnion) => {
        this.ignoreChange = true;
        switch (event.type) {
          case 'CLEAR_QUEUE': {
            this.queue?.clear();
            break;
          }
          case 'SET_INDEX': {
            this.queue?.setIndex(event.payload.index);
            break;
          }
          case 'ADD_SONGS': {
            const videoList: VideoData[] = event.payload.videoList.map(
              (it) => ({
                ...it,
                ownerId: it.ownerId ?? this.connection!.id,
              }),
            );

            await this.queue?.addVideos(videoList, event.payload.index);

            const afterevent = event.after?.at(0);
            if (afterevent?.type === 'SET_INDEX') {
              this.queue?.setIndex(afterevent.payload.index);
            }

            break;
          }
          case 'REMOVE_SONG': {
            this.queue?.removeVideo(event.payload.index);
            break;
          }
          case 'MOVE_SONG': {
            this.queue?.moveItem(
              event.payload.fromIndex,
              event.payload.toIndex,
            );
            break;
          }
          case 'IDENTIFY': {
            console.warn(
              'Music Together [Guest]: Received "IDENTIFY" event from guest',
            );
            break;
          }
          case 'SYNC_QUEUE': {
            if (Array.isArray(event.payload?.videoList)) {
              await this.queue?.setVideoList(event.payload.videoList);
            }
            break;
          }
          case 'SYNC_PROFILE': {
            if (!event.payload) {
              console.warn(
                'Music Together [Guest]: Received "SYNC_PROFILE" event without payload',
              );
              break;
            }

            Object.entries(event.payload.profiles).forEach(([id, profile]) => {
              this.putProfile(id, profile);
            });
            break;
          }
          case 'SYNC_PROGRESS': {
            if (typeof event.payload?.index === 'number') {
              const nowIndex = this.queue?.selectedIndex ?? 0;
              let index = event.payload.index;
              // The lists can differ by a song that is not playable for
              // one of the two: go by the song, the place only breaks ties.
              const wanted = event.payload.videoId;
              const ids = this.queue?.flatItems.map((it) => it?.videoId) ?? [];
              if (wanted && ids[index] !== wanted) {
                let best = -1;
                ids.forEach((id, at) => {
                  if (
                    id === wanted &&
                    (best === -1 ||
                      Math.abs(at - index) < Math.abs(best - index))
                  ) {
                    best = at;
                  }
                });
                if (best !== -1) index = best;
              }

              if (nowIndex !== index) {
                // another song: its position is followed with the next report
                this.queue?.setIndex(index);
                break;
              }
            }
            followHost(this.playerApi, event.payload);
            break;
          }
          case 'PONG': {
            notePong(event.payload.t, event.payload.hostTime);
            break;
          }
          case 'PING': {
            break;
          }
          case 'PERMISSION': {
            if (!event.payload) {
              console.warn(
                'Music Together [Guest]: Received "PERMISSION" event without payload',
              );
              break;
            }

            this.permission = event.payload;
            this.popups.guest.setPermission(this.permission);
            this.popups.host.setPermission(this.permission);

            const permissionLabel = t(
              `plugins.music-together.menu.permission-short.${this.permission}`,
            );

            this.api?.handleAddToToastAction?.(
              createAddToToastAction(
                t('plugins.music-together.toast.permission-changed', {
                  permission: permissionLabel,
                }),
              ),
            );
            break;
          }
          case 'CONNECTION_CLOSED': {
            this.queue?.off(queueListener);
            break;
          }
          default: {
            console.warn('Music Together [Guest]: Unknown Event', event);
            break;
          }
        }

        if (typeof resolveIgnore === 'number') clearTimeout(resolveIgnore);
        resolveIgnore = window.setTimeout(() => {
          this.ignoreChange = false;
        }, 16); // wait 1 frame
      };

      this.connection.on(listener);
      this.queue?.on(queueListener);

      if (!this.me) this.me = getDefaultProfile(this.connection.id);
      this.queue?.injection();
      this.queue?.setOwner({
        id: this.connection.id,
        ...this.me,
      });

      const progress = Array.from(
        document.querySelectorAll<
          HTMLElement & {
            _update: (...args: unknown[]) => void;
          }
        >('tp-yt-paper-progress'),
      );
      const rollbackList = progress.map((progress) => {
        const original = progress._update;
        progress._update = (...args) => {
          const now = args[0];

          if (this.permission === 'all' && typeof now === 'number') {
            const currentTime = this.playerApi?.getCurrentTime() ?? 0;
            if (Math.abs(now - currentTime) > 3)
              this.connection?.broadcast('SYNC_PROGRESS', {
                progress: now,
                state: this.playerApi?.getPlayerState(),
              });
          }

          original.call(progress, ...args);
        };

        return () => {
          progress._update = original;
        };
      });
      this.rollbackInjector = () => {
        rollbackList.forEach((rollback) => rollback());
      };

      await this.connection.broadcast('IDENTIFY', {
        profile: {
          id: this.connection.id,
          handleId: this.me.handleId,
          name: this.me.name,
          thumbnail: this.me.thumbnail,
        },
      });

      await this.connection.broadcast('SYNC_PROFILE', undefined);
      await this.connection.broadcast('PERMISSION', undefined);
      startPinging((t) => {
        this.connection?.broadcast('PING', { t })?.catch(() => undefined);
      });

      this.queue?.clear();
      this.queue?.syncQueueOwner();
      this.queue?.initQueue();

      await this.connection.broadcast('SYNC_QUEUE', undefined);

      return true;
    },

    onStop() {
      if (this.connection?.mode !== 'disconnected') {
        this.connection?.disconnect();
      }
      stopPinging();
      releasePlayback();
      this.queue?.rollbackInjection();
      this.queue?.removeQueueOwner();
      if (this.rollbackInjector) {
        this.rollbackInjector();
        this.rollbackInjector = undefined;
      }

      this.profiles = {};
      // The popups do not exist when start() could not inject its button.
      this.popups.host?.setUsers(Object.values(this.profiles));
      this.popups.guest?.setUsers(Object.values(this.profiles));

      this.popups.host?.dismiss();
      this.popups.guest?.dismiss();
      this.popups.setting?.dismiss();
    },

    /* methods */
    putProfile(id: string, profile?: Profile) {
      if (profile === undefined) {
        delete this.profiles[id];
      } else {
        this.profiles[id] = profile;
      }

      this.popups.host.setUsers(Object.values(this.profiles));
      this.popups.guest.setUsers(Object.values(this.profiles));
    },

    showSpinner() {
      this.elements.icon.style.setProperty('display', 'none');
      this.elements.spinner.removeAttribute('hidden');
      this.elements.spinner.setAttribute('active', '');
    },

    hideSpinner() {
      this.elements.icon.style.removeProperty('display');
      this.elements.spinner.removeAttribute('active');
      this.elements.spinner.setAttribute('hidden', '');
    },

    async initMyProfile() {
      const accountButton = await waitForElement<HTMLElement>(
        '#right-content > ytmusic-settings-button *:where(tp-yt-paper-icon-button,yt-icon-button,.ytmusic-settings-button)',
        {
          maxRetry: 10000,
        },
      );

      accountButton?.click();
      setTimeout(async () => {
        const renderer = await waitForElement<HTMLElement & { data: unknown }>(
          'ytd-active-account-header-renderer',
          {
            maxRetry: 10000,
          },
        );
        if (!accountButton || !renderer) {
          console.warn('Music Together: Cannot find account');
          this.me = getDefaultProfile(this.connection?.id ?? '');
          return;
        }

        try {
          // Accounts without a channel handle or photo lack these fields.
          const accountData = renderer.data as Partial<RawAccountData>;
          const name = accountData.accountName?.runs?.[0]?.text;
          if (!name) throw new Error('no account name');

          const thumbnail = accountData.accountPhoto?.thumbnails?.[0]?.url ?? '';
          this.me = {
            handleId: accountData.channelHandle?.runs?.[0]?.text ?? name,
            name,
            thumbnail,
          };

          if (thumbnail) {
            this.popups.host?.setProfile(thumbnail);
            this.popups.guest?.setProfile(thumbnail);
            this.popups.setting?.setProfile(thumbnail);
          }
        } catch (error) {
          console.warn('Music Together: Cannot read account', error);
          this.me = getDefaultProfile(this.connection?.id ?? '');
        } finally {
          accountButton.click(); // always close the account menu again
        }
      }, 0);
    },
    /* hooks */

    start({ ipc }) {
      this.ipc = ipc;
      this.api = document.querySelector<AppElement>('ytmusic-app');

      /* setup */
      document
        .querySelector('#right-content > ytmusic-settings-button')
        ?.insertAdjacentHTML('beforebegin', settingHTML);
      const setting = document.querySelector<HTMLElement>(
        '#music-together-setting-button',
      );
      const icon = document.querySelector<SVGElement>(
        '#music-together-setting-button > svg',
      );
      const spinner = document.querySelector<HTMLElement>(
        '#music-together-setting-button > tp-yt-paper-spinner-lite',
      );
      if (!setting || !icon || !spinner) {
        console.warn('Music Together: Cannot inject html');
        console.log(setting, icon, spinner);
        return;
      }

      this.elements = {
        setting,
        icon,
        spinner,
      };

      const sendProgress = () => {
        if (this.connection?.mode !== 'host') return;
        const index = this.queue?.selectedIndex ?? 0;
        const video = document.querySelector('video');

        this.connection.broadcast('SYNC_PROGRESS', {
          // the element is exact; the player API rounds and lags a little
          progress: video?.currentTime ?? this.playerApi?.getCurrentTime(),
          state: this.playerApi?.getPlayerState(),
          index,
          videoId: this.queue?.flatItems[index]?.videoId,
          sentAt: Date.now(),
        });
      };
      setHostSender(sendProgress);
      this.stateInterval = window.setInterval(sendProgress, 1000);

      /* UI */
      const toast = (key: string, options: Record<string, string> = {}) =>
        this.api?.handleAddToToastAction?.(
          createAddToToastAction(t(`plugins.music-together.toast.${key}`, options)),
        );
      const copyId = () =>
        navigator.clipboard
          .writeText(this.connection?.id ?? '')
          .then(() => toast('id-copied'))
          .catch(() => toast('id-copy-failed'));

      const hostPopup = createHostPopup({
        onCopyId: copyId,
        onPermission: (permission) => {
          if (permission === this.permission) return;
          this.permission = permission;
          this.connection?.broadcast('PERMISSION', permission);
          hostPopup.setPermission(permission);
          guestPopup.setPermission(permission);
          toast('permission-changed', {
            permission: t(
              `plugins.music-together.menu.permission-short.${permission}`,
            ),
          });
        },
        onClose: () => {
          this.onStop();
          toast('closed');
        },
      });
      const guestPopup = createGuestPopup({
        onDisconnect: () => {
          this.onStop();
          toast('disconnected');
        },
      });
      const settingPopup = createSettingPopup({
        onHost: async () => {
          settingPopup.dismiss();
          this.showSpinner();
          const result = await this.onHost();
          this.hideSpinner();

          if (!result) {
            toast('host-failed');
            return;
          }
          hostPopup.setId(this.connection?.id ?? '');
          hostPopup.setPermission(this.permission);
          await copyId();
          hostPopup.showAtAnchor(setting);
        },
        onJoin: async (id) => {
          settingPopup.dismiss();
          this.showSpinner();
          const result = await this.onJoin(id);
          this.hideSpinner();

          if (!result) {
            toast('join-failed');
            return;
          }
          settingPopup.clearJoin();
          toast('joined');
          guestPopup.showAtAnchor(setting);
        },
      });
      this.popups = {
        host: hostPopup,
        guest: guestPopup,
        setting: settingPopup,
      };
      setting.addEventListener('click', () => {
        const mode = this.connection?.mode;
        const popup =
          mode === 'host'
            ? hostPopup
            : mode === 'guest'
              ? guestPopup
              : settingPopup;

        if (popup.isShowing()) popup.dismiss();
        else popup.showAtAnchor(setting);
      });

      /* account data getter */
      this.initMyProfile();
    },
    onPlayerApiReady(playerApi) {
      this.queue = new Queue({
        owner: {
          id: this.connection?.id ?? '',
          ...this.me!,
        },
        getProfile: (id) => this.profiles[id],
      });
      this.playerApi = playerApi;

      this.playerApi.addEventListener(
        'onStateChange',
        this.videoStateChangeListener,
      );
      document.addEventListener('videodatachange', this.videoChangeListener);
      // a jump on the timeline of the host reaches the guests at once
      document
        .querySelector('video')
        ?.addEventListener('seeked', sendHostProgressNow);
    },
    stop() {
      setHostSender(null);
      document
        .querySelector('video')
        ?.removeEventListener('seeked', sendHostProgressNow);
      const dividers = Array.from(
        document.querySelectorAll('.music-together-divider'),
      );
      dividers.forEach((divider) => divider.remove());

      this.elements.setting?.remove();
      this.onStop();
      if (typeof this.stateInterval === 'number')
        clearInterval(this.stateInterval);
      if (this.playerApi)
        this.playerApi.removeEventListener(
          'onStateChange',
          this.videoStateChangeListener,
        );
      if (this.videoChangeListener)
        document.removeEventListener(
          'videodatachange',
          this.videoChangeListener,
        );
    },
  },
});
