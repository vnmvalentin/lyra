import {
  createSignal,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { css } from 'solid-styled-components';

import { cacheNoArgs } from '@/providers/decorators';

import { Panel } from './Panel';

const buttonStyle = cacheNoArgs(
  () => css`
    -webkit-app-region: no-drag;

    width: 36px;
    height: 36px;
    padding: 0;

    display: grid;
    place-items: center;

    background: transparent;
    color: var(--ly-muted, #9aa0a8);
    border: none;
    border-radius: 50%;
    outline: none;
    cursor: pointer;

    transition:
      color 0.12s,
      background 0.12s;

    &:hover,
    &[data-open='true'] {
      color: var(--ly-text, #f2f3f5);
      background: rgba(255, 255, 255, 0.08);
    }
    &:focus-visible {
      outline: 2px solid var(--ly-accent, #2ec4b6);
      outline-offset: -2px;
    }
  `,
);

export type CompactMenuProps = {
  label: string;
  /** The entries of the application menu, rendered by the title bar. */
  children: JSX.Element;
};

/**
 * The application menu as one button in the top bar of the page instead of
 * a row of its own above it. Used by the Lyra look, see TitleBar.
 */
export const CompactMenu = (props: CompactMenuProps) => {
  const [host, setHost] = createSignal<HTMLElement | null>(null);
  const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
  const [open, setOpen] = createSignal(false);

  let timer: ReturnType<typeof setInterval> | undefined;
  const holder = document.createElement('div');
  holder.id = 'lyra-app-menu';

  // The top bar of the page is built a moment after the app starts.
  const place = () => {
    const right = document.querySelector('ytmusic-nav-bar > .right-content');
    if (!right) return false;
    // in front of the account picture
    const account = right.querySelector(':scope > ytmusic-settings-button');
    right.insertBefore(holder, account);
    setHost(holder);
    return true;
  };

  const closeOnOutsideClick = (event: MouseEvent) => {
    if (
      event.target instanceof Element &&
      !event.target.closest('#lyra-app-menu, ul[data-ytmd-sub-panel]')
    ) {
      setOpen(false);
    }
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(false);
  };

  onMount(() => {
    if (!place()) {
      timer = setInterval(() => {
        if (place()) clearInterval(timer);
      }, 250);
    }
    document.body.addEventListener('click', closeOnOutsideClick);
    window.addEventListener('keydown', closeOnEscape);
  });

  onCleanup(() => {
    clearInterval(timer);
    document.body.removeEventListener('click', closeOnOutsideClick);
    window.removeEventListener('keydown', closeOnEscape);
    holder.remove();
  });

  return (
    <Show when={host()}>
      {(mount) => (
        <Portal mount={mount()}>
          <button
            aria-expanded={open()}
            aria-haspopup="menu"
            aria-label={props.label}
            class={buttonStyle()}
            data-open={open()}
            onClick={() => setOpen(!open())}
            ref={setAnchor}
            title={props.label}
            type="button"
          >
            <svg
              fill="none"
              height={20}
              stroke="currentColor"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="1.8"
              viewBox="0 0 24 24"
              width={20}
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z" />
            </svg>
          </button>
          <Panel
            anchor={anchor()}
            offset={{ mainAxis: 8 }}
            open={open()}
            placement={'bottom-end'}
          >
            {props.children}
          </Panel>
        </Portal>
      )}
    </Show>
  );
};
