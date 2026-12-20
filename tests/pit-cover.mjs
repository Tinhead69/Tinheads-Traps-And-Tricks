import assert from "node:assert/strict";
import { alignOpening, confirmFall, createPitSurfaces, fallPreview, fillCoverChoices, hasLowerPitFloor, releaseCover, restoreCover, validateCover } from "../Scripts/pit-cover.mjs";
import { pitEffects } from "../Scripts/trap-cards.mjs";

const hooks = {};
globalThis.Hooks = {on:(key,fn)=>(hooks[key]??=[]).push(fn),once:()=>{}};
const upper={id:"up",name:"Floor -3",elevation:{bottom:-30,base:-30,top:-20}};
const lower={id:"down",name:"Floor -4",elevation:{bottom:-40,base:-40,top:-30}};
const levels=[upper,lower,{id:"shallow",name:"Shallow",elevation:{base:-35,bottom:-35,top:-30}}];
levels.get=id=>levels.find(x=>x.id===id);
const regions=[];
const scene={walls:[],levels,regions,tiles:new Map(),getSurfaces({level}) {
  return regions.filter(r=>r.levels.includes(level) && r.behaviors[0].system.move && !r.behaviors[0].disabled)
    .map(region=>({region,elevation:region.elevation.bottom}));
},async createEmbeddedDocuments(type,data) {
  assert.equal(type,"Region");
  return data.map(d=>{
    const r={...d,id:"r"+regions.length,getFlag:(id,key)=>d.flags?.[id]?.[key],
      polygonTree:{testPoint:()=>true},delete(){regions.splice(regions.indexOf(this),1)},
      update(patch){Object.assign(this,patch)}};
    Object.assign(r.behaviors[0],{parent:r,uuid:r.id+".surface",update(p){Object.assign(this,p)}});
    regions.push(r);
    return r;
  });
}};
const flags={baseSnapshot:{levelId:"up",src:"test.png",frame:{x:20,y:30,width:40,height:40,rotation:0,elevation:-30,sort:0}}};
const tile={parent:scene,id:"tile",uuid:"tile-uuid",elevation:-30,sort:0,rotation:0,width:40,height:40,
  shape:{center:{x:20,y:30},toObject:()=>({type:"rectangle",x:0,y:10,width:40,height:40})},
  getFlag:(id,key)=>flags[key],setFlag:(id,key,value)=>flags[key]=value,
  update(data){for (const [k,v] of Object.entries(data)) flags[k.split(".").at(-1)]=v;}};
scene.tiles.set(tile.id,tile);
globalThis.game={system:{id:"dnd5e"},users:{activeGM:{isSelf:true}},messages:[],
  settings:{settings:new Set(["dnd5e.disableFalling"]),get:()=>false}};
globalThis.canvas={scene};
globalThis.ui={notifications:{warn:assert.fail}};
globalThis.Option=class {constructor(label,value){Object.assign(this,{label,value})}};
const select={replaceChildren(...choices){this.choices=choices}};
assert.equal(hasLowerPitFloor(scene,upper.id,-30),true);
assert.equal(hasLowerPitFloor(scene,lower.id,-40),false);
assert.equal(hasLowerPitFloor(scene,upper.id,-35),true);
assert.equal(hasLowerPitFloor({levels:[upper]},upper.id,-30),false);
assert.equal(hasLowerPitFloor({levels:[upper,levels[2]]},upper.id,-30),true);
assert.equal(hasLowerPitFloor(scene,undefined,-30),false);
assert.equal(hasLowerPitFloor(scene,upper.id,NaN),false);
fillCoverChoices(select,scene,upper.id,-30,"",true);
assert.deepEqual(select.choices.map(c=>c.value),["","new:down","new:shallow"]);
await assert.rejects(createPitSurfaces(tile,upper,"up"),/below/);
assert.equal(fallPreview(scene,"up",-30,tile.shape.center,"new:shallow").distance,5);
assert.throws(()=>fallPreview(scene,"up",-30,tile.shape.center,"new:up"),/below/);
globalThis.foundry={applications:{api:{DialogV2:{confirm:({content})=>{
  assert.doesNotMatch(content,/spike/i);
  assert.match(content,/Floor -3 \(-30 ft\).*Floor -4 \(-40 ft\)/);
  assert.match(content,/10 ft drop.*1d6/);
  return false;
}}}}};
assert.equal(await confirmFall(scene,upper,{x:0,y:10,width:40,height:40},"new:down"),false);
assert.equal(regions.length,0);
await import("../Scripts/trap-animator.mjs");
const {pitCellBounds}=await import("../Scripts/trap-creation.mjs");
const grid={size:100,getTopLeftPoint:({x,y})=>({x:Math.floor(x/100)*100,y:Math.floor(y/100)*100})};
const first={x:175,y:230}, last={x:320,y:410};
const footprint={x:100,y:200,width:300,height:300};
assert.deepEqual(pitCellBounds(first,first,grid),{x:100,y:200,width:100,height:100});
assert.deepEqual(pitCellBounds(first,last,grid),footprint);
assert.deepEqual(pitCellBounds(last,first,grid),footprint);
assert.deepEqual(pitCellBounds({x:400,y:500},{x:100,y:200},grid),footprint);
assert.deepEqual(pitCellBounds({x:140,y:450},{x:340,y:260},grid),footprint);
assert.deepEqual(pitCellBounds({x:150,y:250},{x:200,y:300},grid),{x:100,y:200,width:100,height:100});
const {openFloorPit}=await import("../Scripts/tile-snapshot.mjs");
const {resetTrap}=await import("../Scripts/trap-management.mjs");
const uuid=await createPitSurfaces(tile,upper,"down");
const [cover,landing]=regions;
fillCoverChoices(select,scene,upper.id,-30,"",true);
assert.deepEqual(select.choices.map(c=>c.value),["","new:down","new:shallow"]);
fillCoverChoices(select,scene,upper.id,-30,uuid);
assert.deepEqual(select.choices.map(c=>c.value),[uuid]);
assert.deepEqual(cover.levels,["up"]);
assert.deepEqual(landing.levels,["up","down"]);
assert.deepEqual(cover.shapes,landing.shapes);
assert.deepEqual(scene.getSurfaces({level:"up"}).map(s=>s.elevation),[-30,-40]);
const fall=fallPreview(scene,"up",-30,tile.shape.center);
assert.equal(fall.damage,"1d6");
assert.match(pitEffects({pitCover:uuid,fall}).summary,/10 ft drop.*1d6/);
await assert.rejects(createPitSurfaces(tile,upper,"up"),/below/);
await assert.rejects(createPitSurfaces(tile,upper,"down"),/blocks the drop/);
const config={pitCover:uuid,pitDepth:30};
assert.deepEqual(pitEffects(config).damage,[]);
assert.deepEqual(pitEffects({...config,spikes:true}).damage,[]);
assert.equal(pitEffects({...config,spikes:true,spikeSave:"dex"}).spike,null);
assert.deepEqual(pitEffects({pitDepth:10,spikes:true}).damage,[{formula:"1d6",type:"bludgeoning"},{formula:"2d6",type:"piercing"}]);
assert.deepEqual(pitEffects({pitDepth:30}).damage,[{formula:"3d6",type:"bludgeoning"}]);
landing.polygonTree.testPoint=()=>false;
assert.throws(()=>validateCover(tile,uuid),/No landing/);
landing.polygonTree.testPoint=()=>true;
await openFloorPit(tile,false,uuid);
await releaseCover(tile,uuid);
assert.deepEqual(scene.getSurfaces({level:"up"}).map(s=>s.elevation),[-40]);
assert.equal(flags.pitOpen.cover,uuid);
await resetTrap(tile,true);
assert.equal(cover.behaviors[0].disabled,false);
assert.equal(flags.pitOpen,false);
await restoreCover(tile);
game.settings.get=()=>true;
assert.throws(()=>validateCover(tile,uuid),/automation/);
game.settings.get=()=>false;
await openFloorPit(tile,false,uuid);
await releaseCover(tile,uuid);
const [manual]=await scene.createEmbeddedDocuments("Region",[{levels:["down"],behaviors:[{system:{move:true}}]}]);
scene.tiles.clear();
for (const fn of hooks.deleteTile) await fn(tile);
assert.deepEqual(regions,[manual]);
flags.pitOpen=false;
scene.tiles.set(tile.id,tile);
const original=[{type:"rectangle",width:100,height:100},{type:"rectangle",x:70,y:70,hole:true}];
const [floor]=await scene.createEmbeddedDocuments("Region",[{levels:["up"],elevation:{bottom:-30},
  shapes:structuredClone(original),behaviors:[{type:"defineSurface",system:{move:true,placement:"bottom"}}]}]);
const cuts={};
floor.getFlag=(_,key)=>cuts[key];
floor.toObject=()=>({shapes:structuredClone(floor.shapes)});
floor.polygonTree.testPoint=()=>floor.shapes.length===original.length;
floor.update=patch=>{
  floor.shapes=patch.shapes;
  for(const [k,v] of Object.entries(patch)) if(k.startsWith("flags.")) {
    const key=k.split(".").at(-1);
    if (key.startsWith("-=")) delete cuts[key.slice(2)];
    else cuts[key]=v;
  }
};
await createPitSurfaces(tile,upper,"down");
assert.deepEqual(floor.shapes.at(-1),{...tile.shape.toObject(),hole:true});
tile.shape.toObject=()=>({type:"rectangle",x:10,y:20,width:60,height:40});
await alignOpening(tile,"up",-40);
assert.equal(floor.shapes.length,3);
assert.equal(floor.shapes.at(-1).width,60);
scene.tiles.clear();
for(const fn of hooks.deleteTile) await fn(tile);
assert.deepEqual(floor.shapes,original);
assert.deepEqual(cuts,{});
scene.tiles.set(tile.id,tile);
floor.levels.push("down");
await assert.rejects(createPitSurfaces(tile,upper,"down"),/shared surfaces/);
assert.deepEqual(regions,[manual,floor]);
assert.deepEqual(floor.shapes,original);
console.log("Native pit creation, landing checks, damage, opening, reset and cleanup passed");
