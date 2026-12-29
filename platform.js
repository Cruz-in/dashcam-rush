// CrazyGames, when the game is running there (or on your own machine). Anywhere else this does
// nothing: their kit is not even downloaded, and saves stay in the browser.
let sdk = null;
if (/(^|\.)crazygames\.|(^|\.)localhost$|^127\.0\.0\.1$/.test(location.hostname)) {
  try {
    await new Promise((done, fail) => {
      const tag = document.createElement('script');
      Object.assign(tag, { src: 'https://sdk.crazygames.com/crazygames-sdk-v3.js', onload: done, onerror: fail });
      document.head.append(tag);
      setTimeout(fail, 5000);
    });
    await window.CrazyGames.SDK.init();
    if (window.CrazyGames.SDK.environment !== 'disabled') sdk = window.CrazyGames.SDK;
  } catch { /* blocked or offline: play without it */ }
}

const call = (run) => { try { return sdk ? run(sdk) : undefined; } catch { return undefined; } };
let playing = false;

export const platform = {
  playing(on) { // tells the site when someone is actually driving
    if (on === playing) return;
    playing = on;
    call((s) => (on ? s.game.gameplayStart() : s.game.gameplayStop()));
  },
  happy() { call((s) => s.game.happytime()); },
  // the site's own mute button wins over ours
  onMute(apply) {
    call((s) => {
      apply(!!s.game.settings.muteAudio);
      s.game.addSettingsChangeListener((settings) => apply(!!settings.muteAudio));
    });
  },
  // cloud save on the site, local storage elsewhere (or if the site's saving is switched off)
  get(key) {
    try { return sdk?.data.getItem(key) ?? localStorage.getItem(key); } catch { /* fall through */ }
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    call((s) => s.data.setItem(key, value));
    try { localStorage.setItem(key, value); } catch { /* storage blocked */ }
  },
};
