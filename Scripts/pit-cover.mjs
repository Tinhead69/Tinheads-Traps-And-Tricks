import { trapDialog } from "./trap-dialog.mjs";
const ID = "trap-animator";
const escape = text=>String(text).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

export function fallPreview(scene,upperId,z,center,destination="") {
  const upper = scene.levels.get(upperId);
  const target = destination.startsWith("new:") ? scene.levels.get(destination.slice(4)) : null;
  const surface = target ? null : scene.getSurfaces({level:upperId,type:"move"})
    .filter(s=>s.elevation<z && s.region.polygonTree.testPoint(center))
    .sort((a,b)=>b.elevation-a.elevation)[0];
  const bottom = target?.elevation.base ?? surface?.elevation;
  const lower = target ?? [...scene.levels].find(l=>bottom>=l.elevation.bottom && bottom<l.elevation.top
    && (![...surface.region.levels].length || [...surface.region.levels].includes(l.id)));
  if (!upper || !lower || lower.id===upperId || !lowerFloor(z,lower) || !(z>bottom)) {
    throw new Error("Choose a landing on a floor below the pit.");
  }
  const distance = z-bottom;
  const {damageDie="d6",distancePerDie=10,maximumDice=20} = globalThis.CONFIG?.DND5E?.falling ?? {};
  const dice = Math.min(maximumDice,Math.floor(distance/distancePerDie));
  const units = scene.grid?.units || "ft";
  return {from:upper.name,to:lower.name,z,bottom,distance,units,
    damage:/^(ft\.?|feet|foot)$/i.test(units) ? (dice ? dice+damageDie : "0") : null};
}

export function fallSummary(info) {
  if (!info) return "Lower floor";
  const units = escape(info.units);
  return escape(info.from)+" ("+info.z+" "+units+") → "+escape(info.to)+" ("+info.bottom+" "+units+")<br>"
    +"<strong>"+info.distance+" "+units+" drop</strong>"+(info.damage ? " · Expected "+escape(info.damage)+" bludgeoning" : "");
}

export async function confirmFall(scene,level,bounds,destination) {
  const center = {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
  const preview = fallPreview(scene,level.id,level.elevation.base,center,destination);
  return foundry.applications.api.DialogV2.confirm({
    ...trapDialog(390),
    window:{title:"Confirm pit drop"},rejectClose:false,
    content:"<p>"+fallSummary(preview)+"</p><p>D&D 5e resolves the fall and damage.</p>"
      + (scene.grid?.size && scene.grid.isSquare ? "<p>Footprint "+bounds.width/scene.grid.size+" × "+bounds.height/scene.grid.size+" squares</p>" : "")
      + (destination.startsWith("new:") ? "<p>Create a matching cover and landing, and cut an opening in any dedicated upper floor surface here?</p>" : "<p>Use the selected cover?</p>")
  });
}

function lowerFloor(upperZ,level) {
  const z = level?.elevation.base;
  return Number.isFinite(upperZ) && Number.isFinite(z) && z < upperZ;
}

// The destination menu offers a lower-floor drop only when a distinct
// level meets the same minimum distance used when creating pit surfaces.
export function hasLowerPitFloor(scene, levelId, elevation) {
  return !!levelId && Number.isFinite(elevation) && [...(scene.levels ?? [])]
    .some(level => level.id !== levelId && lowerFloor(elevation, level));
}

// Sample inside the corners and edges as well as the centre, avoiding
// neighbours that only touch the boundary of the drawn area.
function footprint(tile) {
  const {x,y} = tile.shape.center;
  const angle = tile.rotation*Math.PI/180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const points = [];
  for (const i of [-0.49,0,0.49]) for (const j of [-0.49,0,0.49]) {
    const dx = tile.width*i, dy = tile.height*j;
    points.push({x:x+dx*c-dy*s,y:y+dx*s+dy*c});
  }
  return points;
}

function isSurface(b) {
  return b.type === "defineSurface";
}

// Identify the specific behaviour, never toggle the entire Region or its siblings.
export function coverChoices(scene, levelId, elevation) {
  const choices = {"":"Standard pit"};
  for (const {region, elevation:z} of scene.getSurfaces({type:"move",level:levelId})) {
    if (z !== elevation) continue;
    const surfaces = [...region.behaviors].filter(isSurface);
    if (surfaces.length !== 1 || surfaces[0].disabled) continue;
    choices[surfaces[0].uuid] = "Lower floor — " + region.name + " (" + region.id.slice(-5) + ")";
  }
  return choices;
}

export function fillCoverChoices(select, scene, level, elevation, current = "", create = false) {
  const choices = {"":"Standard pit"};
  if (create && level) for (const floor of scene.levels) {
    if (floor.id !== level && lowerFloor(elevation,floor)) {
      choices["new:"+floor.id] = "Create pit to " + floor.name + " (" + (elevation-floor.elevation.base) + " " + (scene.grid?.units || "units") + " drop)";
    }
  }
  const available = coverChoices(scene, level, elevation);
  for (const r of scene.regions) {
    if (!r.getFlag(ID,"pitOwner")) continue;
    for (const b of r.behaviors) {
      if (b.uuid !== current) delete available[b.uuid];
      else if (isSurface(b)) {
        // Do not leave generated surfaces behind by unlinking one half of the pair.
        select.replaceChildren(new Option("Lower floor — " + r.name,current));
        select.value = current;
        return;
      }
    }
  }
  Object.assign(choices,available);
  if (create && !Object.keys(choices).some(k=>k.startsWith("new:"))) {
    choices.unavailable = "No lower floor available";
  }
  if (current && !Object.hasOwn(choices,current)) choices[current] = "Linked cover (disabled or unavailable)";
  select.replaceChildren(...Object.entries(choices).map(([id,label]) => new Option(label,id)));
  if (choices.unavailable) select.querySelector('[value="unavailable"]').disabled = true;
  select.value = current;
}

// Only modify dedicated, single-level floor surfaces. Store the exact shape
// on its parent so other pits and hand-drawn holes survive edits and cleanup.
function cutKey(tile) { return "pitCut"+tile.id; }

async function setOpening(region,tile,open) {
  const key = cutKey(tile);
  const saved = region.getFlag(ID,key);
  if (!saved && !open) return;
  const shapes = region.toObject().shapes;
  if (saved) {
    const matches = shapes.filter(shape => shape.hole &&
      Object.keys(saved).every(k=>JSON.stringify(shape[k])===JSON.stringify(saved[k])));
    if (matches.length !== 1) throw new Error("Check the manually edited opening on "+region.name+".");
    shapes.splice(shapes.indexOf(matches[0]),1);
  }
  const patch = {shapes};
  if (open) {
    const hole = {...tile.shape.toObject(),hole:true};
    shapes.push(hole);
    patch["flags."+ID+"."+key] = hole;
  } else patch["flags."+ID+".-="+key] = null;
  await region.update(patch);
}

export async function alignOpening(tile,upperId,bottom) {
  const scene = tile.parent;
  const points = footprint(tile);
  const floors = new Set();
  for (const {region,elevation:z} of scene.getSurfaces({level:upperId,type:"move"})) {
    if (region.getFlag(ID,"pitOwner")===tile.uuid || z<=bottom || z>tile.elevation) continue;
    const existing = region.getFlag(ID,cutKey(tile));
    if (!existing && !points.some(p=>region.polygonTree.testPoint(p))) continue;
    const levels = [...region.levels], behaviors = [...region.behaviors];
    if (z!==tile.elevation || region.getFlag(ID,"pitOwner") || levels.length!==1 || levels[0]!==upperId
      || behaviors.length!==1 || !isSurface(behaviors[0]) || behaviors[0].system.placement==="both") {
      throw new Error("The surface “"+region.name+"” blocks the drop. Check intermediate floors or shared surfaces.");
    }
    floors.add(region);
  }
  for (const region of scene.regions) {
    if (floors.has(region) || region.getFlag(ID,cutKey(tile))) await setOpening(region,tile,floors.has(region));
  }
}

export async function createPitSurfaces(tile, upper, lowerId) {
  const scene = tile.parent;
  const lower = scene.levels.get(lowerId);
  const bottom = lower?.elevation.base;
  if (!upper || !lowerFloor(tile.elevation,lower) || lower === upper) {
    throw new Error("Choose a level below the pit.");
  }
  if ([...scene.regions].some(r=>r.getFlag(ID,"pitOwner")===tile.uuid)) throw new Error("Existing pit blocks the drop.");
  const data = (role,level,levels,z) => ({
    name:role === "cover" ? "Pit Cover" : "Pit Landing",
    flags:{[ID]:{pitOwner:tile.uuid,pitRole:role}},
    shapes:[tile.shape.toObject()],levels,
    elevation:{bottom:z,top:level.elevation.top},
    behaviors:[{type:"defineSurface",name:"Define Surface",system:{
      placement:"bottom",move:true,light:false,sight:false,sound:false,occlusion:false,exposure:false
    }}]
  });
  try {
    const created = await scene.createEmbeddedDocuments("Region",[
      data("cover",upper,[upper.id],tile.elevation),
      data("landing",lower,[upper.id,lower.id],bottom)
    ]);
    const cover = created.find(r=>r.getFlag(ID,"pitRole")==="cover");
    const uuid = cover && [...cover.behaviors].find(isSurface)?.uuid;
    if (!uuid || created.length !== 2) throw new Error("Foundry could not create both pit surfaces.");
    await alignOpening(tile,upper.id,bottom);
    validateCover(tile,uuid);
    return uuid;
  } catch (error) {
    await removePitSurfaces(tile);
    throw error;
  }
}

export async function removePitSurfaces(tile) {
  for (const r of tile.parent.regions) {
    if (r.getFlag(ID,cutKey(tile))) await setOpening(r,tile,false);
  }
  for (const r of [...tile.parent.regions]) {
    if (r.getFlag(ID,"pitOwner") === tile.uuid) await r.delete();
  }
}

function resolveCover(scene, uuid) {
  for (const region of scene.regions) {
    const b = [...region.behaviors].find(b => b.uuid === uuid);
    if (b && isSurface(b)) return b;
  }
  throw new Error("Pit cover missing. Check the linked Define Surface behaviour.");
}

export function validateCover(tile, uuid) {
  const scene = tile.parent;
  if (game.system.id !== "dnd5e" || !game.settings.settings.has("dnd5e.disableFalling")
    || game.settings.get("dnd5e","disableFalling")) {
    throw new Error("Enable D&D 5e falling automation before using a lower-floor pit.");
  }
  const cover = resolveCover(scene,uuid);
  const owner = cover.parent.getFlag(ID,"pitOwner");
  if (owner && owner !== tile.uuid) throw new Error("This surface belongs to another pit.");
  const bounds = cover.parent.polygonTree.bounds;
  if (!owner && bounds && (bounds.width > Math.abs(tile.width)+1 || bounds.height > Math.abs(tile.height)+1)) {
    throw new Error("The cover extends beyond the trap size. Draw the trap over the entire dedicated cover.");
  }
  const level = tile.getFlag(ID,"baseSnapshot")?.levelId;
  if (!level || !Object.hasOwn(coverChoices(scene,level,tile.elevation),uuid)) {
    throw new Error("Choose an enabled movement surface at the pit’s level and elevation.");
  }
  const surfaces = scene.getSurfaces({level,type:"move"});
  for (const point of footprint(tile)) {
    const under = surfaces.filter(s=>s.elevation<=tile.elevation && s.region.polygonTree.testPoint(point));
    const supports = under.filter(s=>s.elevation===tile.elevation);
    if (supports.length !== 1 || supports[0].region !== cover.parent) {
      throw new Error("Draw the pit to match the cover and check for overlapping floor surfaces.");
    }
    const landing = under.filter(s=>s.region !== cover.parent).sort((a,b)=>b.elevation-a.elevation)[0];
    if (!landing) throw new Error("No landing surface under the entire pit. Include the upper level on the lower surface.");
    const levels = [...landing.region.levels];
    const homes = [...scene.levels].filter(l=>(!levels.length || levels.includes(l.id))
      && landing.elevation>=l.elevation.bottom && landing.elevation<l.elevation.top);
    if (!(tile.elevation>landing.elevation) || homes.length!==1 || homes[0].id===level
      || !lowerFloor(tile.elevation,homes[0])) throw new Error("The landing must be on a distinct floor below the pit.");
    if (owner && !surfaces.some(s=>s.region.getFlag(ID,"pitOwner")===owner &&
      s.region.getFlag(ID,"pitRole")==="landing" && s.elevation===landing.elevation && s.region.polygonTree.testPoint(point))) {
      throw new Error("A surface blocks the drop to the selected landing.");
    }
  }
  return cover;
}

export async function restoreCover(tile) {
  const uuid = tile.getFlag(ID,"pitOpen")?.cover;
  if (!uuid) return;
  const cover = resolveCover(tile.parent,uuid);
  if (cover.disabled) await cover.update({disabled:false});
  if (cover.disabled) throw new Error("Could not restore the pit cover.");
}

export async function releaseCover(tile, uuid) {
  if (!game.users.activeGM?.isSelf || tile.parent.tiles.get(tile.id) !== tile
    || tile.getFlag(ID,"pitOpen")?.cover !== uuid) throw new Error("Pit state changed before opening.");
  const cover = validateCover(tile, uuid);
  await cover.update({disabled:true});
  if (!cover.disabled) throw new Error("Could not disable the pit cover.");
}
