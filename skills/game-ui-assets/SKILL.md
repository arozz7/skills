---
name: game-ui-assets
description: Use when generating, commissioning or preparing art for a video game's UI - panels, frames, buttons, icons, meters, cursors, button prompts - especially with image models, or when generated UI art looks inconsistent or cannot be sliced. Not for characters, levels or desktop app icons.
last-reviewed: "2026-12-17"
guidelines: game v0.1
---
# game-ui-assets

Produce UI art that fits together and can actually be put in the engine. Comes after structure: if there is no state map and no look the user picked, use `game-ui-design` first.

## Steps
1. **Read the game's `DESIGN.md`** for the picked look. If it has no UI style sheet, write one first: palette, line weight, corner shape, material, lighting direction, two or three reference images, and what to exclude.
2. **List the parts** the screens need, with size, states (rest, focus, pressed, disabled) and which ones stretch. Show the user the list before a large batch.
3. **Make one part first** and check it on a real frame from the game, over a bright and a dark scene. Get the user's yes, then use it as the reference for the rest.
4. **Generate isolated parts, never whole screens:** one frame, one button, one icon, on a plain or transparent background. Exclude text, borders not asked for, and scenery.
5. **Clean up:** remove the background, trim, export at the needed resolutions, set nine-slice margins on anything that stretches, keep icons on one grid and one optical size.
6. **Assemble and look:** put the parts on one sheet, then in the engine. Regenerate the ones that do not belong to the set.

## Rules
- **No text in the art.** The engine renders all words, for translation, scaling and contrast.
- States differ by more than colour.
- A symbol means the same thing throughout the game.
- **Flashing (a safety rule):** nothing animated flashes more than three times in any one second, and no large area strobes. Take particular care with saturated red and with high-contrast stripes over a large part of the screen. The default has to be safe; a toggle to reduce effects does not replace this.
- **Record provenance** for each asset: tool, model, model licence, prompt, date. Check the model's licence allows use in a game that may be shared or sold; if unknown, say so.
- Do not copy another game's UI art, icons or logo. References inform style only.
- Ask before spending on a paid service or starting a long batch on the user's GPU.

## Local tools
If a local image-generation server is configured for the project, it may be able to generate images, remove backgrounds, mask and upscale. Check what it offers before assuming an endpoint. Never read or print its key.
