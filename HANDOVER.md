# Trap Animator · 15 December 2026

## Resume with v0.5.5

Start from the latest `main` on [GitHub](https://github.com/Tinhead69/Tinheads-Traps-And-Tricks). Check the version in `module.json` and run `node --test tests/*.mjs` with Node 24. All five suites passed on 15 December. They use simulated Foundry documents. The next step is a live GM and player test with a second player observing.

## Test the sliding wall first

1. Reset any wall left triggered by an earlier blocked activation. In **Edit Trap**, verify the default Dexterity DC 15, change it to 13, save and reopen. Confirm the next request uses 13.
2. Place one token in the barrier's path, one immediately either side and the triggering character farther down the corridor. Activate the pressure plate. For a manual test, select **All in area**. **No actor** intentionally skips saves.
3. Check that the three nearby characters receive saves and the distant character does not. Include a token on another floor as a negative test. Resolve with Midi-QOL active, then repeat with it disabled to test the native fallback.
4. Try closing before all saves are resolved, then while a token still blocks the wall. Neither attempt should repeat the saves. The GM moves tokens clear and clicks **Close wall**. Reset should remove the wall.

## Verify chat on separate clients

Test with the GM in private roll mode. Only GMs see the activation decision. Everyone should see the named trigger announcement or a generic announcement for manual activation. The same public card should update with each save outcome. Owners and GMs receive the save request. Check a damaging trap separately. Everyone should see the damage, and only the active GM should be able to apply ordinary trap damage once.

## Lower-floor pits

Manual testing in Foundry v14 with D&D 5e 6.1.1 confirmed that disabling a dedicated cover causes Falling. The GM clicks the icon to descend and resolve damage. Restoring the cover before descent clears Falling. Keep separate geometry for the upper opening, cover and landing. The landing must be available on both levels. The module uses native fall damage only for lower-floor pits.

Retest automatic creation with a 10 ft drop, including reverse-direction drawing, resizing, reset and deletion. Check that any pre-existing floor and unrelated holes survive cleanup. The GM moves successful characters clear before opening the cover.

## Discussed work still outstanding

- A custom landing picker for the current scene or another scene. Minimise the setup window, permit navigation, accept only a left click inside the destination map, and support cancellation. Verify that cross-scene transfer leaves no duplicate token and preserves actor state and ownership.
- Paired momentary controls for a pressure plate. Either control bypasses the plate. Only the opposite control rearms it. No timed reset. Keep this separate from permanently disarming a trap.
- GM-initiated Perception checks with graded clues and separate Investigation information. Keep automatic passive detection optional.
