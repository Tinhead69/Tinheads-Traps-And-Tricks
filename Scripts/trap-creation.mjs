import { pickPitLanding } from "./pit-landing.mjs";
import { trapDialog } from "./trap-dialog.mjs";
import { pitSettings, SPIKE_SAVES } from "./trap-cards.mjs";
import { ACTIVATION_METHODS, MOVEMENT_WALL_RESTRICTION, SAVE_ABILITIES, creationSettings } from "./trap-settings.mjs";
import { FLOOR_PIT, saveSnapshot } from "./tile-snapshot.mjs";
import { confirmFall, createPitSurfaces, fillCoverChoices, hasLowerPitFloor, removePitSurfaces, validateCover } from "./pit-cover.mjs";
import { configureSpellTrap, spellAreaShape, storePrivateSpell } from "./spell-trap.mjs";
import { SLIDING_WALL, parseBarrier } from "./sliding-wall.mjs";
import { SUMMONING_TRAP, configureSummoningTrap, summoningSettings } from "./summoning-trap.mjs";

const ID = "trap-animator";
let cancelPlacement;

Hooks.on("getSceneControlButtons", controls => {
  if (!controls.tiles) return;
  controls.tiles.tools.createTrap = {
    name: "createTrap",
    title: "Create Trap",
    icon: "fa-solid fa-skull-crossbones",
    order: Object.keys(controls.tiles.tools).length,
    button: true,
    visible: game.user.isGM,
    onChange: () => createTrap().catch(error => {
      console.error("Trap Animator | Could not create trap", error);
      ui.notifications.error(error.message || "Trap Animator could not create the trap.");
    })
  };
});

Hooks.on("canvasTearDown", () => cancelPlacement?.());

async function createTrap() {
  if (!game.user.isGM || !canvas.ready) return;
  cancelPlacement?.();
  const scene = canvas.scene;
  const level = canvas.level;
  const configuration = await configureTrap();
  if (!configuration || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  const {type, ...settings} = configuration;
  if (type === "spell") {
    const spellSettings = await configureSpellTrap({activationMethod:settings.activationMethod});
    if (!spellSettings || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
    Object.assign(settings, spellSettings);
  }
  if (type === "summoningTrap") {
    const summon = await configureSummoningTrap();
    if (!summon || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
    Object.assign(settings,{...summon,activationMethod:settings.activationMethod});
  }
  canvas.tiles.activate();
  if (verticesEnabled() && !canvas.grid.isSquare) {
    ui.notifications.warn("Trap snapping needs a square grid. Using freehand placement on this scene.");
  }
  const selectCells = !!settings.pitCover && canvas.grid.isSquare;
  ui.notifications.info(selectCells
    ? "Click one square or drag from the first square to the last in any direction. Escape cancels."
    : snapEnabled()
    ? "Click for one square or drag from the top left. Release to set the size. Escape cancels placement."
    : "Drag the trap area on the map. Escape cancels placement.");
  const bounds = await drawTrapArea(null,{selectCells});
  if (!bounds || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  if (type === "summoningTrap") {
    ui.notifications.info("Draw the area where the creatures should appear.");
    settings.spawn = await drawTrapArea();
    if (!settings.spawn || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  }
  if (type === "slidingWall") {
    ui.notifications.info("Drag from the edge the wall slides out of. " + (snapEnabled()
      ? "Both ends snap to the nearest grid intersection." : "Release to set the other end."));
    const placement = await drawBarrier();
    if (!placement || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
    settings.barrier = parseBarrier(placement.points);
    if (!settings.barrier) return ui.notifications.warn("Draw a wall with two different endpoints.");
  }
  if (type === "spell" && settings.area.shape !== "none") {
    const center = {x:bounds.x+bounds.width/2, y:bounds.y+bounds.height/2};
    settings.effectShape = await placeSpellArea(settings.area, scene, center);
    if (!settings.effectShape || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  }
  if (type==="pit" && settings.customLanding) {
    settings.pitLanding=await pickPitLanding();
    if (!settings.pitLanding || !canvas.ready || canvas.scene!==scene || canvas.level!==level) return;
    settings.pitCover="";
  }
  if (settings.pitCover) {
    if (!await confirmFall(scene,level,bounds,settings.pitCover)) return;
    if (!canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  }
  const { tile } = await createTrapDocuments(scene, bounds, type, level, settings);
  if (!tile) return;
  tile.object?.control({ releaseOthers: true });
  ui.notifications.info("Trap created. Entering its region sends the GM a confirmation card.");
}

export function placeSpellArea(area, scene, tileCenter) {
  const pixelsPerUnit = scene.dimensions.size / scene.grid.distance;
  if (!Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0) throw new Error("Set a positive scene grid distance before placing the spell area.");
  const centered = area.position === "tile";
  if (centered && (area.shape === "circle" || (area.shape === "square" && !area.edgeOrigin))) {
    return spellAreaShape(area, tileCenter, tileCenter, pixelsPerUnit);
  }
  if (area.shape === "line") {
    ui.notifications.info(centered
      ? "Move the pointer to aim from the glyph, then click to confirm. Escape cancels."
      : "Click the line’s start, then click to aim, or drag to aim. Escape cancels.");
    return drawTrapArea((origin, pointer) => spellAreaShape(area, origin, pointer, pixelsPerUnit),
      {aimLine:true, fixedOrigin:centered ? tileCenter : null});
  }
  ui.notifications.info(centered
    ? "Click in the direction the glyph should aim. Escape cancels."
    : "Click to place the spell area, or drag from its origin to aim a cone or line. Escape cancels.");
  return drawTrapArea((origin, pointer) => spellAreaShape(area, centered ? tileCenter : origin, pointer, pixelsPerUnit));
}

function verticesEnabled() {
  return ui.controls.controls.tiles?.tools.snap?.active === true;
}

function snapEnabled() {
  return canvas.grid.isSquare && verticesEnabled();
}

function gridBounds({x,y},pointer,grid) {
  // Keep the first cell fixed even when dragging above or left of it.
  const extent = distance => Math.max(1, Math.round(distance / grid.size)) * grid.size;
  return {x,y,width:extent(pointer.x-x),height:extent(pointer.y-y)};
}

export function pitCellBounds(start,end,grid) {
  // A drag ending exactly on a grid line stops at that edge.
  const inward = (a,b)=>Math.sign(b-a)*Math.min(0.01,Math.abs(b-a)/2);
  const dx=inward(start.x,end.x), dy=inward(start.y,end.y);
  const a=grid.getTopLeftPoint({x:start.x+dx,y:start.y+dy});
  const b=grid.getTopLeftPoint({x:end.x-dx,y:end.y-dy});
  return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),
    width:Math.abs(a.x-b.x)+grid.size,height:Math.abs(a.y-b.y)+grid.size};
}

export function drawBarrier() {
  return drawTrapArea((origin,pointer)=>({
    type:"barrier", points:[origin.x,origin.y,pointer.x,pointer.y]
  }), {snapEndpoints:snapEnabled()});
}

export function drawTrapArea(makeSpellShape, {snapEndpoints=false, aimLine=false, fixedOrigin=null, selectCells=false} = {}) {
  const snap = selectCells || (!makeSpellShape && snapEnabled());
  const stage = canvas.stage;
  const rect = canvas.dimensions.rect;
  const overlay = new PIXI.Graphics();
  overlay.eventMode = "static";
  overlay.cursor = "crosshair";
  overlay.hitArea = new PIXI.Rectangle(rect.x, rect.y, rect.width, rect.height);
  overlay.zIndex = Number.MAX_SAFE_INTEGER;
  stage.addChild(overlay);
  stage.sortChildren();

  return new Promise(resolve => {
    let origin = fixedOrigin;
    let pressed = false;
    const hasDirection = p => Math.hypot(p.x-origin.x,p.y-origin.y) >= 2;
    const finish = bounds => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (!overlay.destroyed) overlay.destroy();
      if (cancelPlacement === cancel) cancelPlacement = undefined;
      resolve(bounds);
    };
    const cancel = () => finish(null);
    const onKeyDown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    const pointAt = event => {
      const point = event.getLocalPosition(stage);
      if (snapEndpoints) return canvas.grid.getSnappedPoint(point,{mode:CONST.GRID_SNAPPING_MODES.VERTEX});
      if (snap) return {x:point.x,y:point.y};
      return { x: Math.round(point.x), y: Math.round(point.y) };
    };
    const areaAt = point => selectCells ? pitCellBounds(origin ?? point,point,canvas.grid) : snap ? gridBounds(origin,point,canvas.grid) : ({
      x: Math.min(origin.x, point.x), y: Math.min(origin.y, point.y),
      width: Math.abs(point.x - origin.x), height: Math.abs(point.y - origin.y)
    });
    cancelPlacement = cancel;
    window.addEventListener("keydown", onKeyDown, true);
    overlay.on("pointerdown", event => {
      event.stopPropagation();
      if (event.button === 2) return cancel();
      if (event.button !== 0) return;
      pressed = true;
      if (!aimLine || !origin) origin = snap && !selectCells ? canvas.grid.getTopLeftPoint(pointAt(event)) : pointAt(event);
      if (snap) preview(event);
    });
    function preview(event) {
      if (!origin && !selectCells) return;
      event.stopPropagation();
      const pointer = pointAt(event);
      if (aimLine && !hasDirection(pointer)) return overlay.clear();
      overlay.clear().lineStyle(2 / stage.scale.x, 0xffaa33, 1).beginFill(0xffaa33, 0.15);
      if (makeSpellShape) {
        const shape = makeSpellShape(origin, pointer);
        if (shape.type === "barrier") {
          const [x,y,endX,endY] = shape.points;
          overlay.moveTo(x,y).lineTo(endX,endY);
        } else if (shape.type === "circle") overlay.drawCircle(shape.x, shape.y, shape.radius);
        else overlay.drawPolygon(shape.points);
      } else {
        const area = areaAt(pointer);
        overlay.drawRect(area.x, area.y, area.width, area.height);
      }
      overlay.endFill();
    }
    overlay.on("pointermove", preview);
    const drop = event => {
      if (!origin) return;
      event.stopPropagation();
      if (aimLine && (!pressed || event.button !== 0)) return;
      pressed = false;
      if (snapEndpoints && !hasDirection(pointAt(event))) {
        origin=null;
        overlay.clear();
        ui.notifications.warn("Drag between two different grid intersections.");
        return;
      }
      if (aimLine && !hasDirection(pointAt(event))) return;
      if (makeSpellShape) return finish(makeSpellShape(origin, pointAt(event)));
      const area = areaAt(pointAt(event));
      finish(area.width > 0 && area.height > 0 ? area : null);
    };
    overlay.on("pointerup", drop);
    overlay.on("pointerupoutside", drop);
  });
}

const trapTypes = {
  pit: { name: "Pit Trap", behavior: FLOOR_PIT, description: "Avoid falling into the pit." },
  spikedPit: { name: "Spiked Pit", behavior: FLOOR_PIT, description: "Avoid falling into the spiked pit." },
  dart: { name: "Dart Wall", behavior: `${ID}.dartWall`, description: "Avoid the dart volley." },
  poisonGas: { name: "Poison Gas", behavior: `${ID}.poisonGas`, description: "Draw the area that triggers the trap. The gas spreads from its center to the specified radius." },
  spell: {name:"Spell Glyph", behavior:`${ID}.spellTrap`, description:"Choose a spell and click Continue. Draw the trigger area first. For a directional spell such as Lightning Bolt, aim the template on the map after drawing the glyph."},
  slidingWall: {name:"Sliding Wall", behavior:SLIDING_WALL, description:"Draw the trigger, then the wall. Saves apply within 5 ft of the wall."},
  wallPress: {name:"Wall Press", behavior:`${ID}.wallPress`, description:"Draw the press area. Opposite walls close across its shorter dimension. Save against 2d6 bludgeoning damage."},
  fallingCeiling: {name:"Falling Ceiling", behavior:`${ID}.fallingCeiling`, description:"Draw the ceiling footprint. Creatures inside save against 2d6 bludgeoning damage."},
  swingingBlade: {name:"Swinging Blade", behavior:`${ID}.swingingBlade`, description:"Draw the blade’s sweep. Creatures inside save against 2d6 slashing damage."},
  summoningTrap: {name:"Summoning Trap", behavior:SUMMONING_TRAP, description:"Choose a creature, then draw the trigger and the spawn area."}
};

export async function createTrapDocuments(scene, bounds, type, level = null, settings = {}) {
  if (!game.user.isGM) throw new Error("Only the GM can create traps.");
  if (!Object.hasOwn(trapTypes, type)) throw new Error("Choose a trap type.");
  const {name, behavior} = trapTypes[type];
  const activationMethod = settings.activationMethod ?? ([FLOOR_PIT,SLIDING_WALL,`${ID}.swingingBlade`,`${ID}.wallPress`,`${ID}.fallingCeiling`].includes(behavior) ? "pressurePlate" : "motionSensor");
  if (!Object.hasOwn(ACTIVATION_METHODS, activationMethod) && !(type === "spell" && activationMethod === "manual")) throw new Error("Choose an activation method.");
  const save = creationSettings({saveAbility: type === "poisonGas" ? "con" : "dex", ...settings});
  const barrier = type === "slidingWall" ? parseBarrier(settings.barrier) : null;
  const summon = type === "summoningTrap" ? summoningSettings(settings) : null;
  if (type === "slidingWall" && !barrier) throw new Error("Place the sliding wall barrier.");
  let cloudRadius;
  if (type === "poisonGas") {
    cloudRadius = Number(settings.gasRadius ?? 10) * scene.dimensions.size / scene.grid.distance;
    if (!Number.isFinite(cloudRadius) || cloudRadius <= 0) throw new Error("Enter a positive gas radius in scene distance units.");
  }
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error("Draw a trap with a positive width and height.");
  }
  let tile;
  let region;
  let cloudRegion;
  let spellEntry;
  try {
    [tile] = await scene.createEmbeddedDocuments("Tile", [{
      name, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
      width: bounds.width, height: bounds.height, anchorX: 0.5, anchorY: 0.5,
      rotation: 0, elevation: (settings.pitCover ? level?.elevation.base : level?.elevation.bottom) ?? 0,
      texture: { src: `modules/${ID}/art/transparent.svg`, fit: "fill" }
    }]);
    if (!tile) throw new Error("Foundry could not create the trap tile.");
    if (behavior === FLOOR_PIT) {
      if (!tile.object) throw new Error("Foundry could not display the new trap tile.");
      await tile.object.draw();
      const {previewPitCapture} = await import("./pit-map-capture.mjs");
      const {tileFrame} = await import("./tile-snapshot.mjs");
      const capture = await previewPitCapture(tile.object,tile,tileFrame(tile));
      if (!capture) {
        await tile.delete();
        return null;
      }
      await saveSnapshot(tile.object,tile,capture);
      if (settings.pitCover?.startsWith("new:")) {
        settings.pitCover = await createPitSurfaces(tile,level,settings.pitCover.slice(4));
      } else if (settings.pitCover) validateCover(tile, settings.pitCover);
    }
    if (!canvas.ready || canvas.scene !== scene || (canvas.level ?? null) !== level) {
      throw new Error("The viewed scene or level changed during trap creation. Create the trap again on the desired floor.");
    }
    let system;
    if (type === "spell") {
      if (settings.spell?.type !== "spell") throw new Error("Choose a spell first.");
      if (settings.area.shape !== "none") {
        if (!settings.effectShape) throw new Error("Place the spell’s effect area.");
      }
      spellEntry = await storePrivateSpell(settings.spell,settings.notes);
      if (!spellEntry) throw new Error("Foundry could not store the private spell.");
      system = {tileId:tile.uuid, activationMethod,
        payload:{journalId:spellEntry.id, area:settings.area,
          ...(settings.effectShape ? {effectGeometry:{shapes:[settings.effectShape],levels:level ? [level.id] : []}} : {})}};
    } else if (type === "summoningTrap") system = {tileId:tile.uuid,activationMethod,summon};
    else if (type === "slidingWall") system = {tileId:tile.uuid,barrier:barrier.join(","),diveMode:settings.diveMode ?? "jump",diveFeet:settings.diveFeet ?? 5,diveMinimum:!!settings.diveMinimum,activationMethod,...save};
    else if (["swingingBlade","wallPress","fallingCeiling"].includes(type)) system = {tileId:tile.uuid,activationMethod,...save};
    else if (type === "dart") system = {tileId:tile.uuid, wallId:"", activationMethod, ...save};
    else if (behavior === FLOOR_PIT) system = {tileId:tile.uuid, spikes:type === "spikedPit", ...pitSettings(settings), activationMethod, ...save};
    else system = {tileId:tile.uuid, areaRole:"trigger", activationMethod, ...save};
    [region] = await scene.createEmbeddedDocuments("Region", [{
      name,
      ...(type === "spell" ? {visibility:CONST.REGION_VISIBILITY.GAMEMASTER} : {}),
      flags:{[ID]:{ownerTile:tile.uuid}},
      shapes: [tile.shape.toObject()],
      levels: level ? [level.id] : [],
      behaviors: [{
        name,
        type: behavior,
        system
      }]
    }]);
    if (!region) throw new Error("Foundry could not create the trap region.");
    if (type === "poisonGas") {
      const {x, y} = tile.shape.center;
      [cloudRegion] = await scene.createEmbeddedDocuments("Region", [{
        name: "Poison Gas Cloud",
        flags:{[ID]:{ownerTile:tile.uuid}},
        restriction: {...MOVEMENT_WALL_RESTRICTION},
        shapes: [{type:"circle", x, y, radius:cloudRadius, gridBased:false}],
        levels: level ? [level.id] : [],
        behaviors: [{name:"Poison Gas Cloud", type:behavior, system:{tileId:tile.uuid, areaRole:"cloud", ...save}}]
      }]);
      if (!cloudRegion) throw new Error("Foundry could not create the gas cloud region.");
    }
    return { tile, region };
  } catch (error) {
    if (cloudRegion) await cloudRegion.delete();
    if (region) await region.delete();
    if (spellEntry) await spellEntry.delete();
    if (tile && settings.pitCover) await removePitSurfaces(tile);
    if (tile) await tile.delete();
    throw error;
  }
}

export function configureTrap() {
  const abilities = Object.entries(SAVE_ABILITIES).map(([key,label]) => `<option value="${key}" ${key === "dex" ? "selected" : ""}>${label}</option>`).join("");
  const types = Object.entries(trapTypes).map(([key, trap]) => `<option value="${key}">${trap.name}</option>`).join("");
  const methods = Object.entries(ACTIVATION_METHODS).map(([key,label]) => `<option value="${key}">${label}</option>`).join("");
  return foundry.applications.api.DialogV2.wait({
    ...trapDialog(520),
    window:{title:"Create Trap"}, rejectClose:false,
    content:`<div class="ta-create"><div class="form-group"><label>Trap type</label><select name="trapType" required>
      <option value="">Choose a trap…</option>${types}</select></div>
      <fieldset data-trap-settings hidden disabled style="display:none">
        <p data-trap-description></p>
        <p class="hint" data-placement-guide></p>
        <div class="form-group"><label>Activation method</label><select name="activationMethod">${methods}</select></div>
        <div class="form-group"><label>Request saving throw</label><input name="requestSave" type="checkbox" checked></div>
        <div class="ta-save-row">
          <div class="form-group"><label>Ability</label><select name="saveAbility">${abilities}</select></div>
          <div class="form-group"><label>Save DC</label><input name="saveDC" type="number" value="15" min="1" step="1" required></div>
        </div>
        <fieldset data-dive hidden>
          <div class="form-group"><label>Reaction on success</label><select name="diveMode"><option value="jump">Standing long jump</option><option value="half">Half walking speed</option><option value="fixed">Fixed distance</option><option value="none">None</option></select></div>
          <div class="form-group"><label>Fixed distance (ft)</label><input name="diveFeet" type="number" min="1" step="1" value="5" required></div>
          <div class="form-group"><label>Minimum 5 ft standing jump</label><input type="checkbox" name="diveMinimum"></div>
        </fieldset>
        <div data-pit-destination>
          <div class="form-group"><label>Pit destination</label><select name="pitDestination">
            <option value="standard">Standard pit</option>
            <option value="location">Drop to location</option>
            <option value="lower">Drop to lower floor</option>
          </select></div>
          <div class="form-group" data-lower-floor hidden><label>Lower floor / cover</label><select name="pitCover"></select></div>
          <p class="hint" data-location-hint hidden>After drawing the pit, choose and confirm the landing on the map.</p>
          <p class="hint" data-lower-hint hidden>Create a matching cover and landing, or link an existing cover.</p>
        </div>
        <div class="form-group" data-pit-depth><label>Pit depth (ft)</label><input name="pitDepth" type="number" required min="1" step="1" value="10"></div>
        <fieldset data-spikes><legend>Spike effects</legend>
          <div class="form-group"><label>Extra piercing damage</label><input name="spikeDamage" type="text" required value="2d6"></div>
          <div class="form-group"><label>Spike save</label><select name="spikeSave">${Object.entries(SPIKE_SAVES).map(([key,label]) => `<option value="${key}">${label}</option>`).join("")}</select></div>
          <div class="form-group"><label>Spike save DC</label><input name="spikeDC" type="number" min="1" step="1" required value="15"></div>
        </fieldset>
      </fieldset>
      <div class="form-group" data-gas-radius hidden style="display:none">
        <label>Gas radius (scene distance units)</label><input name="gasRadius" type="number" value="10" min="0" step="any" required disabled>
      </div></div>`,
    render:(event,dialog) => bindTrapConfiguration(dialog.element),
    buttons:[{action:"create",label:"Draw Trap Area",default:true,callback:(event,button) => {
      const form = button.form;
      const type = form.elements.trapType.value;
      if (type === "spell") return {type, activationMethod:"motionSensor"};
      if (type === "summoningTrap") return {type,activationMethod:form.elements.activationMethod.value};
      if (!form.reportValidity()) throw new Error("Choose a trap and enter a valid save DC.");
      const gasRadius = form.elements.gasRadius.valueAsNumber;
      if (type === "poisonGas" && !(gasRadius > 0)) throw new Error("Enter a positive gas radius.");
      const f = form.elements;
      const pit = ["pit","spikedPit"].includes(type) ? pitSettings({pitDepth:f.pitDepth.value,spikeDamage:type === "spikedPit" ? f.spikeDamage.value : undefined,spikeSave:type === "spikedPit" ? f.spikeSave.value : "none",spikeDC:f.spikeDC.value}) : {};
      if (type === "pit") {
        pit.customLanding=f.pitDestination.value==="location";
        pit.pitCover=f.pitDestination.value==="lower" ? f.pitCover.value : "";
        if (f.pitDestination.value==="lower" && (!pit.pitCover || pit.pitCover==="unavailable"))
          throw new Error("Choose an available lower floor or cover.");
      }
      return {type, ...pit, ...(type==="slidingWall"?{diveMode:f.diveMode.value,diveFeet:f.diveFeet.valueAsNumber || 5,diveMinimum:f.diveMinimum.checked}:{}), gasRadius, activationMethod:form.elements.activationMethod.value,...creationSettings({
        requestSave:form.elements.requestSave.checked,
        saveAbility:form.elements.saveAbility.value,saveDC:form.elements.saveDC.value
      })};
    }},{action:"cancel",label:"Cancel",callback:()=>null}]
  });
}
export function bindTrapConfiguration(element) {
  const type = element.querySelector('[name="trapType"]');
  const fieldset = element.querySelector('[data-trap-settings]');
  const request = element.querySelector('[name="requestSave"]');
  const ability = element.querySelector('[name="saveAbility"]');
  const dc = element.querySelector('[name="saveDC"]');
  const {distance, units} = canvas.scene.grid;
  const square = distance && units ? "one " + distance + " " + units + " square" : "one grid square";
  const guide = element.querySelector("[data-placement-guide]");
  const normalGuide = snapEnabled()
    ? "Click for " + square + " or drag from the top left. Release to set the size. Escape cancels."
    : "Drag to set the size. Escape cancels." + (canvas.grid.isSquare ? " Turn on Snap to Vertices in the Tiles toolbar to place a single square with one click." : "");
  const description = element.querySelector('[data-trap-description]');
  const draw = element.querySelector('[data-action="create"]');
  const radiusField = element.querySelector('[data-gas-radius]');
  const radiusInput = element.querySelector('[name="gasRadius"]');
  const method = element.querySelector('[name="activationMethod"]');
  const depth = element.querySelector("[data-pit-depth]");
  const cover = element.querySelector('[name="pitCover"]');
  fillCoverChoices(cover,canvas.scene,canvas.level?.id,canvas.level?.elevation.base,"",true);
  const spikes = element.querySelector("[data-spikes]");
  const destination=element.querySelector('[name="pitDestination"]');
  const lowerOption=destination.querySelector('[value="lower"]');
  const lowerRow=element.querySelector('[data-lower-floor]');
  const locationHint=element.querySelector('[data-location-hint]');
  const lowerHint=element.querySelector('[data-lower-hint]');
  lowerOption.disabled=!hasLowerPitFloor(canvas.scene,canvas.level?.id,canvas.level?.elevation.base);
  for (const option of [...cover.options]) if (!option.value || option.value==="unavailable") option.remove();
  if (!cover.options.length) lowerOption.disabled=true;
  const spikeSave = spikes.querySelector('[name="spikeSave"]');
  const spikeDC = spikes.querySelector('[name="spikeDC"]');
  const dive=element.querySelector("[data-dive]");
  dive?.addEventListener("change",()=>update());
  const update = () => {
    if (dive) {
      dive.disabled=dive.hidden=type.value!=="slidingWall" || !request.checked;
      dive.style.display=dive.hidden?"none":"";
      for (const [field,mode] of [["diveFeet","fixed"],["diveMinimum","jump"]]) {
        const input=dive.querySelector('[name="'+field+'"]');
        input.disabled=dive.querySelector("select").value!==mode;
        input.closest(".form-group").style.display=input.disabled?"none":"";
      }
    }
    const pit = ["pit","spikedPit"].includes(type.value);
    cover.closest("[data-pit-destination]").hidden = type.value !== "pit";
    destination.disabled=type.value!=="pit";
    if (lowerOption.disabled && destination.value==="lower") destination.value="standard";
    const lower = type.value==="pit" && destination.value==="lower";
    lowerRow.hidden=!lower; lowerRow.style.display=lower?"":"none";
    cover.disabled=!lower;
    for (const [hint,show] of [[locationHint,type.value==="pit" && destination.value==="location"],[lowerHint,lower]]) {
      hint.hidden=!show; hint.style.display=show?"":"none";
    }
    guide.textContent = lower && canvas.grid.isSquare
      ? "Click a square or drag across whole squares in any direction. The highlighted area sets the trigger, cover and landing."
      : normalGuide;
    depth.style.display = pit && !lower ? "" : "none";
    depth.querySelector("input").disabled = !pit || lower;
    spikes.disabled = type.value !== "spikedPit";
    spikes.style.display = spikes.disabled ? "none" : "";
    spikeDC.disabled = spikeSave.value === "none";
    spikeDC.closest(".form-group").style.display = spikeDC.disabled ? "none" : "";
    request.closest(".form-group").querySelector("label").textContent = pit ? "Save to avoid falling" : "Request saving throw";
    const chosen = Object.hasOwn(trapTypes, type.value);
    const showSettings = chosen && type.value !== "spell";
    fieldset.hidden = !showSettings; fieldset.disabled = !showSettings; fieldset.style.display = showSettings ? "" : "none";
    const usesSave = type.value !== "summoningTrap";
    request.disabled = !usesSave;
    ability.disabled = dc.disabled = !usesSave || !request.checked;
    request.closest(".form-group").hidden = !usesSave;
    ability.closest(".ta-save-row").hidden = ability.disabled;
    description.textContent = chosen ? trapTypes[type.value].description : "";
    const gas = type.value === "poisonGas";
    radiusField.hidden = radiusInput.disabled = !gas;
    radiusField.style.display = gas ? "" : "none";
    if (draw) {
      draw.disabled = !chosen;
      draw.textContent = type.value === "spell" ? "Choose Spell" : type.value === "summoningTrap" ? "Choose Creature" : "Draw Trap Area";
    }
  };
  type.addEventListener("change", () => {
    ability.value = type.value === "poisonGas" ? "con" : "dex";
    method.value = Object.hasOwn(trapTypes, type.value) && [FLOOR_PIT,SLIDING_WALL,`${ID}.swingingBlade`,`${ID}.wallPress`,`${ID}.fallingCeiling`].includes(trapTypes[type.value].behavior) ? "pressurePlate" : "motionSensor";
    update();
  });
  spikeSave.addEventListener("change",update);
  destination.addEventListener("change",update);
  cover.addEventListener("change",update);
  request.addEventListener("change",update);
  update();
}

