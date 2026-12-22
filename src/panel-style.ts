// Styles of the html panel, injected as a <style> (a panel page cannot import .css).
// Sizes follow .specs/prototype/blocks/Panel.elyx and Orca's own sidebar panels (13px titles,
// 12px body, 11px meta); colours come from Orca's `--orca-*` theme
// variables (the rail is mixed from them, so it sits in Orca's own greys), plus the prototype's
// tokens for what Orca has no variable for (note, danger).
export const STYLE = `
:root {
  --rs-line: var(--orca-border);
  --rs-dot: color-mix(in srgb, var(--orca-muted-foreground) 55%, transparent);
  --rs-ring: color-mix(in srgb, var(--orca-foreground) 12%, transparent);
  --rs-note-text: #7a4e00;
  --rs-note-bg: #fff4dc;
  --rs-note-border: #e8cd8a;
  --rs-danger-text: #b42318;
  --rs-danger-bg: #fbe9e7;
}
:root.dark {
  --rs-note-text: #f4bf75;
  --rs-note-bg: #2e2616;
  --rs-note-border: #5a4720;
  --rs-danger-text: #fca5a5;
  --rs-danger-bg: #3b1f1e;
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body {
  font: 13px/1.4 var(--orca-font-sans, system-ui, sans-serif);
  color: var(--orca-foreground);
  /* Orca puts an html panel on its darkest surface (--background); the workspace beside it is
     the card colour (white on light, near #151515 on dark), so paint that. */
  background: var(--orca-card);
}
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; opacity: 0.5; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.muted { color: var(--orca-muted-foreground); }
h2 { margin: 0; }
p { margin: 0; }

/* Header, topic and notes stay; only the timeline scrolls. */
.shell { height: 100%; display: flex; flex-direction: column; gap: 14px; padding: 16px 16px 0; }
.shell > * { flex: none; }
.head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--orca-muted-foreground); }
.where { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brand { flex: none; font-size: 11px; }
.topic-box { display: flex; flex-direction: column; gap: 4px; }
.topic { font-size: 15px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.topic-meta { font-size: 12px; color: var(--orca-muted-foreground); }

.error { display: flex; flex-direction: column; gap: 6px; padding: 12px; border-radius: 10px;
  background: var(--rs-danger-bg); color: var(--rs-danger-text); overflow-wrap: anywhere; }
.error .muted { color: inherit; opacity: 0.85; }
.error[hidden] { display: none; }

.notes { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px;
  background: var(--rs-note-bg); border: 1px solid var(--rs-note-border); }
.notes-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; color: var(--rs-note-text); }
.notes-title { font-size: 12px; font-weight: 600; }
.notes-badge { font-size: 11px; }
.notes-list { display: flex; flex-direction: column; gap: 4px; }
.note { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.note label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.note.done label { text-decoration: line-through; color: var(--orca-muted-foreground); }
.note-add { display: flex; gap: 8px; }
.note-add input { flex: 1; min-width: 0; height: 32px; padding: 0 8px; border-radius: 6px;
  border: 1px solid var(--orca-input, var(--orca-border)); background: var(--orca-background); }
.outline, .note-add button, .icon { border: 1px solid var(--orca-border); border-radius: 6px; padding: 6px 10px;
  background: transparent; font-size: 12px; font-weight: 600; }
.icon { padding: 0 6px; border-color: transparent; font-weight: 400; color: var(--orca-muted-foreground); }
.solid { border: 0; border-radius: 6px; padding: 6px 10px; font-size: 12px; font-weight: 600;
  background: var(--orca-primary); color: var(--orca-primary-foreground); }

.tl-head { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--orca-muted-foreground); }
.recording { display: inline-flex; align-items: center; gap: 4px; font-weight: 400; }
/* The right padding of the page holds the scrollbar, as in the prototype. */
.timeline { flex: 1 1 auto; min-height: 0; overflow-y: auto; margin-right: -12px; padding-right: 12px; }
/* Room below the last row; padding at the end of a scroller is not always scrollable. */
.timeline::after { content: ""; display: block; height: 16px; }

.row { display: flex; align-items: stretch; gap: 10px; }
.rail { position: relative; flex: none; width: 16px; }
.rail.up::before, .rail.down::after { content: ""; position: absolute; left: 7px; width: 2px; background: var(--rs-line); }
.rail.up::before { top: 0; height: 16px; }
.rail.down::after { top: 16px; bottom: 0; }
.dot { position: absolute; z-index: 1; left: 3px; top: 11px; width: 10px; height: 10px; border-radius: 50%; background: var(--rs-dot); }
.dot.current { background: var(--orca-foreground); box-shadow: 0 0 0 3px var(--rs-ring); }
.dot.working { left: 1px; top: 9px; width: 14px; height: 14px; background: transparent;
  border: 2px solid var(--rs-line); border-top-color: var(--orca-foreground); animation: rs-spin 0.8s linear infinite; }
/* The spinner is see-through, so the line above stops at its edge. */
.working .rail.up::before { height: 9px; }

.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 6px 0; }
.line { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: left; border-radius: 4px; }
.line:hover .title { text-decoration: underline; text-decoration-color: var(--orca-border); }
.line-in, .line.static { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.num { flex: none; width: 24px; padding: 1px 0; text-align: center; font-size: 11px; font-weight: 600;
  border: 1px solid var(--orca-border); border-radius: 4px; color: var(--orca-muted-foreground); }
.title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.ago { flex: none; font-size: 11px; color: var(--orca-muted-foreground); }
.round.current .title { font-weight: 600; }
.round.current .num { color: var(--orca-foreground); }
.working .line.static { padding: 6px 0; }

.badges { display: flex; flex-wrap: wrap; gap: 4px; }
.badge { display: inline-flex; padding: 2px 6px; border: 1px solid var(--orca-border); border-radius: 999px; }
.badge img { width: 14px; height: 14px; display: block; }

.round.open .body { margin: 4px 0; padding: 12px; gap: 10px; border-radius: 10px;
  background: var(--orca-background); border: 1px solid var(--orca-border); }
.round.open .title { font-weight: 600; }
.field { display: flex; flex-direction: column; gap: 2px; font-size: 12px; overflow-wrap: anywhere; }
.field .label { font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground); }
.picks { display: flex; flex-wrap: wrap; gap: 6px; }
.pick { width: 32px; height: 32px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: none; }
.pick:hover { background: var(--orca-accent); }
.pick[aria-pressed="true"] { background: var(--rs-ring); box-shadow: inset 0 0 0 1px var(--orca-border); }
.pick img { width: 18px; height: 18px; display: block; }

.empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px; border-radius: 10px;
  background: var(--orca-background); border: 1px solid var(--orca-border); }
.no-session, .center { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; padding: 16px; text-align: center; }
.no-session h2 { font-size: 14px; font-weight: 600; }

.spinner { display: inline-block; width: 12px; height: 12px; border-radius: 50%;
  border: 2px solid var(--rs-line); border-top-color: var(--orca-foreground); animation: rs-spin 0.8s linear infinite; }
@keyframes rs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner, .dot.working { animation: none; } }
`
