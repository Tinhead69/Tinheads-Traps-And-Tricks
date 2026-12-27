# Trap Animator - Handover, 27 December 2026

## v0.6.6.10 · Door setup and capture adjustments

Map Capture's door controls are arranged as Door type, Pivot, and Opening direction. Single hinged and double hinged are selected from a dropdown. Pivot choices are labelled by the door's scene orientation; double doors show both outer edges. Opening direction options describe the side of the wall. The double-door preview applies the direction sign once, so the two opening sides produce opposite visible swings.

Thickness, offset and floor source remain available under collapsed Capture adjustments. They are kept because they help fit the selected image and reconstruct the floor. Live Foundry verification remains outstanding.

## v0.6.6.9 · Double-door preview hinges

The double-door preview now hinges each leaf at the matching endpoint of the actual Foundry door wall. It no longer uses the padded capture image edges as the hinge positions. The native Foundry Double Door Swing animation remains in use for the saved door. Live Foundry verification is still needed to confirm the visual preview matches the saved animation and that both leaves remain anchored at the wall.

## v0.6.6.8 · Captured double doors

Map Capture can treat a captured door as two leaves. The preview splits the artwork at the centre and swings the leaves apart. Saving uses Foundry's native Double Door setting with Swing, so the door still uses Foundry's open/closed state and wall permissions. Single-door hinge options remain available when Double doors is off. Live Foundry verification is still needed for capture alignment, both opening directions, player clients, reload and removal.

## v0.6.6.7 · Correct hinge edge labels

Hinge edge labels now follow the door's actual scene orientation. Vertical doors show top/bottom; horizontal doors show left/right. This corrects labels that were using the capture preview's extra rotation. The selected hinge and opening direction are unchanged.

## v0.6.6.6 · Door Functions for ordinary doors

Pivot Wall now appears as **Door Functions** and can select both ordinary and secret Foundry doors. Edge and centre hinge choices and opening direction are available for either door type. This is a correction to v0.6.6.5. Live Foundry verification is still needed.

## v0.6.6.5 · Selectable door hinge (local)

Pivot Wall now offers a centre hinge or either door edge. The edge names follow the door's displayed orientation: left/right for horizontal doors and top/bottom for vertical doors. Clockwise and anticlockwise remain the opening direction choices. The preview rotates the captured panel around the selected centre or endpoint. Centre uses Foundry's native Swivel; an edge uses the registered Trap Animator hinge animation, which moves the panel centre around a fixed endpoint.

Live Foundry v14 verification is still needed for the edge animation, especially horizontal and vertical doors in both opening directions, the preview match, multiplayer clients, reopening after reload, and removing the effect. This update is local and has not been pushed.

## v0.6.6.4 · Scene navigation spacing (local)

When the Traps or Tricks flyout overlaps Foundry's scene navigation, the rendered navigation panel shifts right to clear the icons. The original styles are restored when the flyout closes. Foundry's scene navigation contains the level entries, so the whole panel moves together. Level selection and scene data are unchanged.

Check this in Foundry v14 with multiple levels, including clicking a level while the flyout is open and restoring the panel after closing. Run `node --test tests/*.mjs`. This update is local.

## v0.6.6.3 · Vertical tool flyouts (local)

Traps and Tricks now open a vertical column of square icons beside the Tiles tool column. Hover shows each action's name. The flyout aligns with the native column where possible, flips near the screen edge and closes on Escape or an outside click. It does not change level selection.

Verify placement and tooltips in Foundry v14 with Levels visible. Run `node --test tests/*.mjs`. This update has not been pushed.

## v0.6.6.2 · Retracting doors (local)

The Retracting Door trick now selects ordinary and secret Foundry doors on the viewed level. It preserves the door type and includes the native door artwork in capture when a texture is assigned. Close textured doors before capture. Pivot Wall and the general Map Capture picker remain restricted to secret doors.

Verify a painted door and a native textured door in Foundry v14, including preview, opening, closing and removal. The update is local.

## v0.6.6.1 · Grouped scene tools (local)

The Tiles controls now show Traps and Tricks buttons. Each opens a compact row beside the button. Traps contains Create Trap and Reset All Traps. Tricks contains Map Capture, Pivot Wall, Retracting Secret Door and Rotating Torch. The menus call the existing actions and leave Foundry's native control groups and level selection unchanged.

Run `node --test tests/*.mjs`. Verify menu placement, keyboard dismissal and level switching in Foundry v14. This update has not been pushed.

## v0.6.6 · Retracting secret doors (local implementation)

Tiles → Create Trick · Retracting Secret Door selects an existing Foundry secret door and opens the shared Map Capture editor. Choose the direction and duration, preview the opening and closing, then save. The artwork slides beneath a fixed clip at the opening, revealing the reconstructed floor without squashing the texture. Horizontal and vertical doors follow their wall axis, and diagonal doors slide along the wall angle.

The effect uses Foundry's native Slide animation and a module-managed clip. Pivot Wall remains available. Removing the effect restores the previous animation. The wall remains the native secret door.

Run `node --test tests/*.mjs`. Live Foundry v14 testing is outstanding. Check both directions on horizontal, vertical and diagonal doors, preview versus actual motion, player visibility, open-state reload, level switching and removal. The local checkout's Git metadata still points to the older commit after the GitHub files were downloaded. No GitHub push has been made.

# Previous handover — 22 December 2026

## Next session — custom torch replacement

Pause the Map Capture approach. The user found the capture workflow too much and it did not work reliably in Foundry. The next direction is to replace the map torch visually with our own custom torch.

The current generated image is a starting point. It looks like it has a cantilever arm, which the user does not want. Aim for a traditional wall torch with a simple wall-mounted holder and no projecting cantilever arm. Review a visual preview with the user before committing to the final appearance.

Preserve the intended motion from the discussion. The wall attachment stays fixed, the torch holder tilts sideways from the plane of the torch, and the flame stays upright as it moves with the holder. The exact shape and motion can be refined next session. Plan how to cover or remove the original painted torch so it does not show through.

Current published checkpoint is v0.6.5.4. No custom replacement has been implemented yet. The existing preview and capture work remains available for reference. Linked lamp colours and door unlocking remain future work.

# Previous checkpoint — v0.6.5.4

## Torch drawing and preview feedback

Preview tilt now displays a temporary motion guide when capture setup is incomplete and a bright flame can be detected. Click or drag to draw outlines, with visible vertices on a larger preview canvas. Switching tools finishes a valid outline. A detected flame can be selected explicitly. The status and checklist explain which selections remain necessary. Suggested geometry and pixels are not saved. If detection fails, outline the flame manually. The angle slider also previews the motion.

Run `node --test tests/*.mjs`. Live Foundry verification is outstanding.

# Trap Animator - v0.6.5.3

## Sideways tilting sconces

Map Capture now traces the original torch and its flame separately. Set a wall plate and hinge, choose the tilt side, and adjust cup dimensions. The generated cup tilts in 3D around the wall arm's axis. The arm remains fixed and the flame translates upright with the cup. The same renderer generates the preview and saved atlas. The tile toggles between upright and tilted. Existing captures retain their previous model.

Run `node --test tests/*.mjs`. Live Foundry testing remains outstanding. Check capture alignment, the tilt direction, the preview and saved animation, player interaction, reload and level switching. Painted light remains part of the map. Linked colours and doors remain planned.

# Trap Animator - v0.6.5.2

## Top-down rotating sconce

The user clarified that the rotation pin is directly beneath the flame, viewed from above. The wall plate, arm and flame remain stationary. New captures can generate a fixed metal arm and rotating cup beneath the stationary captured flame. The GM marks the pin and wall plate in Map Capture. Existing captures retain their previous behaviour and must be recreated to use this model.

Run `node --test tests/*.mjs`. Live Foundry verification is outstanding. Check alignment, generated metal, preview, token interaction, reload and level switching. Linked colours and door unlocking remain planned.

# Trap Animator - v0.6.5.1

## Wall-mounted torch rotation

New torch captures use a projected wall plane. Set the fixed wall attachment, align the wall line, select the outward side and adjust projection depth and vertical projection in the preview. The animation rotates around the wall normal and uses shaded slices of the captured silhouette to approximate depth. The original capture remains at rest at 0°. Existing v0.6.5 torches retain their original behaviour and need to be recreated to use the new model.

A single map image cannot reveal hidden surfaces. Inspect the preview for background contamination and adjust the outline. Live Foundry testing remains outstanding, including texture persistence, tile HUD rotation, player interaction, reload and level switching. The colour links and door solution remain to be implemented.

# Earlier checkpoint · v0.6.5

## Rotating torch capture

First stage of the Chamber of the Four Flames. Create Trick · Rotating Torch captures a polygon around existing artwork, reconstructs the background, and saves a pivot. Rotate in 90° steps using the tile HUD or Alt-click with an owned token nearby. The active GM validates player requests. The capture and rotation are persistent.

The linked colour cycle and door solution are still to be implemented. Test capture, reconstruction, pivot accuracy, player visibility, rotation, reload and level switching in Foundry v14.

# Trap Animator - v0.6.4.3

## v0.6.4.3 — Pit teleport movement constraints

Pit teleports request movement with wall and cost constraints ignored. Foundry previously reported that the teleport stopped. Live verification is still required.

# Trap Animator - v0.6.4.2

## v0.6.4.2 — Custom landing movement

Failed saves and pits without saves move the token automatically. Successful saves offer the GM a choice to move or keep the token in place. Damage remains based on the configured pit depth.

## Pit destination menu

The creation dialog now offers Standard pit, Drop to location and Drop to lower floor. The lower-floor option is disabled when no lower level exists. Lower-floor selection uses scene elevations without imposing a minimum drop. Custom landing damage continues to use the entered pit depth. Selecting it reveals the floor/cover selector. Custom landing selection and confirmation run after drawing the pit.

# Trap Animator - v0.6.4

## Custom pit landing picker

Choose a custom landing during pit creation, or use Choose landing in the Region Behavior configuration. Select a scene and level, then click the landing point on the map. A confirmation dialog highlights the point and shows its scene, level and coordinates. Choose again to reposition it. The GM's original scene view is restored after selection or cancellation.

Custom pits now move the token automatically on a failed save or when saves are disabled. A successful save offers the GM Allow move to landing or Keep at current location on the save card. Fall damage still uses the configured pit depth and is posted for GM approval. Cross-scene transfers preserve token data and actor links, and block tokens in combat. If a transfer is interrupted, check both scenes before retrying.

Run `node --test tests/*.mjs`. Live Foundry v14 testing is outstanding. Check navigation, cancellation, same-scene and cross-scene transfers, linked and unlinked actors, ownership, reset and player visibility.

## Earlier checkpoints

# Trap Animator - v0.6.3

## Pit map capture

Pit placement opens the capture preview after drawing the footprint. Choose a hinge on any edge, opposing hinges or crumble. The selected style is saved with the capture. The opening reveals a dark interior without a decorative rim. The HUD also offers recapture. Physical pit regions and fall handling remain unchanged.

Run `node --test tests/*.mjs`. Live verification remains outstanding in Foundry v14. Test all styles, rotated and rectangular pits, cancellation, reset, reload, player clients and lower-floor pits.

## Earlier checkpoints

# Trap Animator · 15 December 2026

## v0.6.2 · Secret door pivot

Both Tiles tools now open one editor. Save uses the selected panel, repaired floor and native Swivel. Check a 300 px horizontal door with a 31 px mask and 2.5 px offset, then a vertical one. Verify that the closed artwork lines up, the panel remains above the stationary repair and the direction matches the preview. Watch the GM toggle from a player client, reload open, change levels, edit direction and duration, then remove and verify the original animation. Check persistent file access. This is a visual trick with native door movement rules. Diagonal refinements are deferred.

## v0.6.1.6 · Wider floor analysis

Map Capture includes two squares beyond each end and on each side of the initial door mask. A 291 × 60 door at 69.3° on a 150 px grid should display 891 × 660. Confirm the orange selection covers just the door, including after Reset mask. Check for diagonal repeats on the reconstructed floor. If no repeat is confirmed the tool still uses nearby floor. Check both manual floor choices and zoom on a live scene.

## v0.6.1.5 · Grid-aligned Map Capture

Automatic capture snaps within 3° of any multiple of 45° and follows other angles exactly. Test a 300 px door with a 3 px rise on a 150 px grid (300 × 660), 44.3° (45°), and 22.5° (unchanged). Diagonals are horizontal in the editor. Check the rotated scene outline, reversed endpoints, detected and capture angles, and switches between Automatic, Follow door exactly, Horizontal, Vertical and Custom angle. This remains preview only. The separate Pivot Wall tool and Foundry wall coordinates are unchanged.

## v0.6.1.4 · Mixed paving

Retest the 304 × 660 capture with thickness 29 and offset 0.5. Check that the straight slabs above and curved cobbles below reach the centre without a copied rail. Confirmed repeats are checked row by row. Irregular floors use the adjoining artwork, with local direction estimated for angled joints. The result is an approximation for curved paving. The reported map still needs a live Foundry check.

## v0.6.1.3 · Floor join at the door centre

Automatic reconstruction extends floors A and B to the centre of the selected wall thickness. Check the dashed guide on Original, then inspect Reconstructed floor. Move or resize the mask and verify the join follows it on both horizontal and vertical doors. Manual A and B still use a single source. An odd extra pixel goes to A. A transparent sample falls back to the other side in Automatic mode.

## v0.6.1.2 · Scene navigation and preview orientation

The preview follows the nearest cardinal map orientation. Check the 150 × 660 sample displays as 660 × 150, with left/right floor labels and edge dragging matching the scene.

Test Tiles → Map Capture and the shared Pivot Wall picker. Right-drag and use the wheel to navigate before selecting a highlighted door. Left-click empty space to keep picking. Escape should remove highlights and restore normal interactions. Repeat at a different zoom and select a door after panning.

## v0.6.1.1 · Zoom and floor repeats

In Map Capture, use the wheel or −/+ to zoom up to 16× the fitted view. Shift-drag or middle-drag to pan. Drag an orange edge on Original to resize the mask. Compare the same area across tabs and use Fit to reset the view. Check both floor samples for repeat distances in scene pixels. The detector looks perpendicular to the wall and needs at least two visible cycles per side to confirm a repeat. Test a staggered floor, a plain floor and a doorway separating different textures in Foundry.

## v0.6.1 · Preview display fix

Foundry removed the inline canvas from the v0.6.0 preview. Both preview dialogs now create the canvas after rendering. Test the 200 × 440 capture, drag a mask, switch tabs and reopen the dialog. Verify the separate pivot preview too.

## Local update · v0.6.0 · 16 December 2026

Test **Tiles → Map Capture · Preview** first. Select a highlighted secret door. The capture straightens the wall and samples two grid squares on either side of the initial mask. Drag on Original to replace the rectangular mask or adjust its thickness and offset in scene pixels. Compare Extracted wall, Reconstructed floor and Composite. A and B refer to the preview orientation. Try a repeating floor, a blank floor and a doorway between unlike rooms. Check that closing leaves no outline, uploaded file or document change. The preview is in memory only and is separate from the earlier pivot experiment below.

Test **Tiles → Create Trick · Pivot Wall** with an existing secret door. Check the orange capture outline, preview, both rotation directions and removal. Open and close as GM while watching from a player client. Verify that the closed texture aligns with the background for horizontal, vertical and diagonal doors, and reload with the door open. The original map stays in place. Only the native door animation and module configuration should change. No new collision geometry, floor replacement, token transport or additional triggers.

## Resume with v0.5.11 · 16 December 2026

All seven automated suites passed. Verify the public reaction text in Foundry. A completed move should say that the character dives out of the way of the moving wall. A failed save should say that the character was unable to react to the closing wall. Staying in place after a successful save should display neither sentence.

Lo-Kang completed a dive but the card reported a blocked move. Recheck successful and prevented dives using Foundry v14 movement completion. A successful move should spend the reaction once. Each wall save should produce a public native D&D 5e roll card and update the shared trap summary. Check owner and proxy rolls, including private GM roll mode and Midi-QOL on and off.

## Previous checkpoint · v0.5.9

Pull the latest `main` from [GitHub](https://github.com/Tinhead69/Tinheads-Traps-And-Tricks). The last code commit was [ceb36c4](https://github.com/Tinhead69/Tinheads-Traps-And-Tricks/commit/ceb36c4a381bf7fae84879d17e692a97a598e111). Check `module.json` and run `node --test tests/*.mjs` with Node 24. All seven suites passed on 15 December using simulated Foundry documents.

**Next step** — Test the shared sliding wall card in Foundry v14 with a GM, a character owner and a second player without ownership. Live multiplayer behaviour and the compact dialogs still need verification. Leave the README until the planned documentation pass.

## Test the sliding wall first

1. Reset any previously triggered wall. Draw the trigger, then drag the barrier from the edge it slides out of. On square grids, toggle **Snap to Vertices** and check both endpoints against the orange preview, including diagonal and reverse drags. With snapping off, check freehand placement.
2. In **Edit Trap**, change Dexterity DC 15 to 13, save and reopen. Activate the pressure plate and verify DC 13. For manual activation, **All in area** requests saves and **No actor** skips them.
3. Place tokens across the barrier, immediately either side, a second square back, beyond an endpoint and on another level. Check that the wall targets its path and tokens within 5 ft, measured from the nearest occupied cell centre. Include a large creature. Confirm the GM sees the wall line and live results.
4. Try **Close wall** before all saves and reactions finish and again with a token blocking the line. Neither attempt should repeat saves. Failed saves give no reaction. The GM must clear remaining blockers before closing. **Keep open** cancels pending decisions. Reset removes the wall and rearms the trap.

## Verify the shared card on separate clients

- Set the GM to private roll mode. Only GMs should see the activation decision. Everyone should see one public announcement with all eligible saves available together. Each row should update in place alongside its native roll card.
- Have the owner roll normally and the second player click a different character’s save. The active GM client rolls for non-owners without a roll dialog. NPC rolls remain restricted to owners and GMs. Race two clicks on the same row and verify only one outcome is recorded. Check that reset invalidates late replies.
- The substitute can request a save without gaining control of the token. Click the d20 and check the native roll card. Eligible characters get reaction choices on the shared card. Verify that the assigned owner and active GM can choose **Use reaction** or **Stay here**, while observers see disabled buttons. Escape should cancel square selection and keep the decision pending. The GM's wall closure dialog remains separate.
- Check a damaging trap separately. Ordinary save requests still go to owners and GMs. Everyone should see the damage and only the active GM should be able to apply it once.

## Reactions and compact dialogs

- Standing long jump is the default. Test the optional 5 ft minimum, half walking speed, fixed distance and no reaction. On a square grid, verify highlighted destinations exclude occupied squares, existing wall collisions and the closing barrier. Staying put should preserve the reaction. Moving in combat should spend it until the token’s next turn.
- Check both D&D 5e world settings (`legacy` for 2014 and `modern` for 2024) and mixed-edition items. Test Second-Story Work, active Jump and Step of the Wind effects, and equipped, attuned Boots of Striding and Springing. Players must confirm remaining movement and once-per-turn availability for the 2024 longer jump. External uses may not be tracked.
- Check long names, search results, tool choices, spell dimensions and button wrapping on a small screen. With a large party the results table should scroll. Shared sizing lives in `Scripts/trap-dialog.mjs` and `Styles/trap-menu.css`. For wall issues start with `Scripts/trap-chat.mjs`, `Scripts/sliding-wall.mjs` and `Scripts/wall-reaction.mjs`.

## Lower-floor pits

Manual testing in Foundry v14 with D&D 5e 6.1.1 confirmed that disabling a dedicated cover causes Falling. The GM clicks the icon to descend and resolve damage. Restoring the cover before descent clears Falling. Keep separate geometry for the upper opening, cover and landing. The landing must be available on both levels. The module uses native fall damage only for lower-floor pits.

Retest automatic creation with a 10 ft drop, including reverse-direction drawing, resizing, reset and deletion. Check that any pre-existing floor and unrelated holes survive cleanup. The GM moves successful characters clear before opening the cover.

## Discussed work still outstanding

- A custom landing picker for the current scene or another scene. Minimise the setup window, permit navigation, accept only a left click inside the destination map, and support cancellation. Verify that cross-scene transfer leaves no duplicate token and preserves actor state and ownership.
- Paired momentary controls for a pressure plate. Either control bypasses the plate. Only the opposite control rearms it. No timed reset. Keep this separate from permanently disarming a trap.
- GM-initiated Perception checks with graded clues and separate Investigation information. Keep automatic passive detection optional.
