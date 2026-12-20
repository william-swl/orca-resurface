# Resurface sidebar design

Open this directory in Elyx. The parent Git repository tracks both the
Orca plugin and its design. Keep personal notes separate from generated
summaries and make the next action easy to find in a narrow sidebar.

- Start with `explorations/SidebarConcepts.elyx` to compare Pulse, Journal and Launch.
- Put approved layouts in `screens/` and reusable sections in `blocks/`.
- Keep small UI elements in `controls/` and shared styles in `tokens/`.
- Store images in `resources/assets/` and fonts in `resources/fonts/`.

Check new layouts against the Orca components used in `../src/panel.tsx`.
Render changed screens and run `elyx diagnostics` from this directory.
