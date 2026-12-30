# Interface polish

The final presentation layer is `frontend/polish.css` and `frontend/polish.js`, loaded after the existing feature UI. It follows the supplied Stonic reference: dark grid panels, cyan chamfered frames, four colored control nodes, a particle character, Visual Hub and the Voice / Agent / Notes workspace.

## Changes

- Consistent panel spacing, readable minimum text sizes, quieter grids, clearer focus rings, buttons, inputs, menus, dialogs and the message composer.
- Responsive three-column desktop, two-column small window, and stacked narrow layout. Settings use separately scrolling navigation and content.
- Short entrance and panel transitions, button feedback, control-wire signals and new-message reveals. Voice indicators follow actual voice events.
- Original particle geometry and shaders now morph between shapes instead of jumping immediately. Idle rendering is capped at 24 fps; active voice uses at most 30 fps. Rendering pauses when the avatar is hidden, offscreen or the document is in the background.
- Motion follows the application preference and the system reduced-motion setting. A static avatar redraws only when needed.
- The hidden legacy orb and hidden Agent Town no longer continuously render. Town initialization preserves the Visual Hub fullscreen control.
- Feature controls initialize even when the renderer is ready before the feature script loads. Voice status text no longer repeatedly opens the voice tools.

## Validation

Browser checks covered 1530, 1000, 850, 727 and 390 CSS-pixel widths with no horizontal page overflow. Settings navigation and content remain reachable in narrow windows. Voice / Agent / Notes tabs, theme menu, profile, character shape control and the fresh-load browser console were checked without starting a microphone session or contacting an AI provider.

All 25 existing tests and 9 new avatar regression tests passed. The new tests cover morph progression, idle/active frame budgets, reduced motion, hidden/offscreen/zero-size rendering, WebGL context recovery and page-cache lifecycle. Syntax checks passed for 47 JavaScript files. A final browser check used the deployed Desktop project's server and confirmed the avatar loaded and the composer remained inside the desktop viewport.

The reference guides the main dashboard. Secondary setup screens remain the editable copy's own implementation; this is not a claim that every original screen or animation has been reproduced exactly.

Deployment changes presentation files only. Existing account, workspace data, speech configuration, backend services and the installed original Stonic application are preserved. The previous frontend files are backed up under `archive/before-ui-polish-*` in the Desktop project.
