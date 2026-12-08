/*
 * Lyra for Stream Deck. This file does not run in Lyra: Lyra copies it into
 * the plugin folder of the Stream Deck software, which loads it in a page of
 * its own. From there it talks to Lyra over the local API (api-server).
 * Plain browser JavaScript on purpose: it is copied as it is, without a build.
 */
/* oxlint-disable */
const PREFIX = 'app.lyra.desktop.';
const POLL_MS = 1000;

let socket = null;
let pluginUuid = '';
let globals = { host: '127.0.0.1', port: 26538, token: '' };
/** keys on the deck right now: context -> { action, settings } */
const keys = new Map();
/** what Lyra reported last, to send only changes to the deck */
const shown = new Map();
let polling = false;

const send = (message) => {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
};
const base = () =>
  `http://${globals.host || '127.0.0.1'}:${Number(globals.port) || 26538}`;

/** One call to Lyra. Asks for access once when Lyra wants a token. */
async function call(method, path, body, mayAsk = true) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (globals.token) headers.Authorization = `Bearer ${globals.token}`;
  const response = await fetch(base() + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if ((response.status === 401 || response.status === 403) && mayAsk) {
    // Lyra shows a question on its side: may the Stream Deck connect?
    const auth = await fetch(`${base()}/auth/streamdeck`, { method: 'POST' });
    if (!auth.ok) throw new Error('access denied');
    const data = await auth.json();
    globals = { ...globals, token: data.accessToken || '' };
    send({ event: 'setGlobalSettings', context: pluginUuid, payload: globals });
    return call(method, path, body, false);
  }
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/* ---- what a key shows ---- */
const setState = (context, state) => {
  const key = `${context}:state`;
  if (shown.get(key) === state) return;
  shown.set(key, state);
  send({ event: 'setState', context, payload: { state } });
};
const setTitle = (context, title) => {
  const key = `${context}:title`;
  if (shown.get(key) === title) return;
  shown.set(key, title);
  send({ event: 'setTitle', context, payload: { title, target: 0 } });
};
const setImage = (context, image) => {
  const key = `${context}:image`;
  if (shown.get(key) === image) return;
  shown.set(key, image);
  // no image: back to the picture of the action
  send({ event: 'setImage', context, payload: { image, target: 0 } });
};

/** Breaks a song title into the few short lines a key has room for. */
const wrap = (text, perLine = 9, lines = 3) => {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= perLine) line += ' ' + word;
    else {
      out.push(line);
      line = word;
    }
    if (out.length === lines) break;
  }
  if (line && out.length < lines) out.push(line);
  return out.map((part) => part.slice(0, perLine + 2)).join('\n');
};

/** The cover as a picture for a key; null when it cannot be loaded. */
let coverUrl = '';
let coverData = null;
async function cover(url) {
  if (!url) return null;
  if (url === coverUrl) return coverData;
  coverUrl = url;
  coverData = null;
  try {
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = 144;
    canvas.height = 144;
    const side = Math.min(bitmap.width, bitmap.height);
    canvas
      .getContext('2d')
      .drawImage(
        bitmap,
        (bitmap.width - side) / 2,
        (bitmap.height - side) / 2,
        side,
        side,
        0,
        0,
        144,
        144,
      );
    coverData = canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    coverData = null; // the image server does not allow reading it: no cover
  }
  return coverData;
}

/* ---- keep the keys in step with Lyra ---- */
const NEEDS = {
  playpause: ['song'],
  nowplaying: ['song'],
  mute: ['volume'],
  like: ['like'],
  shuffle: ['shuffle'],
  repeat: ['repeat'],
};
const SOURCES = {
  song: '/api/v1/song',
  volume: '/api/v1/volume',
  like: '/api/v1/like-state',
  shuffle: '/api/v1/shuffle',
  repeat: '/api/v1/repeat-mode',
};

async function poll() {
  if (polling || keys.size === 0) return;
  polling = true;
  try {
    const wanted = new Set();
    for (const { action } of keys.values()) {
      for (const need of NEEDS[action] || []) wanted.add(need);
    }
    const data = {};
    await Promise.all(
      [...wanted].map(async (name) => {
        try {
          data[name] = await call('GET', SOURCES[name], undefined, false);
        } catch {
          data[name] = undefined; // Lyra is closed or busy: keys stay as they are
        }
      }),
    );

    for (const [context, { action, settings }] of keys) {
      if (action === 'playpause' && data.song !== undefined) {
        // state 0 shows "play", state 1 shows "pause"
        setState(context, data.song && data.song.isPaused === false ? 1 : 0);
      }
      if (action === 'nowplaying' && data.song !== undefined) {
        const song = data.song;
        const image =
          song && settings.cover !== false ? await cover(song.imageSrc) : null;
        setImage(context, image || '');
        setTitle(
          context,
          song && !image ? wrap(song.title) : '',
        );
      }
      if (action === 'mute' && data.volume) {
        setState(context, data.volume.isMuted ? 1 : 0);
      }
      if (action === 'like' && data.like) {
        setState(context, data.like.state === 'LIKE' ? 1 : 0);
      }
      if (action === 'shuffle' && data.shuffle) {
        setState(context, data.shuffle.state ? 1 : 0);
      }
      if (action === 'repeat' && data.repeat) {
        const mode = data.repeat.mode;
        setState(context, mode === 'ONE' ? 2 : mode === 'ALL' ? 1 : 0);
      }
    }
  } finally {
    polling = false;
  }
}

/* ---- a key was pressed ---- */
const step = (settings) => {
  const value = Number(settings && settings.step);
  return Number.isFinite(value) && value > 0 ? Math.min(50, value) : 5;
};
const PRESS = {
  playpause: () => call('POST', '/api/v1/toggle-play'),
  nowplaying: () => call('POST', '/api/v1/toggle-play'),
  next: () => call('POST', '/api/v1/next'),
  previous: () => call('POST', '/api/v1/previous'),
  volumeup: (settings) =>
    call('POST', `/api/v1/volume/up?amount=${step(settings)}`),
  volumedown: (settings) =>
    call('POST', `/api/v1/volume/down?amount=${step(settings)}`),
  mute: () => call('POST', '/api/v1/toggle-mute'),
  like: () => call('POST', '/api/v1/like'),
  shuffle: () => call('POST', '/api/v1/shuffle'),
  repeat: () => call('POST', '/api/v1/switch-repeat', { iteration: 1 }),
};

async function press(context) {
  const key = keys.get(context);
  if (!key || !PRESS[key.action]) return;
  try {
    await PRESS[key.action](key.settings);
    // multi-state keys flip by themselves on a press; put the truth back
    shown.delete(`${context}:state`);
    setTimeout(poll, 150);
  } catch {
    shown.delete(`${context}:state`);
    send({ event: 'showAlert', context });
    setTimeout(poll, 150);
  }
}

/* ---- connection to the Stream Deck software ---- */
// Called by the Stream Deck software when it loads the plugin.
function connectElgatoStreamDeckSocket(port, uuid, registerEvent) {
  pluginUuid = uuid;
  socket = new WebSocket(`ws://127.0.0.1:${port}`);
  socket.onopen = () => {
    send({ event: registerEvent, uuid });
    send({ event: 'getGlobalSettings', context: uuid });
  };
  socket.onmessage = (message) => {
    const data = JSON.parse(message.data);
    const action = String(data.action || '').replace(PREFIX, '');
    const settings = (data.payload && data.payload.settings) || {};
    switch (data.event) {
      case 'didReceiveGlobalSettings':
        globals = { ...globals, ...settings };
        break;
      case 'willAppear':
        keys.set(data.context, { action, settings });
        poll();
        break;
      case 'willDisappear':
        keys.delete(data.context);
        for (const name of [...shown.keys()]) {
          if (name.startsWith(`${data.context}:`)) shown.delete(name);
        }
        break;
      case 'didReceiveSettings':
        if (keys.has(data.context)) keys.set(data.context, { action, settings });
        break;
      case 'keyUp':
        press(data.context);
        break;
      default:
        break;
    }
  };
  setInterval(poll, POLL_MS);
}
window.connectElgatoStreamDeckSocket = connectElgatoStreamDeckSocket;
