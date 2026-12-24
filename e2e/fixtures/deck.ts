import { expect, type Page } from '@playwright/test';

/**
 * The Fleet Deck sidebar for specs that reach into the sidebar's rows (2026-12-13). The root's projects and folders are
 * cards in `#deck-list`; a project shows in the drawer (`#tree`), its folders open in place (round 84). A spec that needs
 * the rows of a folder calls `sideOpen(page, folder)` first: the root shows the cards, a project its drawer, a folder
 * inside one its drawer with that folder open. `sideRow(p)` matches a row (or card) only in the view that shows (the other view is inert).
 */
const js = <T = unknown>(page: Page, expr: string) => page.evaluate((e) => (globalThis as any).eval(e), expr) as Promise<T>;

/** CSS for the shown row (a card in the deck view, a drawer row) of path p. */
export const sideRow = (p: string) => `#side-full .deck-view:not([inert]) .row[data-path="${p.replace(/\\/g, '\\\\')}"]`;

/** The list that shows: the cards or the drawer's rows. */
export const sideList = '#side-full .deck-view:not([inert]) :is(#deck-list,#tree)';

/**
 * Shows folder `dir` in the sidebar: the root as the cards, anything else in its project's drawer, open (its rows
 * listed, the step guard passed so the next click counts). Resolves once the rows are there.
 */
export async function sideOpen(page: Page, dir: string) {
  // the deck is mounted and knows the folder's project (a folder made a moment ago shows once the root is listed again)
  await expect
    .poll(() => js<boolean>(page, `typeof DECK==="object"&&DECK.on&&!!DECK.ents&&(isRoot(${JSON.stringify(dir)})||!!deckTopOf(${JSON.stringify(dir)}))`), { timeout: 20_000 })
    .toBe(true);
  const ok = await js<boolean>(
    page,
    `(async()=>{const p=${JSON.stringify(dir)};
      if(isRoot(p)){for(let i=0;i<12&&deckBack();i++);await new Promise(r=>setTimeout(r,0));return DECK.view==='deck';}
      const top=deckTopOf(p);if(!top)return false;if(FS.norm(top)!==FS.norm(p)&&DECK.view!=='deck'&&!rowFor(p))await reloadDir(FS.parent(p));await deckStep(top,deckRel(top,p),'reveal');
      return FS.norm(top)===FS.norm(p)?deckAt(top):!!rowFor(p)?.classList.contains('open');})()`,
  );
  expect(ok, `sideOpen ${dir}`).toBe(true);
  await expect.poll(() => js<boolean>(page, '!deckGuarded()')).toBe(true);
}

/** The card view again (Back until the cards show), once its slide is over (a rect read mid-slide is off by up to 28 px). */
export async function sideCards(page: Page) {
  await js(page, 'for(let i=0;i<12&&deckBack();i++);true');
  await expect.poll(() => js<boolean>(page, "DECK.view==='deck'&&!document.getElementById('view-deck').getAnimations().length")).toBe(true);
}

/** A project card's changed files pill ("2 chg"; none when clean) and its branch line ("⎇ main"). */
export const cardChg = (p: string) => `${sideRow(p)} .chg-pill`;
export const cardBranch = (p: string) => `${sideRow(p)} .pcard-sub`;
