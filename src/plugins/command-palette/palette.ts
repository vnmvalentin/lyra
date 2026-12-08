/*
 * The command palette (renderer): one field that finds playback actions,
 * pages, playlists and every entry of the application menu.
 */
import { t } from '@/i18n';

export type MenuEntry = {
  id: number;
  label: string;
  path: string[];
  /** undefined for plain entries, otherwise the state of the tick */
  checked?: boolean;
};

export type Source = {
  menu: () => Promise<unknown>;
  run: (id: number) => Promise<unknown>;
};

type Command = {
  label: string;
  /** shown small on the right: where the entry comes from */
  hint: string;
  checked?: boolean;
  /** lower-case text the query is matched against */
  haystack: string;
  run: () => void;
};

type YtmApp = HTMLElement & { navigate?: (browseId: string) => void };
type SearchBox = HTMLElement & {
  setQuery?: (query: string) => void;
  navigateToQueryResults?: () => void;
};
type Player = HTMLElement & {
  isMuted?: () => boolean;
  mute?: () => void;
  unMute?: () => void;
};

const MAX_SHOWN = 40;

let root: HTMLElement | null = null;
let onKey: ((event: KeyboardEvent) => void) | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const navigate = (browseId: string) =>
  document.querySelector<YtmApp>('ytmusic-app')?.navigate?.(browseId);

const click = (selector: string) =>
  document.querySelector<HTMLElement>(selector)?.click();

const command = (
  label: string,
  hint: string,
  run: () => void,
  checked?: boolean,
  extra = '',
): Command => ({
  label,
  hint,
  run,
  checked,
  haystack: `${label} ${hint} ${extra}`.toLowerCase(),
});

const playbackCommands = (): Command[] => {
  const hint = t('plugins.command-palette.group.playback');
  const bar = 'ytmusic-player-bar';
  return [
    command(t('plugins.command-palette.action.play-pause'), hint, () =>
      click(`${bar} #play-pause-button`),
    ),
    command(t('plugins.command-palette.action.next'), hint, () =>
      click(`${bar} .next-button`),
    ),
    command(t('plugins.command-palette.action.previous'), hint, () =>
      click(`${bar} .previous-button`),
    ),
    command(t('plugins.command-palette.action.shuffle'), hint, () =>
      click(`${bar} .shuffle`),
    ),
    command(t('plugins.command-palette.action.repeat'), hint, () =>
      click(`${bar} .repeat`),
    ),
    command(t('plugins.command-palette.action.mute'), hint, () => {
      const player = document.querySelector<Player>('#movie_player');
      if (player?.isMuted?.()) player.unMute?.();
      else player?.mute?.();
    }),
  ];
};

const pageCommands = (): Command[] => {
  const hint = t('plugins.command-palette.group.page');
  const pages = [
    command(t('plugins.command-palette.page.home'), hint, () =>
      navigate('FEmusic_home'),
    ),
    command(t('plugins.command-palette.page.library'), hint, () =>
      navigate('FEmusic_library_landing'),
    ),
    command(t('plugins.command-palette.page.explore'), hint, () =>
      navigate('FEmusic_explore'),
    ),
  ];
  // only while the listening stats plugin is on
  if (document.getElementById('lyra-stats-button')) {
    pages.push(
      command(t('plugins.command-palette.page.stats'), hint, () =>
        document.dispatchEvent(new Event('lyra:open-stats')),
      ),
    );
  }
  return pages;
};

type GuideEntry = HTMLElement & {
  data?: {
    formattedTitle?: { runs?: { text?: string }[] };
    navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
  };
};

const playlistCommands = (): Command[] => {
  const hint = t('plugins.command-palette.group.playlist');
  const seen = new Set<string>();
  const commands: Command[] = [];
  for (const entry of document.querySelectorAll<GuideEntry>(
    'ytmusic-guide-entry-renderer',
  )) {
    const id = entry.data?.navigationEndpoint?.browseEndpoint?.browseId;
    const title = entry.data?.formattedTitle?.runs?.[0]?.text;
    if (!id || !title || id.startsWith('FEmusic_') || seen.has(id)) continue;
    seen.add(id);
    commands.push(command(title, hint, () => navigate(id)));
  }
  return commands;
};

const isMenuEntries = (value: unknown): value is MenuEntry[] =>
  Array.isArray(value) &&
  value.every(
    (entry: unknown) =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as MenuEntry).id === 'number' &&
      typeof (entry as MenuEntry).label === 'string' &&
      Array.isArray((entry as MenuEntry).path),
  );

const search = (query: string) => {
  const box = document.querySelector<SearchBox>('ytmusic-search-box');
  if (!box?.setQuery || !box.navigateToQueryResults) return;
  box.setQuery(query);
  box.navigateToQueryResults();
};

/** Every word of the query has to appear; entries starting with it first. */
const filter = (commands: Command[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  const first = words[0];
  return commands
    .filter((entry) => words.every((word) => entry.haystack.includes(word)))
    .map((entry, index) => ({
      entry,
      index,
      rank: entry.haystack.startsWith(first)
        ? 0
        : entry.label.toLowerCase().includes(first)
          ? 1
          : 2,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ entry }) => entry);
};

export const closePalette = () => {
  if (onKey) window.removeEventListener('keydown', onKey, true);
  onKey = null;
  root?.remove();
  root = null;
};

export const togglePalette = (source: Source) => {
  if (root) {
    closePalette();
    return;
  }

  const backdrop = el('div');
  backdrop.id = 'lyra-palette';
  const panel = el('div', 'lyra-palette-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', t('plugins.command-palette.name'));

  const input = el('input');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = t('plugins.command-palette.placeholder');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'lyra-palette-list');

  const list = el('ul');
  list.id = 'lyra-palette-list';
  list.setAttribute('role', 'listbox');
  const foot = el(
    'div',
    'lyra-palette-foot',
    t('plugins.command-palette.keys'),
  );
  panel.append(input, list, foot);
  backdrop.append(panel);

  let commands = [...playbackCommands(), ...pageCommands(), ...playlistCommands()];
  let shown: Command[] = [];
  let active = 0;

  const run = (entry: Command | undefined) => {
    if (!entry) return;
    closePalette();
    try {
      entry.run();
    } catch (error) {
      console.error('[command-palette]', error);
    }
  };

  const mark = () => {
    [...list.children].forEach((row, index) => {
      const selected = index === active;
      row.setAttribute('aria-selected', String(selected));
      if (selected) row.scrollIntoView({ block: 'nearest' });
    });
  };

  const render = () => {
    const query = input.value.trim();
    shown = filter(commands, query).slice(0, MAX_SHOWN);
    if (query) {
      shown.push(
        command(
          t('plugins.command-palette.search', { query }),
          t('plugins.command-palette.group.search'),
          () => search(query),
        ),
      );
    }
    active = Math.min(active, Math.max(shown.length - 1, 0));

    list.replaceChildren(
      ...shown.map((entry, index) => {
        const row = el('li');
        row.setAttribute('role', 'option');
        row.append(el('span', 'lyra-palette-label', entry.label));
        if (entry.checked !== undefined) {
          row.append(
            el(
              'span',
              `lyra-palette-state${entry.checked ? ' is-on' : ''}`,
              t(`plugins.command-palette.state.${entry.checked ? 'on' : 'off'}`),
            ),
          );
        }
        row.append(el('span', 'lyra-palette-hint', entry.hint));
        row.addEventListener('mousemove', () => {
          if (active === index) return;
          active = index;
          mark();
        });
        row.addEventListener('click', () => run(entry));
        return row;
      }),
    );
    mark();
  };

  input.addEventListener('input', () => {
    active = 0;
    render();
  });
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closePalette();
  });

  onKey = (event) => {
    // the page has its own shortcuts (space, arrows …); none of them may
    // fire while the palette is open
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      closePalette();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (shown.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = (active + step + shown.length) % shown.length;
      mark();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(shown[active]);
    } else if (
      event.key.toLowerCase() === 'k' &&
      (event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault();
      closePalette();
    }
  };
  window.addEventListener('keydown', onKey, true);

  document.body.append(backdrop);
  root = backdrop;
  render();
  input.focus();

  // the application menu arrives a moment later
  source
    .menu()
    .then((entries) => {
      if (root !== backdrop || !isMenuEntries(entries)) return;
      commands = [
        ...commands,
        ...entries.map((entry) =>
          command(
            entry.label,
            entry.path.join(' › '),
            () => {
              source.run(entry.id).catch((error: unknown) => {
                console.error('[command-palette]', error);
              });
            },
            entry.checked,
          ),
        ),
      ];
      render();
    })
    .catch((error: unknown) => console.error('[command-palette]', error));
};
