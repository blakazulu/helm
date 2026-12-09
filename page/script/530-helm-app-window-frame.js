/* ---- Helm app window frame: the glass strip on top (drag region, double-click maximizes) with the Fleet
   icon, "Helm", the ADMIN badge, Settings and Keyboard shortcuts, its minimize / maximize / close buttons,
   and Mica (off with Reduce effects). Buttons are never part of the drag region. ---- */
const FRAME={fx:'mica',chain:Promise.resolve()}; /* the window opens with Mica (tauri.conf.json) */
const FRAME_ICONS={min:'<svg viewBox="0 0 11 11" aria-hidden="true"><path d="M1 5.5h9"/></svg>',
  max:'<svg viewBox="0 0 11 11" aria-hidden="true"><rect x="1.5" y="1.5" width="8" height="8" rx="1.5"/></svg>',
  restore:'<svg viewBox="0 0 11 11" aria-hidden="true"><rect x="1.5" y="3.5" width="6" height="6" rx="1.2"/><path d="M3.5 3.5V2.7c0-.7.5-1.2 1.2-1.2h3.6c.7 0 1.2.5 1.2 1.2v3.6c0 .7-.5 1.2-1.2 1.2h-.8"/></svg>',
  close:'<svg viewBox="0 0 11 11" aria-hidden="true"><path d="M1.5 1.5l8 8M9.5 1.5l-8 8"/></svg>'};
