import { t } from '@/i18n';
import { ElementFromHtml } from '@/plugins/utils/renderer';

import statusHTML from '../templates/status.html?raw';

import type { Profile } from '../types';

export const createStatus = (options: { users: boolean }) => {
  const element = ElementFromHtml(statusHTML);
  const icon = document.querySelector<HTMLImageElement>(
    'ytmusic-settings-button img',
  );

  const profile = element.querySelector<HTMLImageElement>(
    '.music-together-profile',
  )!;
  const statusLabel = element.querySelector<HTMLSpanElement>(
    '#music-together-status-label',
  )!;
  const users = element.querySelector<HTMLElement>('.music-together-users')!;
  // nobody is connected before a session exists
  if (!options.users) users.remove();

  profile.src = icon?.src ?? '';

  const setStatus = (status: 'disconnected' | 'host' | 'guest') => {
    statusLabel.textContent = t(`plugins.music-together.menu.status.${status}`);
    statusLabel.dataset.status = status;
  };

  const setProfile = (src: string) => {
    profile.src = src;
  };

  const setUsers = (list: Profile[]) => {
    const container = users.querySelector<HTMLDivElement>(
      '.music-together-user-container',
    )!;
    const empty = users.querySelector<HTMLElement>('.music-together-empty')!;
    for (const child of Array.from(container.children)) {
      if (child !== empty) child.remove();
    }

    empty.style.display = list.length === 0 ? 'block' : 'none';

    for (const user of list) {
      const img = document.createElement('img');
      img.classList.add('music-together-profile');
      img.src = user.thumbnail ?? '';
      img.title = user.name;
      img.alt = `${user.name} (${user.id})`;

      container.append(img);
    }
  };

  return {
    element,
    setStatus,
    setUsers,
    setProfile,
  };
};
