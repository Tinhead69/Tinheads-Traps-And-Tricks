import { privateSpellEntry, removeLegacySpellRegion } from "./spell-trap.mjs";
import { saveSnapshot } from "./tile-snapshot.mjs";
import { alignOpening, removePitSurfaces, restoreCover } from "./pit-cover.mjs";

const ID="trap-animator";
const jobs=new Map();
const types=new Set(["floorPit","dartWall","poisonGas","spellTrap","slidingWall","wallPress","fallingCeiling","swingingBlade","summoningTrap"].map(t=>ID+"."+t));

function linked(tile,region) {
  return [...region.behaviors].filter(b=>types.has(b.type) && [tile.uuid,tile.id].includes(b.system.tileId));
}

function managed(tile,region,behavior) {
  if ([...region.behaviors].length!==1 || region.toObject().shapes.length!==1) return false;
  const owner=region.getFlag(ID,"ownerTile");
  if (owner) return owner===tile.uuid;
  // Before 0.4.3 generated regions had matching names and a transparent trigger tile.
  return tile.texture?.src==="modules/"+ID+"/art/transparent.svg" && region.name===behavior.name
    && ["Pit Trap","Spiked Pit","Dart Wall","Poison Gas","Poison Gas Cloud","Spell Glyph","Sliding Wall",
        "Wall Press","Falling Ceiling","Swinging Blade","Summoning Trap"].includes(region.name);
}

export async function removeUnusedSpell(id) {
  const entry=privateSpellEntry(id);
  if (!entry) return;
  for (const scene of game.scenes) for (const r of scene.regions) {
    if ([...r.behaviors].some(b=>b.system?.payload?.journalId===id)) return;
  }
  await entry.delete();
}

async function cleanup(tile) {
  const scene=tile.parent;
  if (scene.tiles.get(tile.id)) return;
  const generated = [...scene.regions].some(r=>r.getFlag(ID,"pitOwner")===tile.uuid
    && [...r.behaviors].some(b=>b.uuid===tile.getFlag(ID,"pitOpen")?.cover));
  if (!generated) await restoreCover(tile).catch(error=>ui.notifications.warn(error.message));
  await removePitSurfaces(tile);
  for (const region of [...scene.regions]) {
    const matches=linked(tile,region);
    if (!matches.length) continue;
    if (managed(tile,region,matches[0])) await region.delete();
    else await region.deleteEmbeddedDocuments("RegionBehavior",matches.map(b=>b.id));
    for (const behavior of matches) {
      const payload=behavior.system.payload;
      if (payload?.journalId) await removeUnusedSpell(payload.journalId);
      if (payload?.effectRegionId) await removeLegacySpellRegion(scene,scene.regions.get(payload.effectRegionId));
    }
  }
}

function anchoredShapes(shapes,center) {
  return shapes.map(shape=>{
    if (shape.type==="circle") return {...shape,x:center.x,y:center.y};
    if (!shape.origin || !Array.isArray(shape.points)) return shape;
    const dx=center.x-shape.origin.x, dy=center.y-shape.origin.y;
    return {...shape,origin:{x:center.x,y:center.y},points:shape.points.map((n,i)=>n+(i%2?dy:dx))};
  });
}

async function align(tile) {
  if (tile.parent.tiles.get(tile.id)!==tile) return;
  const center=tile.shape.center;
  const landing=[...tile.parent.regions].find(r=>r.getFlag(ID,"pitOwner")===tile.uuid && r.getFlag(ID,"pitRole")==="landing");
  if (landing) await alignOpening(tile,tile.getFlag(ID,"baseSnapshot")?.levelId,landing.elevation.bottom);
  let pit=false;
  for (const region of tile.parent.regions) {
    if (region.getFlag(ID,"pitOwner")===tile.uuid) {
      await region.update({shapes:[tile.shape.toObject()]});
      continue;
    }
    const [b]=linked(tile,region);
    if (!b || !managed(tile,region,b)) continue;
    const cloud=b.system.areaRole==="cloud";
    const [shape]=region.toObject().shapes;
    if (cloud ? shape.type!=="circle" : shape.type!==tile.shape.toObject().type) continue;
    const shapes=cloud ? [{...shape,x:center.x,y:center.y}] : [tile.shape.toObject()];
    await region.update({shapes});
    const payload=b.system.payload;
    if (payload?.area?.position==="tile" && payload.effectGeometry?.shapes) {
      await b.update({"system.payload.effectGeometry.shapes":anchoredShapes(payload.effectGeometry.shapes,center)});
    }
    if (b.type===ID+".floorPit") pit=true;
  }
  if (pit && tile.object && canvas.ready && canvas.scene===tile.parent
    && (tile.getFlag(ID,"baseSnapshot")?.levelId ?? null)===(canvas.level?.id ?? null)) {
    await saveSnapshot(tile.object,tile);
  }
}

function queue(tile,task) {
  const job=(jobs.get(tile.uuid) ?? Promise.resolve()).then(()=>task(tile)).catch(e=>{
    console.error("Trap Animator | Trap maintenance failed",tile.uuid,e);
    ui.notifications.warn("Check the trap region and pit base. "+e.message);
  });
  jobs.set(tile.uuid,job);
  job.finally(()=>{if (jobs.get(tile.uuid)===job) jobs.delete(tile.uuid);});
  return job;
}

Hooks.on("updateTile",(tile,changes)=>{
  if (!game.users.activeGM?.isSelf || !["x","y","width","height","rotation","anchorX","anchorY","sort"].some(k=>k in changes)) return;
  if ([...tile.parent.regions].some(r=>linked(tile,r).length)) return queue(tile,align);
});
Hooks.on("deleteTile",tile=>{
  if (game.users.activeGM?.isSelf) return queue(tile,cleanup);
});

// A pasted tile is a new document. Never replay a copied effect or summon.
Hooks.on("preCreateTile",tile=>{
  const flags=tile.flags?.[ID];
  if (!flags) return;
  const patch={};
  for (const key of ["pitOpen","baseSnapshot","triggered","disarmed","disarmGeneration","gasCloud","animation","summonState"]) {
    if (key in flags) patch["flags."+ID+".-="+key]=null;
  }
  if (Object.keys(patch).length) tile.updateSource(patch);
});
