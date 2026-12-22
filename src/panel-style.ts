// Styles of the html panel, injected as a <style> (a panel page cannot import .css).
// Sizes follow .specs/prototype/blocks/Panel.elyx and Orca's own sidebar (12px body and
// titles, 11px labels and meta, 14px topic); colours come from Orca's `--orca-*` theme
// variables (the rail is mixed from them, so it sits in Orca's own greys), plus the prototype's
// tokens for what Orca has no variable for (note, danger).
export const STYLE = `
:root {
  --rs-line: color-mix(in srgb, var(--orca-muted-foreground) 35%, transparent);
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
  font: 12px/1.4 var(--orca-font-sans, system-ui, sans-serif);
  color: var(--orca-foreground);
  /* Orca puts an html panel on its darkest surface (--background); the workspace beside it is
     the card colour (white on light, near #151515 on dark), so paint that. */
  background: var(--orca-card);
}
button, input { font: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; opacity: 0.5; }
/* Anything hidden stays hidden, whatever display its class sets. */
[hidden] { display: none !important; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: 1px; }
.muted { color: var(--orca-muted-foreground); }
h2 { margin: 0; }
p { margin: 0; }

/* Header, topic and notes stay; only the timeline scrolls. */
.shell { height: 100%; display: flex; flex-direction: column; gap: 14px; padding: 16px 16px 0; }
.shell > * { flex: none; }
.head { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--orca-muted-foreground); }
.where { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brand { flex: none; font-size: 11px; color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.brand:hover { color: var(--orca-foreground); }
.topic-box { display: flex; flex-direction: column; gap: 4px; }
.topic { font-size: 14px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
.topic-meta { font-size: 11px; color: var(--orca-muted-foreground); }

.error { display: flex; flex-direction: column; gap: 6px; padding: 12px; border-radius: 10px;
  background: var(--rs-danger-bg); color: var(--rs-danger-text); overflow-wrap: anywhere; }
.error .muted { color: inherit; opacity: 0.85; }

.notes { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px;
  background: var(--rs-note-bg); border: 1px solid var(--rs-note-border); }
.notes-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; color: var(--rs-note-text); }
.notes-title { font-size: 11px; font-weight: 600; }
.notes-badge { font-size: 11px; }
.notes-list { display: flex; flex-direction: column; gap: 4px; }
.note { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.note label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.note.done label { text-decoration: line-through; color: var(--orca-muted-foreground); }
.note-add { display: flex; gap: 8px; }
.note-add input { flex: 1; min-width: 0; height: 32px; padding: 0 8px; border-radius: 6px;
  border: 1px solid var(--orca-input, var(--orca-border)); background: var(--orca-background); }
.outline, .note-add button, .icon { border: 1px solid var(--orca-border); border-radius: 6px; padding: 6px 10px;
  background: transparent; font-size: 11px; font-weight: 600; }
.icon { padding: 0 6px; border-color: transparent; font-weight: 400; color: var(--orca-muted-foreground); }
.solid { border: 0; border-radius: 6px; padding: 6px 10px; font-size: 11px; font-weight: 600;
  background: var(--orca-primary); color: var(--orca-primary-foreground); }

.tl-head { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground); }
.recording { display: inline-flex; align-items: center; gap: 4px; font-weight: 400; }
/* The timeline box holds the scrolling list and the hover overlay above it. Its right side
   reaches into the page padding, which holds the scrollbar. */
.timeline-box { position: relative; flex: 1 1 auto; min-height: 0; margin-right: -12px; }
.timeline { height: 100%; overflow-y: auto; padding-right: 12px; }
/* Room below the last row; padding at the end of a scroller is not always scrollable. */
.timeline::after { content: ""; display: block; height: 16px; }

.row { display: flex; align-items: stretch; gap: 10px; border-radius: 6px; }
.round { cursor: default; outline: none; }
.round.hovered { background: var(--rs-ring); }
.round:focus-visible { box-shadow: inset 0 0 0 2px var(--orca-ring); }
/* The rail: the round number in a 20px circle, the line running between circles. */
.rail { position: relative; flex: none; width: 20px; }
.rail.up::before, .rail.down::after { content: ""; position: absolute; left: 9px; width: 2px; background: var(--rs-line); }
.rail.up::before { top: 0; height: 6px; }
.rail.down::after { top: 26px; bottom: 0; }
.node { position: absolute; left: 0; top: 6px; width: 20px; height: 20px; display: grid; place-items: center;
  border-radius: 50%; border: 1.5px solid var(--rs-dot); background: var(--orca-card);
  font-size: 10px; font-weight: 600; line-height: 1; color: var(--orca-muted-foreground); }
.node.current { border-color: var(--orca-foreground); background: var(--orca-foreground); color: var(--orca-card); }
.node.working { border: 2px solid var(--rs-line); }
/* Only the arc turns, not the number. */
.node.working::before { content: ""; position: absolute; inset: -2px; border-radius: 50%;
  border: 2px solid transparent; border-top-color: var(--orca-foreground); animation: rs-spin 0.8s linear infinite; }

.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 6px 0; }
.line { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.ago { flex: none; font-size: 11px; color: var(--orca-muted-foreground); }
.round.current .title { font-weight: 600; }

.badges { display: flex; flex-wrap: wrap; gap: 4px; }
.badge { display: inline-flex; padding: 2px 6px; border: 1px solid var(--orca-border); border-radius: 999px; }
.badge img { width: 14px; height: 14px; display: block; }

/* Hover overlay: the summary card from the left; the emoji button at the row's right end, and the
   emoji strip beside it over the row's summary. Button and strip wear the hovered row's colour
   (the ring over the panel, opaque so the summary underneath stays covered); what is on, the
   pressed button and the chosen emoji, wears the panel's own colour. */
.overlay { position: absolute; inset: 0; pointer-events: none; }
/* The card lets the pointer through, so the wheel scrolls the list and the row beneath takes over. */
.hover-card { position: absolute; pointer-events: none; left: 0; right: 56px; display: flex; flex-direction: column;
  gap: 8px; padding: 12px; background: var(--orca-card); border: 1px solid var(--orca-border); border-radius: 10px;
  box-shadow: 0 6px 18px rgb(0 0 0 / 16%); }
.hc-title { font-size: 12px; font-weight: 600; overflow-wrap: anywhere; }
.field { display: flex; flex-direction: column; gap: 2px; font-size: 11px; overflow-wrap: anywhere; }
.field .label { font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground); }
.emoji-button, .hover-emoji { position: absolute; pointer-events: auto; height: 28px; border: 0; border-radius: 6px;
  background: linear-gradient(var(--rs-ring), var(--rs-ring)), var(--orca-card); }
.emoji-button { right: 12px; width: 28px; display: grid; place-items: center; padding: 0; color: var(--orca-muted-foreground); }
.emoji-button[aria-expanded="true"] { background: var(--orca-card); color: var(--orca-foreground); }
.round.hovered .ago { visibility: hidden; }
/* From the row's body (after the 20px rail and its 10px gap) to 4px short of the button. */
.hover-emoji { left: 30px; right: 44px; display: flex; align-items: center; justify-content: space-between; padding: 0 6px; }
.pick { width: 24px; height: 24px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 4px; background: none; }
.pick:hover { background: color-mix(in srgb, var(--orca-card) 50%, transparent); }
.pick[aria-pressed="true"] { background: var(--orca-card); }
.pick img { width: 16px; height: 16px; display: block; }

.empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px; border-radius: 10px;
  background: var(--orca-background); border: 1px solid var(--orca-border); }
.no-session, .center { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; padding: 16px; text-align: center; }
.no-session h2 { font-size: 14px; font-weight: 600; }

.spinner { display: inline-block; width: 12px; height: 12px; border-radius: 50%;
  border: 2px solid var(--rs-line); border-top-color: var(--orca-foreground); animation: rs-spin 0.8s linear infinite; }
@keyframes rs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner, .node.working::before { animation: none; } }
`
