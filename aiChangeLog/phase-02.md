# Phase 02: UI skills to guidelines v0.4, game UI skills (v1.2.0)

Date: 2026-12-17

## App UI skills (guidelines v0.4)
- `ui-design`: no house style; each app chooses its look; a new app or main screen gets two or three drawn directions before anything is built.
- `ui-review`: an app's chosen look is never a finding; adds the G "generated" checks (G1 to G12).
- `ui-library-picker`: lucide is the default icon set, not a requirement; one set per app.

## Game UI skills (game guidelines v0.1)
- Added `game-ui-design` (with a bundled `DESIGN-game-template.md`), `game-ui-assets` and `game-ui-review`. Engine-neutral.
- README, structure tree and the `CLAUDE.md` skills list updated.

## Verification
- `claude plugin validate`: passed (one advisory warning about a README install line).
- Trigger test, one run per prompt, against a copy of the plugin: six plain prompts (three game, three app) each fired the intended skill and no other.
- `ui-review` on a fixture app flagged gradient text, a nested card and `transition: all`, and did not flag its chosen serif font, dark-only theme or outline selection.
- `ui-design`, asked for a new main screen, drew three directions and wrote no code.
- Not verified: `game-ui-*` output quality on a real game, and repeated runs for trigger reliability.

## Release
- Plugin version bumped 1.1.0 -> 1.2.0 in `.claude-plugin/plugin.json`.
