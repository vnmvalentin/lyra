import { type MenuItem } from 'electron';
import {
  createMemo,
  createSignal,
  Index,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { t } from '@/i18n';
import { accents } from '@/lyra/options';

/*
 * The settings of Lyra as a page of their own instead of a menu that opens
 * on hover. Everything on it comes from the application menu as the main
 * process builds it: the same entries, the same clicks, so a plugin that
 * adds an option to its menu gets it here without a line of its own.
 *
 *  - General: the options in cards; checkboxes are switches, a choice of a
 *    few is a row of buttons, a long one a drop-down list
 *  - Plugins: one card each, with search, a filter and their options
 *  - About Lyra
 */

const TAB_STORAGE_KEY = 'lyra-settings-tab';
const TABS = ['general', 'plugins', 'about'] as const;
type Tab = (typeof TABS)[number];
type Filter = 'all' | 'on' | 'off';

/** The colours of the accent choices, as in the stylesheet of the look. */
const ACCENT_SWATCHES: Record<(typeof accents)[number], string> = {
  teal: '#2ec4b6',
  amber: '#f2a541',
  coral: '#ff6b5e',
  sky: '#5aa9ff',
  lime: '#9bd84a',
  rose: '#ff7ab8',
  mono: '#f2f3f5',
};

/** Choices longer than this become a drop-down list. */
const MAX_BUTTONS = 8;
/** Labels up to this length fit as a row of buttons. */
const SHORT_LABEL = 16;

type Run = (commandId: number) => void;

type Block =
  | { kind: 'toggle'; item: MenuItem }
  | { kind: 'action'; item: MenuItem }
  | { kind: 'choice'; items: MenuItem[] }
  | { kind: 'group'; item: MenuItem };

const visible = (item: MenuItem) => item.visible !== false;

/** Entries in the order of the menu; neighbouring radio entries are one choice. */
const blocksOf = (items: MenuItem[]): Block[] => {
  const blocks: Block[] = [];
  let broken = true;
  for (const item of items) {
    if (!visible(item)) continue;
    if (item.type === 'separator') {
      broken = true;
      continue;
    }
    const last = blocks.at(-1);
    if (item.type === 'radio') {
      if (!broken && last?.kind === 'choice') last.items.push(item);
      else blocks.push({ kind: 'choice', items: [item] });
    } else if (item.type === 'checkbox') {
      blocks.push({ kind: 'toggle', item });
    } else if (item.type === 'submenu') {
      blocks.push({ kind: 'group', item });
    } else {
      blocks.push({ kind: 'action', item });
    }
    broken = false;
  }
  return blocks;
};

/** The options: every submenu a card, the single entries together in one. */
const sectionsOf = (items: MenuItem[]) => {
  const loose: MenuItem[] = [];
  const sections: { title: string; items: MenuItem[] }[] = [];
  for (const item of items) {
    if (!visible(item) || item.type === 'separator') continue;
    if (item.type === 'submenu') {
      sections.push({ title: item.label, items: item.submenu?.items ?? [] });
    } else {
      loose.push(item);
    }
  }
  if (loose.length === 0) return sections;
  // the look first, then what belongs to the app as a whole
  return [
    ...sections.slice(0, 1),
    { title: t('lyra.settings.app'), items: loose },
    ...sections.slice(1),
  ];
};

type Plugin = {
  name: string;
  description: string;
  isNew: boolean;
  enabled: boolean;
  toggleId: number;
  options: MenuItem[];
};

/**
 * A switched-off plugin is a checkbox in the menu; a switched-on one is a
 * submenu with "Enabled" first and its own entries after it.
 */
const pluginOf = (item: MenuItem): Plugin => {
  const base = {
    name: item.label,
    description: item.toolTip ?? '',
    isNew: !!item.sublabel,
  };
  if (item.type !== 'submenu') {
    return {
      ...base,
      enabled: !!item.checked,
      toggleId: item.commandId,
      options: [],
    };
  }
  const entries = item.submenu?.items ?? [];
  const toggle =
    entries.find(
      (entry) =>
        entry.type === 'checkbox' &&
        entry.label === t('main.menu.plugins.enabled'),
    ) ?? entries[0];
  return {
    ...base,
    enabled: toggle ? !!toggle.checked : true,
    toggleId: toggle?.commandId ?? item.commandId,
    options: entries.filter((entry) => entry !== toggle),
  };
};

// only letters and digits count: "Abkürzungen (& MPRIS)" gives "AM", not "A("
const initials = (name: string) =>
  name
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

const swatchOf = (label: string) => {
  const accent = accents.find(
    (id) => t(`lyra.menu.accent.${id}`) === label,
  );
  return accent ? ACCENT_SWATCHES[accent] : null;
};

const readTab = (): Tab => {
  try {
    const stored = localStorage.getItem(TAB_STORAGE_KEY);
    if (TABS.includes(stored as Tab)) return stored as Tab;
  } catch {
    // storage blocked: starts on the first tab
  }
  return 'general';
};

const Knob = (props: { on: boolean }) => (
  <span aria-hidden="true" class="lyra-set-switch" data-on={props.on} />
);

const Chevron = () => (
  <svg aria-hidden="true" class="lyra-set-chevron" viewBox="0 0 24 24">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

const Badge = (props: { show: boolean }) => (
  <Show when={props.show}>
    <span class="lyra-set-badge">{t('main.menu.plugins.new')}</span>
  </Show>
);

const ToggleRow = (props: { item: MenuItem; run: Run }) => (
  <button
    aria-checked={!!props.item.checked}
    class="lyra-set-row"
    onClick={() => props.run(props.item.commandId)}
    role="switch"
    type="button"
  >
    <span class="lyra-set-text">
      <span class="lyra-set-label">
        {props.item.label}
        <Badge show={!!props.item.sublabel} />
      </span>
      <Show when={props.item.toolTip}>
        <span class="lyra-set-desc">{props.item.toolTip}</span>
      </Show>
    </span>
    <Knob on={!!props.item.checked} />
  </button>
);

const ActionRow = (props: { item: MenuItem; run: Run }) => (
  <button
    class="lyra-set-row"
    disabled={props.item.enabled === false}
    onClick={() => props.run(props.item.commandId)}
    type="button"
  >
    <span class="lyra-set-text">
      <span class="lyra-set-label">{props.item.label}</span>
      <Show when={props.item.toolTip}>
        <span class="lyra-set-desc">{props.item.toolTip}</span>
      </Show>
    </span>
    <Chevron />
  </button>
);

const Choice = (props: { items: MenuItem[]; run: Run }) => {
  const pick = (item: MenuItem) => {
    if (!item.checked) props.run(item.commandId);
  };
  const asButtons = () =>
    props.items.length <= MAX_BUTTONS &&
    props.items.every((item) => item.label.length <= SHORT_LABEL);

  return (
    <Switch>
      <Match when={props.items.length > MAX_BUTTONS}>
        <div class="lyra-set-row lyra-set-row-static">
          <select
            class="lyra-set-select"
            onChange={(event) => {
              const chosen = props.items.find(
                (item) => String(item.commandId) === event.currentTarget.value,
              );
              if (chosen) pick(chosen);
            }}
          >
            <Index each={props.items}>
              {(item) => (
                <option
                  selected={!!item().checked}
                  value={String(item().commandId)}
                >
                  {item().label}
                </option>
              )}
            </Index>
          </select>
        </div>
      </Match>
      <Match when={asButtons()}>
        <div class="lyra-set-row lyra-set-row-static">
          <div class="lyra-set-chips" role="radiogroup">
            <Index each={props.items}>
              {(item) => (
                <button
                  aria-checked={!!item().checked}
                  class="lyra-set-chip"
                  onClick={() => pick(item())}
                  role="radio"
                  type="button"
                >
                  <Show when={swatchOf(item().label)}>
                    {(color) => (
                      <span
                        class="lyra-set-swatch"
                        style={{ background: color() }}
                      />
                    )}
                  </Show>
                  {item().label}
                </button>
              )}
            </Index>
          </div>
        </div>
      </Match>
      <Match when={true}>
        <div role="radiogroup">
          <Index each={props.items}>
            {(item) => (
              <button
                aria-checked={!!item().checked}
                class="lyra-set-row"
                onClick={() => pick(item())}
                role="radio"
                type="button"
              >
                <span class="lyra-set-text">
                  <span class="lyra-set-label">{item().label}</span>
                </span>
                <span
                  aria-hidden="true"
                  class="lyra-set-radio"
                  data-on={!!item().checked}
                />
              </button>
            )}
          </Index>
        </div>
      </Match>
    </Switch>
  );
};

const Blocks = (props: { items: MenuItem[]; run: Run }) => {
  const blocks = createMemo(() => blocksOf(props.items));
  return (
    <Index each={blocks()}>
      {(block) => (
        <Switch>
          <Match when={block().kind === 'toggle'}>
            <ToggleRow
              item={(block() as Extract<Block, { kind: 'toggle' }>).item}
              run={props.run}
            />
          </Match>
          <Match when={block().kind === 'action'}>
            <ActionRow
              item={(block() as Extract<Block, { kind: 'action' }>).item}
              run={props.run}
            />
          </Match>
          <Match when={block().kind === 'choice'}>
            <Choice
              items={(block() as Extract<Block, { kind: 'choice' }>).items}
              run={props.run}
            />
          </Match>
          <Match when={block().kind === 'group'}>
            <div class="lyra-set-group">
              <div class="lyra-set-group-title">
                {(block() as Extract<Block, { kind: 'group' }>).item.label}
              </div>
              <Blocks
                items={
                  (block() as Extract<Block, { kind: 'group' }>).item.submenu
                    ?.items ?? []
                }
                run={props.run}
              />
            </div>
          </Match>
        </Switch>
      )}
    </Index>
  );
};

const PluginCard = (props: {
  plugin: Plugin;
  open: boolean;
  onOpen: (open: boolean) => void;
  run: Run;
}) => {
  const hasOptions = () =>
    props.plugin.enabled &&
    props.plugin.options.some(
      (entry) => visible(entry) && entry.type !== 'separator',
    );
  return (
    <article
      class="lyra-set-plugin"
      data-on={props.plugin.enabled}
      data-open={props.open && hasOptions()}
    >
      <div class="lyra-set-plugin-head">
        <span aria-hidden="true" class="lyra-set-mono">
          {initials(props.plugin.name)}
        </span>
        <span class="lyra-set-plugin-name">
          {props.plugin.name}
          <Badge show={props.plugin.isNew} />
        </span>
        <button
          aria-checked={props.plugin.enabled}
          aria-label={props.plugin.name}
          class="lyra-set-switch-button"
          onClick={() => props.run(props.plugin.toggleId)}
          role="switch"
          type="button"
        >
          <Knob on={props.plugin.enabled} />
        </button>
      </div>
      <Show when={props.plugin.description}>
        <p class="lyra-set-plugin-desc">{props.plugin.description}</p>
      </Show>
      <Show when={hasOptions()}>
        <button
          aria-expanded={props.open}
          class="lyra-set-more"
          onClick={() => props.onOpen(!props.open)}
          type="button"
        >
          {t('lyra.settings.options')}
          <Chevron />
        </button>
        <Show when={props.open}>
          <div class="lyra-set-plugin-options">
            <Blocks items={props.plugin.options} run={props.run} />
          </div>
        </Show>
      </Show>
    </article>
  );
};

export type SettingsPageProps = {
  /** The entries of the application menu (its top level). */
  items: MenuItem[];
  onClose: () => void;
  /** Runs an entry as a click in the menu would; the page then reads the menu again. */
  onRun: Run;
};

export const SettingsPage = (props: SettingsPageProps) => {
  const [tab, setTab] = createSignal<Tab>(readTab());
  const [query, setQuery] = createSignal('');
  const [filter, setFilter] = createSignal<Filter>('all');
  const [openPlugin, setOpenPlugin] = createSignal<string | null>(null);
  let sheet: HTMLDivElement | undefined;

  const chooseTab = (next: Tab) => {
    setTab(next);
    sheet?.scrollTo({ top: 0 });
    try {
      localStorage.setItem(TAB_STORAGE_KEY, next);
    } catch {
      // not kept: opens on the first tab next time
    }
  };

  const submenu = (label: string) =>
    props.items.find((item) => item.label === label)?.submenu?.items ?? [];
  const sections = createMemo(() =>
    sectionsOf(submenu(t('main.menu.options.label'))),
  );
  const plugins = createMemo(() =>
    submenu(t('main.menu.plugins.label')).filter(visible).map(pluginOf),
  );
  const aboutItems = createMemo(() => submenu(t('main.menu.about')));
  const enabledCount = () =>
    plugins().filter((plugin) => plugin.enabled).length;
  const shownPlugins = createMemo(() => {
    const words = query().trim().toLowerCase();
    return plugins().filter(
      (plugin) =>
        (filter() === 'all' || (filter() === 'on') === plugin.enabled) &&
        (!words ||
          `${plugin.name} ${plugin.description}`.toLowerCase().includes(words)),
    );
  });

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // a menu or dialog of the page closes first
    if (
      document.querySelector(
        "ytmusic-popup-container tp-yt-iron-dropdown:not([aria-hidden='true']), tp-yt-paper-dialog:not([aria-hidden='true'])",
      )
    ) {
      return;
    }
    // handled here: YouTube Music's own Escape handling (it prevents the default) stays out
    event.preventDefault();
    event.stopPropagation();
    const target = event.target as Element | null;
    if (target?.matches('.lyra-set-search input') && query()) {
      setQuery('');
      return;
    }
    props.onClose();
  };
  // going to another page in the top bar or the search leaves the settings
  const onNavigate = () => props.onClose();

  onMount(() => {
    // capture: YouTube Music's keydown listener on document runs before a bubbling one
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('yt-navigate-start', onNavigate);
    sheet?.focus({ preventScroll: true });
  });
  onCleanup(() => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('yt-navigate-start', onNavigate);
  });

  return (
    <div
      aria-label={t('lyra.settings.title')}
      class="lyra-settings"
      role="dialog"
    >
      <div class="lyra-set-sheet" ref={sheet} tabIndex={-1}>
        <header class="lyra-set-head">
          <div class="lyra-set-head-row">
            <h1 class="lyra-set-title">{t('lyra.settings.title')}</h1>
            <button
              aria-label={t('lyra.settings.close')}
              class="lyra-set-close"
              onClick={() => props.onClose()}
              title={`${t('lyra.settings.close')} (Esc)`}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <nav class="lyra-set-tabs" role="tablist">
            <Index each={TABS}>
              {(id) => (
                <button
                  aria-selected={tab() === id()}
                  class="lyra-set-tab"
                  onClick={() => chooseTab(id())}
                  role="tab"
                  type="button"
                >
                  {t(`lyra.settings.tab.${id()}`)}
                  <Show when={id() === 'plugins'}>
                    <span class="lyra-set-tab-count">
                      {enabledCount()}/{plugins().length}
                    </span>
                  </Show>
                </button>
              )}
            </Index>
          </nav>
        </header>

        <div class="lyra-set-body">
          <Switch>
            <Match when={tab() === 'general'}>
              <Index each={sections()}>
                {(section) => (
                  <section class="lyra-set-section">
                    <h2 class="lyra-set-section-title">{section().title}</h2>
                    <div class="lyra-set-card">
                      <Blocks items={section().items} run={props.onRun} />
                    </div>
                  </section>
                )}
              </Index>
            </Match>

            <Match when={tab() === 'plugins'}>
              <div class="lyra-set-toolbar">
                <label class="lyra-set-search">
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <circle cx="11" cy="11" r="6.5" />
                    <path d="M16 16l4.5 4.5" />
                  </svg>
                  <input
                    aria-label={t('lyra.settings.search')}
                    onInput={(event) => setQuery(event.currentTarget.value)}
                    placeholder={t('lyra.settings.search')}
                    type="search"
                    value={query()}
                  />
                </label>
                <div class="lyra-set-chips" role="radiogroup">
                  <Index each={['all', 'on', 'off'] as const}>
                    {(id) => (
                      <button
                        aria-checked={filter() === id()}
                        class="lyra-set-chip"
                        onClick={() => setFilter(id())}
                        role="radio"
                        type="button"
                      >
                        {t(`lyra.settings.filter.${id()}`)}
                      </button>
                    )}
                  </Index>
                </div>
                <span class="lyra-set-count">
                  {t('lyra.settings.count', {
                    on: enabledCount(),
                    total: plugins().length,
                  })}
                </span>
              </div>
              <Show
                fallback={
                  <p class="lyra-set-empty">
                    {query().trim()
                      ? t('lyra.settings.empty', { query: query().trim() })
                      : t('lyra.settings.empty-filter')}
                  </p>
                }
                when={shownPlugins().length > 0}
              >
                <div class="lyra-set-plugins">
                  <Index each={shownPlugins()}>
                    {(plugin) => (
                      <PluginCard
                        onOpen={(open) =>
                          setOpenPlugin(open ? plugin().name : null)
                        }
                        open={openPlugin() === plugin().name}
                        plugin={plugin()}
                        run={props.onRun}
                      />
                    )}
                  </Index>
                </div>
              </Show>
            </Match>

            <Match when={tab() === 'about'}>
              <section class="lyra-set-section">
                <div class="lyra-set-card">
                  <Blocks items={aboutItems()} run={props.onRun} />
                </div>
              </section>
            </Match>
          </Switch>
        </div>
      </div>
    </div>
  );
};
