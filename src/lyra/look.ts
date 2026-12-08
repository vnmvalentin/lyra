/*
 * The look of Lyra: its stylesheet and the top bar. It is part of the app and
 * always on; what can be chosen (accent colour, tabs) is in the settings.
 */
import { cleanLook, LOOK_CHANGED, type LookOptions } from './options';
import { mountShell, setTabsEnabled } from './shell';
import style from './style.css?inline';

/** The stylesheet is scoped to these attributes, see style.css. */
const apply = (look: LookOptions) => {
  const root = document.documentElement;
  root.setAttribute('data-lyra', '');
  root.setAttribute('data-lyra-accent', look.accent);
  setTabsEnabled(look.tabs);
  // The page measures the player bar on resize; its height changes here.
  window.dispatchEvent(new Event('resize'));
};

/** The top bar of the page is built a moment after the app starts. */
const mountShellWhenReady = () => {
  if (mountShell()) return;
  let tries = 0;
  const timer = setInterval(() => {
    tries += 1;
    if (mountShell() || tries > 240) clearInterval(timer);
  }, 250);
};

let started = false;

export const startLook = () => {
  // Sign-in and consent pages of the provider are shown in the same window;
  // they keep their own look, the stylesheet is made for the player only.
  if (started || location.hostname !== 'music.youtube.com') return;
  started = true;

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(style);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

  apply(
    cleanLook(
      window.mainConfig.get('options.accent'),
      window.mainConfig.get('options.tabs'),
    ),
  );
  window.ipcRenderer.on(LOOK_CHANGED, (_event, look: LookOptions) => {
    apply(cleanLook(look?.accent, look?.tabs));
  });
  mountShellWhenReady();
};
