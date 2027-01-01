import type { Page } from '@playwright/test';

/**
 * Every sound that the page makes from now on goes to a gain of 0: the user hears the app's window. Nova's own switches
 * (the race's sound, for one) stay as they are, so a test can still look at them. A test that starts a Drift race calls this
 * before the start; a reload takes it away.
 */
export const mute = (page: Page) =>
  page.evaluate(() =>
    (globalThis as any).eval(`if(!window.__mute){const A=AudioContext;window.__mute=true;window.AudioContext=class extends A{
      get destination(){if(!this.__g){const g=this.__g=super.createGain();g.gain.value=0;g.connect(super.destination);}return this.__g;}};}true`),
  );
