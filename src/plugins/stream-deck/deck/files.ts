/*
 * Everything the Stream Deck software needs to know about the Lyra keys:
 * the list of actions, their pictures, the manifest and the German names.
 * All of it is text, so the plugin folder can be written without a build step.
 */
export const DECK_UUID = 'app.lyra.desktop';
export const DECK_FOLDER = `${DECK_UUID}.sdPlugin`;

/** Colours of the key pictures: the Lyra look, see src/lyra/style.css. */
const KEY_BG = '#14171a';
const KEY_FG = '#f2f4f5';
const KEY_ON = '#2ec4b6';
/** The action list of the Stream Deck software wants plain light glyphs. */
const LIST_FG = '#d8d8d8';

const SPEAKER = 'M3 9v6h4l5 5V4L7 9H3z';
const GLYPH = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  next: 'M6 6l8.5 6L6 18zM16 6h2v12h-2z',
  previous: 'M18 6l-8.5 6L18 18zM6 6h2v12H6z',
  volumeup: `${SPEAKER}M14 11h3V8h2v3h3v2h-3v3h-2v-3h-3z`,
  volumedown: `${SPEAKER}M14 11h8v2h-8z`,
  sound: `${SPEAKER}M16.5 12A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z`,
  muted: `${SPEAKER}M14.6 9.4L16 8l2.5 2.5L21 8l1.4 1.4-2.5 2.6 2.5 2.6L21 16l-2.5-2.5L16 16l-1.4-1.4 2.5-2.6z`,
  like: 'M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z',
  shuffle:
    'M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
  repeatone:
    'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z',
  note: 'M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z',
} as const;
type Glyph = keyof typeof GLYPH;

type State = {
  glyph: Glyph;
  /** drawn in the accent colour: the thing is switched on */
  on?: boolean;
  name: { en: string; de: string };
};
type Action = {
  id: string;
  name: { en: string; de: string };
  tooltip: { en: string; de: string };
  states: State[];
  /** has settings of its own next to computer and port */
  ownSettings?: boolean;
};

export const ACTIONS: Action[] = [
  {
    id: 'playpause',
    name: { en: 'Play / Pause', de: 'Wiedergabe / Pause' },
    tooltip: {
      en: 'Starts or pauses the music. The key shows what a press will do.',
      de: 'Startet oder pausiert die Musik. Die Taste zeigt, was ein Druck bewirkt.',
    },
    states: [
      { glyph: 'play', name: { en: 'Paused', de: 'Pausiert' } },
      { glyph: 'pause', name: { en: 'Playing', de: 'Läuft' } },
    ],
  },
  {
    id: 'next',
    name: { en: 'Next song', de: 'Nächstes Lied' },
    tooltip: { en: 'Skips to the next song.', de: 'Springt zum nächsten Lied.' },
    states: [{ glyph: 'next', name: { en: 'Next', de: 'Weiter' } }],
  },
  {
    id: 'previous',
    name: { en: 'Previous song', de: 'Vorheriges Lied' },
    tooltip: {
      en: 'Goes back to the previous song.',
      de: 'Springt zum vorherigen Lied.',
    },
    states: [{ glyph: 'previous', name: { en: 'Previous', de: 'Zurück' } }],
  },
  {
    id: 'volumeup',
    name: { en: 'Volume up', de: 'Lauter' },
    tooltip: {
      en: 'Raises the volume by the step you set (default 5 %).',
      de: 'Hebt die Lautstärke um den eingestellten Schritt (Standard 5 %).',
    },
    states: [{ glyph: 'volumeup', name: { en: 'Louder', de: 'Lauter' } }],
    ownSettings: true,
  },
  {
    id: 'volumedown',
    name: { en: 'Volume down', de: 'Leiser' },
    tooltip: {
      en: 'Lowers the volume by the step you set (default 5 %).',
      de: 'Senkt die Lautstärke um den eingestellten Schritt (Standard 5 %).',
    },
    states: [{ glyph: 'volumedown', name: { en: 'Quieter', de: 'Leiser' } }],
    ownSettings: true,
  },
  {
    id: 'mute',
    name: { en: 'Mute', de: 'Stumm' },
    tooltip: {
      en: 'Mutes Lyra or turns the sound back on.',
      de: 'Schaltet Lyra stumm oder den Ton wieder an.',
    },
    states: [
      { glyph: 'sound', name: { en: 'Sound on', de: 'Ton an' } },
      { glyph: 'muted', on: true, name: { en: 'Muted', de: 'Stumm' } },
    ],
  },
  {
    id: 'like',
    name: { en: 'Like', de: 'Gefällt mir' },
    tooltip: {
      en: 'Likes the current song; a second press takes the like back.',
      de: 'Markiert das laufende Lied mit „Gefällt mir“; ein zweiter Druck nimmt es zurück.',
    },
    states: [
      { glyph: 'like', name: { en: 'Not liked', de: 'Nicht markiert' } },
      { glyph: 'like', on: true, name: { en: 'Liked', de: 'Gefällt mir' } },
    ],
  },
  {
    id: 'shuffle',
    name: { en: 'Shuffle', de: 'Zufallswiedergabe' },
    tooltip: {
      en: 'Shuffles the queue.',
      de: 'Mischt die Warteschlange.',
    },
    states: [
      { glyph: 'shuffle', name: { en: 'Off', de: 'Aus' } },
      { glyph: 'shuffle', on: true, name: { en: 'On', de: 'An' } },
    ],
  },
  {
    id: 'repeat',
    name: { en: 'Repeat', de: 'Wiederholen' },
    tooltip: {
      en: 'Switches between no repeat, repeat all and repeat one song.',
      de: 'Wechselt zwischen aus, alles wiederholen und ein Lied wiederholen.',
    },
    states: [
      { glyph: 'repeat', name: { en: 'Off', de: 'Aus' } },
      { glyph: 'repeat', on: true, name: { en: 'All', de: 'Alles' } },
      { glyph: 'repeatone', on: true, name: { en: 'One song', de: 'Ein Lied' } },
    ],
  },
  {
    id: 'nowplaying',
    name: { en: 'Now playing', de: 'Läuft gerade' },
    tooltip: {
      en: 'Shows the cover of the current song. A press starts or pauses.',
      de: 'Zeigt das Cover des laufenden Lieds. Ein Druck startet oder pausiert.',
    },
    states: [{ glyph: 'note', name: { en: 'Song', de: 'Lied' } }],
    ownSettings: true,
  },
];

const keySvg = (glyph: Glyph, on = false) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">' +
  `<rect width="144" height="144" fill="${KEY_BG}"/>` +
  `<path transform="translate(36 36) scale(3)" fill="${on ? KEY_ON : KEY_FG}" d="${GLYPH[glyph]}"/>` +
  '</svg>';
const listSvg = (glyph: Glyph) =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24">' +
  `<path fill="${LIST_FG}" d="${GLYPH[glyph]}"/></svg>`;

const page = (script: string) =>
  `<!doctype html>\n<html>\n  <head>\n    <meta charset="utf-8" />\n    <title>Lyra</title>\n  </head>\n  <body>\n    <script src="${script}"></script>\n  </body>\n</html>\n`;

/**
 * The text files of the plugin folder, path -> content. The two icons of the
 * plugin itself are pictures and are copied by the caller.
 */
export const deckFiles = (
  version: string,
  pluginJs: string,
  inspectorHtml: string,
): Record<string, string> => {
  const files: Record<string, string> = {
    'plugin.html': page('plugin.js'),
    'plugin.js': pluginJs,
    'inspector.html': inspectorHtml,
    'images/category.svg': listSvg('note'),
  };

  const actions = ACTIONS.map((action) => {
    files[`images/${action.id}.svg`] = listSvg(action.states[0].glyph);
    action.states.forEach((state, index) => {
      files[`images/${action.id}_${index}.svg`] = keySvg(state.glyph, state.on);
    });
    return {
      Name: action.name.en,
      Tooltip: action.tooltip.en,
      UUID: `${DECK_UUID}.${action.id}`,
      Icon: `images/${action.id}`,
      PropertyInspectorPath: 'inspector.html',
      // the plugin sets the state from what Lyra reports, not from presses
      DisableAutomaticStates: true,
      SupportedInMultiActions: true,
      Controllers: ['Keypad'],
      States: action.states.map((state, index) => ({
        Image: `images/${action.id}_${index}`,
        Name: state.name.en,
        TitleAlignment: 'bottom',
        FontSize: 11,
      })),
    };
  });

  // The Stream Deck software only takes a version of four numbers.
  const numbers = version.split(/[^0-9]+/).filter(Boolean).slice(0, 3);
  while (numbers.length < 3) numbers.push('0');

  files['manifest.json'] = JSON.stringify(
    {
      $schema: 'https://schemas.elgato.com/streamdeck/plugins/manifest.json',
      Name: 'Lyra',
      Category: 'Lyra',
      CategoryIcon: 'images/category',
      Description:
        'Controls the Lyra music player: play, pause, skip, volume, like, shuffle, repeat and the cover of the current song.',
      UUID: DECK_UUID,
      Author: 'Lyra',
      URL: 'https://github.com/vnmvalentin/lyra',
      Icon: 'images/plugin',
      CodePath: 'plugin.html',
      Version: `${numbers.join('.')}.0`,
      SDKVersion: 2,
      Software: { MinimumVersion: '6.4' },
      OS: [
        { Platform: 'windows', MinimumVersion: '10' },
        { Platform: 'mac', MinimumVersion: '12' },
      ],
      Actions: actions,
    },
    null,
    2,
  );

  const german: Record<string, unknown> = {
    Name: 'Lyra',
    Category: 'Lyra',
    Description:
      'Steuert den Musikplayer Lyra: Wiedergabe, Pause, Lied wechseln, Lautstärke, Gefällt mir, Zufall, Wiederholen und das Cover des laufenden Lieds.',
  };
  for (const action of ACTIONS) {
    german[`${DECK_UUID}.${action.id}`] = {
      Name: action.name.de,
      Tooltip: action.tooltip.de,
      States: action.states.map((state) => ({ Name: state.name.de })),
    };
  }
  files['de.json'] = JSON.stringify(german, null, 2);

  return files;
};
