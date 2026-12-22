# Trap Animator

Trap Animator adds **Floor Pit**, **Dart Wall**, and **Poison Gas** to Foundry’s native Scene Regions. With Monk’s Active Tile Triggers installed, **Pit Trap** and **Dart Wall** are also available in its **Trap Animator** action group.

## Install

1. Use Foundry VTT v14.
2. Extract the ZIP into your Foundry user data directory’s `Data/modules` folder. The manifest should end up at `Data/modules/trap-animator/module.json`.
3. Restart Foundry if it was running. Launch your world and enable **Trap Animator** under **Game Settings → Manage Modules**.

## Sideways tilting sconces (0.6.5.4)

As GM, choose **Tiles → Create Trick · Rotating Torch** and draw around the torch and its wall attachment. In Map Capture, outline the whole original torch, then outline the flame separately inside that outline. Set the fixed wall plate and the hinge beneath the cup. Choose the tilt side relative to the direction from plate to hinge. Adjust the cup radius and height, scrub the angle or use **Preview tilt**, then save.

Click vertices or drag to outline the original and flame. Switching tools finishes a valid outline automatically. Use **Use detected flame** to select a bright flame automatically, or trace it manually. Preview tilt and the angle slider show a temporary motion guide when possible. Review the setup checklist and set the plate and hinge before saving. Suggested positions are never saved automatically.

The generated brass cup tips sideways around the arm's axis. The wall arm stays fixed. The captured flame stays upright and moves with the tipping cup. The painted light on the original map remains in place. The metal is a generated approximation. Capture with enough surrounding space for the tilted cup and flame.

Use **Tilt torch** in the tile HUD or Alt-click the torch with an owned token nearby. A second activation returns it upright. An active GM processes player requests. Existing captures retain their previous behaviour and must be recreated to use the sideways tilt. Linked colours and door unlocking remain planned.

## Custom pit landings (0.6.4)

Under **Pit destination**, select **Drop to location** when creating a Pit Trap. **Drop to lower floor** is available when a distinct level lies below the pit. Select its floor or cover in the additional field. After drawing the pit, select a scene and level and click the landing point on the map. Confirm the highlighted point and its scene, level and coordinates, or choose again. Right-drag to pan and scroll to zoom. Escape cancels and restores the original view. The Region Behavior configuration also offers **Choose landing** and **Clear**.

A failed save moves the token to the landing automatically. On a successful save, the GM can choose **Allow move to landing** or **Keep at current location** on the save card. With saves disabled, the token moves automatically. Fall damage uses the configured pit depth and is posted for GM approval. Cross-scene transfers copy the token and its actor data before removing the original. Tokens in combat must be removed from combat before a cross-scene transfer. Check both scenes if a transfer is interrupted. Native lower-floor pits remain available separately.

## Pit map capture (0.6.3)

After drawing a pit, review its captured floor in the placement preview. Choose a hinge on the left, right, top or bottom, two opposing hinges, or Crumble. Use Closed, Open and Play preview to inspect the opening, then save or cancel. The same preview is available through **Capture Trap Base** and **Recapture Trap Base** on the tile HUD. The floor opens onto a dark interior without a decorative rim. Reset restores the closed display. The opening style is saved with the capture and does not change the trigger or lower-floor surfaces.

## Secret door pivots (0.6.2)

1. As GM, open **Tiles → Create Trick · Pivot Wall** or **Map Capture · Preview**. Right-drag to pan, scroll to zoom and click an existing highlighted secret door. Escape cancels selection.
2. In **Original**, fit the orange mask to the artwork between the door endpoints. Scroll to zoom and Shift-drag to pan. Check **Extracted wall** and **Reconstructed floor**. Automatic reconstruction joins the two floors at the dashed centreline.
3. Choose the opening direction and duration. Use **Closed**, **Open** or **Play preview** to check the 90° turn. Close to discard the preview or choose **Save pivot** to upload the two images and configure the wall.
4. Open and close the secret door using Foundry's normal GM door control. Select it again in the editor to update it or **Remove pivot** and restore its previous animation.

The floor repair is a visual overlay on the captured level. The native animation belongs to the wall, so use a door assigned to one level if the maps differ. Recapture after moving the door. Removing the trick leaves uploaded PNGs in persistent storage. The background, movement rules and token positions are unchanged.

## Trap chat (0.5.5)

When the GM confirms a character-triggered trap, everyone sees the token's name and the announcement. Manual activations without a named character announce **A trap has been triggered**. Trigger and damage cards use public visibility independently of the GM's roll mode. The original confirmation remains GM-only. The public card lists the save outcome for each affected token. Save requests go to that token's owners and all GMs. For saves without a roll result the active GM can record success or failure. Reset expires pending requests.

For ordinary trap saves, Midi-QOL handles the roll when active and enabled. Its player save settings control the actual prompt. If it cannot report the result, check chat before using the fallback roll button. The module rolls configured damage separately and posts it publicly. Only the active GM can apply it to the original token. Spell glyphs retain the spell workflow. Lower-floor pits use the system's Falling damage card and GM controls.

## Lower-floor pits (0.5.2)

Use Foundry v14 with D&D 5e falling automation enabled. In **Tiles → Create Trap**, choose **Pit Trap**. Under **Pit destination**, select **Create pit to** the lower level. On square grids, click once for one square or drag from the first square to the last in any direction. The highlight shows the whole squares covered, even with Snap to Vertices off. The module creates the trigger, a separate cover and a solid landing at the same map coordinates. The landing belongs to both levels. Standard pits still use the depth field.

Choose a lower level in the scene. Foundry and the game system handle falling and damage. Review the starting and landing elevations, distance and expected bludgeoning dice before confirming. The trigger card checks the drop again. Lower-floor pits use native fall damage only. For spikes, choose **Spiked Pit** on a single floor.

The module cuts a matching hole in a dedicated upper floor Region with one level and a single Define Surface behaviour. Shared or multi-behaviour floors and intervening surfaces that block the drop require manual setup. If you already have a dedicated cover and landing, choose **Lower floor** with the cover's name instead and draw over that cover. Only link a surface that can be disabled in its entirety. Keep a manually linked cover aligned with the trap. Generated surfaces and openings follow the tile and are removed with it. Leave the generated hole shape unedited so the module can identify it during cleanup.

Confirm **Trigger Trap**. If a save is requested, resolve it and move anyone who escaped off the cover before choosing **Open cover**. Everyone still on the opening loses support, even during a manual activation without a target. Click the native **Falling** indicator as GM to descend and resolve fall damage. The pit stays open until **Reset Trap** or a scene reset restores the cover. Resetting does not lift a character who already landed.

## Automatic free JB2A animations (0.2.37)

Enable **JB2A Free Content** (`JB2A_DnD5e`) and **Sequencer** in your world. Existing and newly placed traps automatically get a free clip based on the trap type. It plays once at the center of the tile when the GM confirms **Trigger Trap**, alongside the built-in effects.

To choose a different clip, right-click the tile on the **Tiles** layer and open **Manage Trap**. Under **Free JB2A animation**, select a `.webm` from **User Data → modules → JB2A_DnD5e** and click **Save Animation**. Clearing the field and saving restores the automatic default.

**Spell Glyphs** show a blue rune at the glyph tile by default. As of 0.2.40, Fireball glyphs with a circular effect area play the free JB2A explosion at the center of that area. Trap Animator starts this animation directly through Sequencer, independently of the cast workflow. A saved clip override plays at the glyph tile.

As of 0.2.41, an active **Automated Animations** module can play its matching spell visual for a Spell Glyph. Trap Animator passes the saved spell, the glyph’s effect Region, and the affected tokens. Visuals that use a source token originate from the triggering token, or the first affected token for manual activation without a selected token. A saved clip override takes precedence. When the module or a source token is unavailable, or the API declines the animation, Trap Animator uses its free JB2A default if available.

As of 0.2.42, **Lightning Bolt** glyphs with a saved line area use a built-in blue-white bolt that crackles from the start of the line to its far end. A saved clip takes precedence. The built-in visual is independent of the JB2A setting and follows the drawn line. Spell targeting uses the wall-constrained effect area.

As of 0.2.43, the temporary Midi-QOL Region for the built-in Lightning Bolt is visible only on the **Regions** layer. Draw the spell line once during setup. Triggering the glyph during normal map play shows the bolt without the template outline.

As of 0.2.44, Fireball and other instantaneous spells remove their temporary Midi-QOL Region when the workflow returns. Failed or aborted workflows also clean up their temporary Region. The glyph keeps its saved spell area for the next activation.

To toggle playback for the whole world, go to **Game Settings → Configure Settings → Trap Animator → Use JB2A animations for traps**. It is enabled by default. Turning it off keeps your clip selections for when you turn it back on.

## Place a trap on the grid

On the **Tiles** toolbar, turn on **Snap to Vertices** before opening **Create Trap**. Once the module asks you to draw the trigger area, choose its size on the map.

- **One square** — Click anywhere inside the square. On a 5 ft grid, this places a 5 ft × 5 ft trap.
- **Larger trap** — Start in the top-left square and drag down and right. The top-left corner stays fixed while the opposite corner snaps to the nearest grid intersection. Release the mouse when the preview matches the size you want.

Press **Escape** to cancel placement. For a freehand rectangle, turn off **Snap to Vertices** and drag. Hex and gridless scenes always use freehand placement. Snapping also applies to summoning areas. You can still aim spells and position sliding wall endpoints freely.

## Place a floor pit

1. As GM, select the **Tiles** layer and click the skull icon labelled **Create Trap**.
2. Choose **Pit Trap** or **Spiked Pit** from the dropdown. Set the saving throw ability and DC, then click **Draw Trap Area** and [place the trigger area](#place-a-trap-on-the-grid).
3. With a GM connected, move a token into the new region. The GM receives a private confirmation card. Choose **Trigger Trap** to open the pit and request a Dexterity save, or **Ignore**.

The tool creates the transparent tile, captures the floor beneath it, and creates a matching Scene Region on the currently viewed level. The capture leaves out tokens, the grid, lighting, and fog. The pit stays open across reloads. Right-click its tile on the Tiles layer, then use **Manage Trap** (skull icon) to disarm, rearm, manually trigger, show, or hide it. Rearming closes an open pit.

The GM sees a thin amber outline around configured trap tiles on the viewed level. Hovering over an outlined tile shows the trap type. Players see the visible effects when a trap activates. The outline and hover label are GM-only.

You can also set up an existing tile manually. Draw a Scene Region over it, add **Floor Pit**, paste the tile UUID into **Trigger tile ID or UUID**, and use **Capture Trap Base** on the tile’s right-click controls. Check **Spiked pit** in the behavior if wanted.

Use **Recapture Trap Base** after changing the map artwork or moving, resizing, or rotating the tile. If you move the trap, move its region too. The pit visual follows the scene’s normal lighting and fog. Set **Pit depth (ft)** when creating or editing a pit. The default is 10 ft. Each full 10 ft adds 1d6 bludgeoning damage, up to 20d6. The module does not change token elevation.

### Resolve a spiked pit

Set **Extra piercing damage** to a dice formula such as `2d6` (the default), `1d8+3`, or a fixed number. Choose **Spike save** separately from the save to avoid falling.

- **No save** adds the piercing damage to the fall.
- **An ability** shows the spike DC (default 15). A successful spike save prevents only the piercing damage. If the creature fails the initial save, click **Fell? Request spike save** on the GM result card. Skip that button if the creature avoided the fall. With the initial save disabled, the spike save is requested directly.

The GM card lists depth and damage. For standard pits, a failed save or activation without a save produces a public damage card when there is a target and damage to roll.

### Use a pit with Monk’s Active Tile Triggers

1. On the trap tile, open **Triggers → Setup**, enable **Active**, and select **Enter**. Set **Min. Required to Trigger** to 0.
2. Under **Actions**, add **Trap Animator → Pit Trap**. Optionally enable **Spiked pit**, then click **Update Tile**.
3. Right-click the unlocked tile and use **Capture Trap Base** to capture the floor cover.
4. Move a token into the tile to send the GM a confirmation card. Right-click the tile and use **Reset Floor Pit** to close it again.

Choose one entry trigger for each pit. A pit configured through Monk’s uses that tile as its floor cover and trigger area.

## Place a dart wall

1. On the **Tiles** layer, click **Create Trap**, choose **Dart Wall** from the dropdown, set the saving throw ability and DC, then click **Draw Trap Area** and [place the trigger area](#place-a-trap-on-the-grid).
2. Open the new region’s **Dart Wall** behavior to set its save DC or **Launch wall ID or UUID**. With no wall selected, the volley starts at the midpoint of the tile’s left edge.
3. With a GM connected, move a token into the region. The GM receives **Trigger Trap** and **Ignore** choices. After confirmation and movement finishes, darts aim at the token’s current center. In D&D 5e, the GM and the triggering actor’s owners receive a private **Roll Dexterity Save** button that opens the native save dialog. The default save DC is 15.

If you use Monk’s Active Tile Triggers 14.01 or later, you can also use its existing **Trap Animator → Dart Wall** action. Use one trigger per trap to avoid a double volley.

### Poison Gas

Foundry clips the cloud Region to movement-blocking walls and closed doors. Open doors allow the gas through within its radius. This applies to both the initial saves and end-of-turn saves. The active GM’s client applies the same wall restriction to existing cloud Regions when the world loads. Older traps with a single combined Region have that Region clipped, so recreate them if you need a separate trigger footprint.

Use **Activation method** when creating a trap or editing its trigger Region behavior. **Pressure plate** requires a token at the trigger tile’s elevation. This is the default for pits and spiked pits. **Motion sensor** also detects elevated tokens moving into the Region and is the default for dart walls and poison gas. The GM can trigger either method manually. A poison gas trap’s activation method controls its trigger. Once released, the cloud affects tokens in its own Region.

On the **Tiles** layer, click **Create Trap**, select **Poison Gas**, set **Gas radius** in scene distance units, and draw the trigger area. The gas covers a separate circular region centered on the trigger tile. The default radius is 10 scene units. To resize it later, edit the circle in the **Poison Gas Cloud** region. Gas traps created before the radius setting retain their combined region. The default D&D 5e save is Constitution DC 15. When a token enters or the GM requests manual activation, the GM gets one confirmation card for the trap. When the GM triggers it, every token inside the region saves immediately. In combat, the cloud remains active for the activation round and the next two rounds. Combatants ending their turns inside the region save while it is active. Outside combat, each activation prompts only the initial area saves. Disarming or resetting the trap clears the active cloud. The GM adjudicates the effect of each failed save.

## Investigate and disarm traps (0.4.2)

The GM handles initial Perception checks as usual. When a character examines a trap, right-click its area on the map. **Manage Trap** and **Edit Trap** appear on the left. **Investigate Trap**, **Disarm Trap** and **Reset Trap** appear on the right. If a token covers the trap, switch to the Tiles layer first.

1. Choose **Investigate Trap**, select a scene token, set the DC and click **Send Roll**. The public request omits the trap name and DC. The GM gets the result and decides what to reveal. Investigation leaves the trap unchanged.
2. Choose **Disarm Trap** for an armed trap. Select a skill, ability or available tool. For a tool, select the governing ability as well. Set the DC and send the request.
3. An owner of the selected actor or the GM clicks **Roll Public Check**. The request and dice result appear in public chat. The trap identity, DC, comparison and outcome controls remain private to the GM.
4. After the disarm roll, the active GM chooses **Disarm Trap**, **Leave Armed** or **Trigger Trap**, regardless of success or failure. Closing the dialog leaves the trap alone. Triggering immediately uses the acting token and the trap’s normal effect area, saves and damage. It does not ask for a second confirmation.

The GM can roll for an NPC or an offline player. The private GM card shows each visible roll against the DC and reports the ability used when supplied by the system. A single decision resolves the attempt.

Keep the GM card, player request and roll in chat until the check is resolved. These messages allow the active GM to recover outstanding checks after a reload or GM change. Requests created before v0.4.1 need to be sent again after upgrading. Resetting the trap invalidates earlier disarm decisions, including an open trap selection dialog.

## GM control

As of 0.2.39, a GM confirmation accepted while the card is present can finish even if the card is deleted during activation. Spell Glyph confirmations report whether the workflow completed, needs manual resolution, or could not be confirmed.

Every trap fires once per reset. When the active GM confirms **Trigger Trap**, the tile is marked **Triggered** and any other pending confirmations for that tile are cancelled. Movement and manual activation, including **No actor**, cannot fire it again until the GM uses **Reset Trap**. The triggered state survives a reload. **Ignore** leaves the trap armed.

An existing gas cloud continues for its normal duration and a queued summon can still appear. Resetting clears the cloud or cancels a pending summon. Separate trap tiles work independently.

Right-click a trap tile and choose **Manage Trap** to check its state. Armed traps offer **Trigger Manually** and **Disarm**. Use **Reset Trap** to rearm a triggered or disarmed trap.

Pit and dart saves default to Dexterity DC 15. Region behaviors and Monk actions expose the DC and request-save option. Movement is not paused; damage and conditions remain GM-resolved, and no elevation changes are applied. A failed save does not stop movement. Configure one entry mechanism per trap (Regions or Monk’s).

Right-click the trap area directly on the map (any layer) to access the trap controls. Reset closes an open pit, rearms the trap, and retires pending GM cards. It preserves Show/Hide state. Overlapping traps each have their own named menu section. Right-clicking outside traps retains normal map controls.

In **Game Settings → Configure Settings → Module Settings → Trap Animator**, **Use Midi-QOL for traps** is on by default. With the option enabled and Midi-QOL active, pit, dart wall, and poison gas saves use its workflow and save-prompt settings. Otherwise, Trap Animator sends its own save request to the GM and the target’s owners and uses GM resolution cards for spell traps.

## Spell Glyphs

Choose **Create Trap → Spell Glyph**, then drop a spell from a compendium or the world Items directory. You can also search both sources by name. The trap stores its spell copy and notes in a GM-only journal. Existing spell glyphs move that data to a private journal when the active GM loads the world.

### Place the spell template

The **trigger area** determines where a creature can set off the glyph. The **spell template** determines where the spell takes effect. Place the trigger first, then aim the spell.

1. Choose **Motion sensor**, **Pressure plate** or **Manual only**. Check the effect shape and dimensions filled in from the spell.
2. Choose an **Area origin**. For Lightning Bolt, select **Line** and check its length and width.
3. Click **Continue** and [place the trigger area](#place-a-trap-on-the-grid).
4. Place the template using the instructions below. Press **Escape** to cancel placement.

| Effect | Start at glyph centre | Pick a point |
| --- | --- | --- |
| Line, including Lightning Bolt | Move the pointer to preview the direction from the glyph. Click to confirm. | Click the starting point, move the pointer to aim, then click again. You can also drag from the starting point and release. |
| Cone | Click in the direction the cone should face. | Drag from the cone’s tip and release to confirm. |
| Circle or centred square | The template centres on the glyph automatically. | Click the desired centre on the map. |

**Thunderwave** uses the glyph as the midpoint of one edge. Click in the direction it should extend. Spells targeting only the triggering token need no template.

**To redirect an existing Lightning Bolt**, right-click the glyph and choose **Edit Trap**. Check **Reposition effect area**, click **Save Spell Glyph**, then aim on the map. The glyph reuses that direction each time it fires.

### Resolve a spell glyph

When the GM confirms activation, Midi-QOL runs a usable spell activity from the saved copy without spending spell slots or resources. Trap Animator uses a shared GM-only **Spell Glyph** actor behind the scenes. Its default spellcasting stats are DC 15 and +7 to hit when the spell uses the caster’s stats. A targeted spell uses the triggering token. An area spell uses the geometry saved on the glyph, and Midi-QOL gets a separate template for each cast. When the active GM loads the world, existing glyphs move their geometry onto the glyph and discard the old module-created effect Region if it is unused and has no behaviors. With multiple usable activities, Midi-QOL can prompt the GM to choose one. Traps without supported automation use a private GM resolution card. If automation does not confirm completion, check its workflow before applying the spell manually.

Movement-blocking walls and closed doors clip a glyph’s effect area at activation. Open doors allow the effect through within its configured area. Target selection and the Midi-QOL template use that same wall restriction.

A **★** in the spell picker identifies recognized automation and labels it **CPR**, **Gambit**, or **Midi-QOL**. Selecting a CPR or Gambit compendium spell preserves its automation data and source in the trap’s private copy. With the provider and Trap Animator’s Midi-QOL integration active, the saved spell runs through the provider’s normal Midi-QOL hooks.

An area spell can be manually triggered without selecting an actor. For a creature-targeted glyph, select one token or choose **No actor** to skip spell automation. Right-click the glyph and choose **Edit Trap** to replace or remove its spell, change the activation method, or reposition its effect. After reloading Foundry, request a fresh confirmation for any trap that was pending.

## Sliding Wall (0.5.4)

Choose **Create Trap → Sliding Wall**. Draw the trigger area, then drag across the passage from the side the wall should slide out of. A pressure plate is the default activation method. Confirm the GM card, or choose **All in area** for a manual test. **No actor** skips saves.

The default is a DC 15 Dexterity save for each character in the wall's path or within one square on either side. Use **Edit Trap** to change the ability or DC. The pressure plate can be elsewhere. The person who steps on it only rolls if also near the wall.

Resolve the saves in chat, then move the tokens as GM. Successful adjacent characters can dive through, while others stay on their side. Move anyone directly in the path clear before pressing **Close wall**. The GM can retry without repeating saves. **Keep open** cancels outstanding saves. **Reset Trap** removes the barrier and rearms the trigger, including after an earlier blocked activation.

## Swinging Blade

Choose **Create Trap → Swinging Blade** and draw the rectangle the blade will sweep. The default trigger is a pressure plate. When the GM confirms activation, the blade sweeps along the long axis of the drawn area and every token currently inside can be affected. **Trigger Manually** also works without choosing actors.

The default save is Dexterity DC 15. A failure rolls 2d6 slashing damage for GM approval, and a successful save avoids it.

## Summoning Trap

Choose **Create Trap → Summoning Trap**. Drop an NPC from World Actors or a compendium, or search for it. Pick how many creatures to summon and whether they appear immediately or at the start of the next combat round. Outside combat the summon is immediate. Draw the trigger first, then draw a separate area for the creatures to appear.

When the GM confirms activation, Foundry places unlinked tokens in available space in the spawn area. If a compendium NPC is used, the module imports a GM-only world actor and reuses it for future summons. Use **Edit Trap** to change the creature, count, timing, activation method, or spawn area. **Reset Trap** cancels a queued summon or rearms a spent trap. Previously summoned creatures remain on the map.

## Creation settings (0.2.6)

Create Trap now uses a trap dropdown. Selecting a type reveals the saving throw settings in the same window. Choose Strength, Dexterity, Constitution, Intelligence, Wisdom or Charisma, and a positive whole-number DC. Defaults are Dexterity DC 15. Disable Request saving throw for an animation-only trap. The saved ability and DC are used by both entry confirmation and manual triggering. Existing traps and save cards without an ability retain Dexterity. You can edit these settings later in the Region behavior or Monk action.

## Wall Press and Falling Ceiling (0.2.45)

Draw a rectangular area for either trap. Wall Press moves two opposing walls together across the shorter dimension (left and right for a square). Falling Ceiling drops a slab over the entire area. Both animations clear after impact and leave movement unobstructed.

Both default to a pressure plate. Trigger manually from Manage Trap without selecting a token. In D&D 5e, each token with an actor inside the region when triggered gets a saving throw for 2d6 bludgeoning damage on failure. Dexterity is the default. You can change the ability and DC or disable saves.

## Manual activation (0.3.2)

In Manage Trap, choose No actor to activate without saves or spell automation. Pits still open, walls still move and summons still appear. Darts aim at the trap centre. Gas plays its animation without leaving an active cloud.

For a targeted trap, choose a character or NPC on the scene. For an area trap, choose All in area to resolve against occupants. Click Trigger Manually and confirm on the GM chat card.
