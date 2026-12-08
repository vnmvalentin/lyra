/*
 * The parts of the Music Together menu that are more than a line to click:
 * the field to join a session, the session id with its copy button and the
 * choice of what guests may do.
 */
import { t } from '@/i18n';

import type { Permission } from '../types';

const PERMISSIONS: Permission[] = ['host-only', 'playlist', 'all'];

/** Keys typed in a field must not reach the menu or the player (space!). */
const keepKeys = (input: HTMLElement) => {
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    input.addEventListener(type, (event) => event.stopPropagation());
  }
};

export const createJoinRow = (onJoin: (id: string) => void) => {
  const element = document.createElement('form');
  element.className = 'music-together-join';

  const input = document.createElement('input');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = t('plugins.music-together.menu.join-placeholder');
  input.setAttribute('aria-label', input.placeholder);
  keepKeys(input);

  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = t('plugins.music-together.menu.join-button');
  button.disabled = true;

  input.addEventListener('input', () => {
    button.disabled = input.value.trim() === '';
  });
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    const id = input.value.trim();
    if (id) onJoin(id);
  });
  element.append(input, button);

  return {
    element,
    clear: () => {
      input.value = '';
      button.disabled = true;
    },
  };
};

export const createIdRow = (onCopy: () => void) => {
  const element = document.createElement('div');
  element.className = 'music-together-id';

  const label = document.createElement('span');
  label.className = 'music-together-label';
  label.textContent = t('plugins.music-together.menu.session-id');

  const row = document.createElement('div');
  row.className = 'music-together-id-row';
  const value = document.createElement('code');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = t('plugins.music-together.menu.copy');
  button.addEventListener('click', onCopy);
  row.append(value, button);
  element.append(label, row);

  return {
    element,
    setId: (id: string) => {
      value.textContent = id;
      value.title = id;
    },
  };
};

export const createPermissionRow = (
  onChange?: (permission: Permission) => void,
) => {
  const element = document.createElement('div');
  element.className = 'music-together-permission';

  const label = document.createElement('span');
  label.className = 'music-together-label';
  label.textContent = t('plugins.music-together.menu.guests-may');

  const group = document.createElement('div');
  group.className = 'music-together-segments';
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label.textContent);

  const hint = document.createElement('span');
  hint.className = 'music-together-hint';

  const buttons = PERMISSIONS.map((permission) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.textContent = t(
      `plugins.music-together.menu.permission-short.${permission}`,
    );
    // a guest sees the choice of the host and cannot change it
    button.disabled = !onChange;
    button.addEventListener('click', () => onChange?.(permission));
    group.append(button);
    return button;
  });
  element.append(label, group, hint);

  return {
    element,
    setPermission: (current: Permission) => {
      buttons.forEach((button, index) => {
        button.setAttribute(
          'aria-checked',
          String(PERMISSIONS[index] === current),
        );
      });
      hint.textContent = t(`plugins.music-together.menu.permission.${current}`);
    },
  };
};
