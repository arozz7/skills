---
name: game-ui-design
description: Use when designing or building UI or UX for a video game in any engine (HUD, menus, pause, inventory, dialogue boxes, prompts, notifications), planning what is on screen during gameplay, or fixing a cluttered game screen. Not for desktop app UI (use ui-design).
last-reviewed: "2026-12-17"
guidelines: game v0.1
---
# game-ui-design

Design game UI that stays out of the player's way. There is no house style: the game's world decides the look. **The game's `DESIGN.md` is the brief**; if there is none, offer to write one from `DESIGN-game-template.md` in this skill's folder. Detect the engine from the project files; never assume it.

## Principles
- The player is watching the game. Nothing is on screen unless they need it in the next few seconds.
- Ask whether it needs UI at all: animation, sound, light or an effect may say it better.
- **Distrust your first answer when it is the default one** (health top left, minimap top right, hotbar at the bottom). Reconsider; draw the alternative; if you cannot tell, ask the user.
- Readable over the brightest, darkest and busiest frame.

## Method, in order
1. **Map the states:** title, exploring, combat, dialogue, cutscene, inventory, pause, death, and whatever else this game has, with the transitions between them.
2. **List what the player needs to know in each,** as questions ("am I about to die?").
3. **Pick how each question is answered:** no UI, a menu on request, or one of four kinds, whichever fits that element:
   - *Diegetic*, in the world and visible to the character. Immersive; expensive, and checking it can interrupt play.
   - *Spatial*, drawn in the world for the player. Ties a fact to a place; missed if they look elsewhere.
   - *Meta*, screen layer but belonging to the fiction or the character's state. Themed; takes more space.
   - *Non-diegetic*, a plain overlay. Reliable and cheap; each one adds to the layer between player and game.
4. **Mark the critical focus area** per state: what must stay clear whatever happens (not always the middle). Then where brief UI may go and where permanent UI is safe. If it will not fit, consider moving the camera.
5. **Set the clutter budget** per state and write it down. Starting values: exploring 0 to 2 elements; combat 3 to 5; dialogue the conversation only; cutscene subtitles and skip; inventory or map may be dense; pause the menu only.
6. **Grey-box and play it** before any art.
7. **Draw two or three looks** on a real frame from the game. The user picks.
8. **Run `game-ui-review`** on the running game.

## Keeping clutter out
Show on change, then fade (start at about 3 s, with an always-on setting). At most 2 notifications at once; low priority waits for combat to end. One fact, one place. Hints leave once the player has done the thing. Things checked in the same moment sit together. Visual weight matches importance.

## Rules in every game
- Nothing flashes more than three times in any one second and no large area strobes, including explosions, hit flashes and damage overlays. Care with saturated red and large high-contrast stripes. A "reduce effects" toggle does not excuse an unsafe default.
- Remappable controls; prompts match the device last used; every menu works with the game's input method with visible focus.
- Every input gets an immediate response; an unavailable action looks unavailable; a symbol means one thing throughout.
- Default text at least 18 px at 1080p on PC, 26 px on console, scalable to 200 percent; aim for 4.5:1 against its plate or outline.
- Nothing essential by colour alone or sound alone. Subtitles with the speaker named. Separate music, effects and speech volume.
- Shake, bob and blur can be reduced or turned off.
- Settings are saved and a display change can be reverted; saving and loading are shown; deleting a save asks first.

## Defaults and choices
Defaults, changed with a reason in `DESIGN.md`: positions, fade times, caps, prompt style, familiar menu patterns, pause stops a single-player game, about 5 percent safe margin, a way to hide the HUD. Chosen per game: art style, type, palette, mix of kinds, HUD contents, how damage and rewards feel, whether choices in play are final. Controller support is not required, but build so it can be added. Design for a desk unless the game targets Steam Deck or TV.

## Output
State map with budget and focus area per state, the options drawn, then the implementation in the game's engine. Say what you ran and what you only read. Text stays as text, never baked into art. Style values come from one theme source.
