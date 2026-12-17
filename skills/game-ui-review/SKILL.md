---
name: game-ui-review
description: Use when reviewing, auditing or critiquing a video game's HUD, menus or other UI in any engine, checking screenshots of a game for clutter or readability, or before calling a game UI done. Read-only. Not for desktop app UI (use ui-review).
last-reviewed: "2026-12-17"
guidelines: game v0.1
---
# game-ui-review

Review a game's UI against the checklist. **Read-only: report, then ask before changing anything.** Read the game's `DESIGN.md` first. Its look and its choices are never findings; a changed default is a finding only if no reason is recorded.

## Look at it running
Screenshots of the running game are the evidence. If you can run it, capture the cases below; if not, ask for screenshots. Reading scene files or code alone cannot pass a visual item: list it under Not checked.

## Checklist
- **S states:** S1 there is a state map with a clutter budget; S2 each state is within its budget; S3 UI from one state does not linger into another (combat HUD in dialogue).
- **C clutter:** C1 nothing persistent in the state's critical focus area; C2 after standing still 10 s, everything still showing has a reason; C3 five events at once stay within the notification cap and cover no button; C4 no fact shown in two places; C5 hints already acted on are gone; C6 things checked in the same moment sit together.
- **P paint test:** recolour every UI element in one loud colour on a copy of a gameplay screenshot. Name what takes too much room or is not needed. Then squint at the original: what stands out first, and should it?
- **R readability:** R1 text and critical elements hold over the brightest and the darkest scene; R2 default text size (18 px at 1080p PC, 26 px console) and scaling to 200 percent; R3 nothing essential by colour alone or sound alone; R4 longest name, longest line, longest translation fit.
- **I input:** I1 every menu completes with each supported input method; I2 focus is visible and not lost after a state change; I3 prompts match the device in use; I4 controls are remappable; I5 every press gets a response and unavailable actions look unavailable.
- **F safety:** F1 nothing flashes more than three times in a second or strobes a large area (check explosions, hit flashes, lightning, damage overlays, saturated red); F2 shake, bob and blur can be reduced. A still screenshot cannot pass F1: use video, frames or the effect's timing, or list it as not checked.
- **E edges:** E1 smallest resolution, and ultrawide if supported; E2 UI scale at maximum; E3 the sparse case (tutorial, quiet scene) leaves nothing stranded; E4 saving and loading are shown, deleting a save asks first.
- **N new player:** recommend the user watch someone play the first minute without explaining anything. Report it as a suggestion; an agent cannot pass this.

## Severity
**Blocker:** F1, a menu that cannot be completed or left, lost focus with no way back, UI that hides what the player must see to play, data loss. **Should:** a rule broken or a budget exceeded. **Nit:** polish.

## Output
```
<state or screen>
  [Should] C3 <what is wrong> -> <the fix>   (screenshot or file:line)
Not checked: <list>
```
One line per finding. A clean screen gets `pass <screen>`. One `Not checked:` line at the end. Do not invent findings to look thorough.
