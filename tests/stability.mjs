import assert from "node:assert/strict";
const hooks={},id="trap-animator",log=[];
globalThis.Hooks={on:(k,f)=>(hooks[k]??=[]).push(f),once:()=>{}};
const fire=async(k,...args)=>Promise.all(hooks[k].map(f=>f(...args)));
const collection=(...items)=>Object.assign(items,{get(key){return this.find(x=>x.id===key)}});
const scene={name:"Dungeon",regions:collection(),tiles:collection(),walls:collection(),deleteEmbeddedDocuments(type,ids){
  assert.equal(type,"Wall");
  this.walls=collection(...this.walls.filter(w=>!ids.includes(w.id)));
}};
let confirmed=false;
globalThis.game={user:{isGM:true},users:{activeGM:{isSelf:true},get:()=>({isGM:true})},messages:collection(),scenes:[scene],
  settings:{get:()=>true},system:{id:"dnd5e"},modules:new Map(),journal:new Map()};
globalThis.canvas={scene,ready:true};
globalThis.ui={notifications:{info:m=>log.push(m),warn:m=>log.push(m),error:assert.fail}};
globalThis.foundry={applications:{api:{DialogV2:{confirm:async opts=>{log.push(opts.content);return confirmed}}}}};
await import("../Scripts/trap-animator.mjs");
const {trapEntries,trapState}=await import("../Scripts/trap-markers.mjs");
function doc(key,flags={}) {
  return {id:key,uuid:"Scene.a.Tile."+key,parent:scene,flags,getFlag(ns,k){return ns===id?flags[k]:undefined},
    unsetFlag(ns,k){delete flags[k]},update(data){for(const [k,v] of Object.entries(data)){
      if(!k.startsWith("flags.")){this[k]=v;continue}
      const p=k.split(".").at(-1);if(p.startsWith("-="))delete flags[p.slice(2)];else flags[p]=v;
    }}};
}
function add(key,type,level="A",tile=doc(key,{triggered:true,disarmed:false})){
  if(!scene.tiles.includes(tile))scene.tiles.push(tile);
  tile.shape={center:{x:120,y:160},toObject:()=>({type:"rectangle",x:120,y:160,width:300,height:100})};
  const behavior={id:"b",type:id+"."+type,system:{tileId:tile.uuid},update(d){this.last=d}};
  const region=Object.assign(doc(key,{ownerTile:tile.uuid}),{levels:[level],behaviors:[behavior],shapes:[{type:"rectangle"}],
    toObject(){return {shapes:this.shapes}},delete(){scene.regions.splice(scene.regions.indexOf(this),1)},
    deleteEmbeddedDocuments(t,ids){this.behaviors=this.behaviors.filter(b=>!ids.includes(b.id))}});
  scene.regions.push(region);
  return {tile,region,behavior};
}
const traps=["floorPit","dartWall","poisonGas","summoningTrap","slidingWall","wallPress","fallingCeiling","swingingBlade","spellTrap"].map((t,i)=>add(t,t,i%2?"B":"A"));
const [pit,dart,gas,summon,wall,,,,spell]=traps;
pit.tile.flags.pitOpen=true;pit.tile.flags.baseSnapshot={levelId:"A"};
gas.tile.flags.gasCloud={};summon.tile.flags.summonState={status:"queued"};
scene.walls.push(doc("blocking",{slidingWallTile:wall.tile.id}),doc("normal"));
const cloud=add("cloud","poisonGas","A",gas.tile);
cloud.behavior.system.areaRole="cloud";cloud.region.shapes=[{type:"circle",radius:80}];
const controls={tiles:{tools:{}}};
await fire("getSceneControlButtons",controls);
assert.ok(controls.tiles.tools.trapAnimatorTraps);
assert.ok(controls.tiles.tools.trapAnimatorTricks);
assert.equal(controls.tiles.tools.resetAllTraps,undefined);
const {resetAllTraps:reset}=await import("../Scripts/trap-management.mjs");
assert.equal(trapEntries(scene,null,true).length,9);
assert.equal(trapEntries(scene,{id:"B",elevation:{bottom:0,top:10}}).length,4);
assert.equal(trapState(pit.tile),"Triggered");
game.user.isGM=false;assert.equal(trapEntries(scene,null,true).length,0);game.user.isGM=true;
for(const [key,flags] of Object.entries({job:{job:{tile:pit.tile.uuid}},request:{check:{record:"job"}},save:{saveTile:pit.tile.uuid,saveToken:"token"},unrelated:{saveTile:"other",saveToken:"other"}})){
  game.messages.push(Object.assign(doc(key,flags),{author:{isGM:true}}));
}
await reset();assert(pit.tile.flags.pitOpen);
confirmed=true;await reset();
assert.equal(log.at(-1),"Reset 9 of 9 traps on Dungeon.");
for(const {tile} of traps){assert.equal(trapState(tile),"Armed");assert.equal(tile.flags.disarmGeneration,1)}
assert.equal(gas.tile.flags.gasCloud,undefined);assert.equal(summon.tile.flags.summonState,undefined);
assert.equal(scene.walls.length,1);assert.equal(scene.walls[0].id,"normal");
assert.equal(game.messages.get("request").flags.check,null);assert.equal(game.messages.get("job").flags.completed,true);
assert.equal(game.messages.get("save").flags.saveToken,null);assert.equal(game.messages.get("unrelated").flags.saveToken,"other");
await fire("updateTile",gas.tile,{x:120,width:300});
assert.deepEqual(cloud.region.shapes,[{type:"circle",radius:80,x:120,y:160}]);
assert.deepEqual(gas.region.shapes,[gas.tile.shape.toObject()]);
spell.behavior.system.payload={journalId:"j",area:{position:"tile"},effectGeometry:{shapes:[{type:"polygon",origin:{x:0,y:0},points:[0,0,20,0]}]}};
await fire("updateTile",spell.tile,{x:120});assert.deepEqual(spell.behavior.last["system.payload.effectGeometry.shapes"][0].points,[120,160,140,160]);
const shared=add("shared","spellTrap");shared.behavior.system.payload={journalId:"j"};
let removed=false;game.journal.set("j",{getFlag:()=>true,delete(){removed=true}});
async function removeTile(tile) {
  scene.tiles.splice(scene.tiles.indexOf(tile),1);
  await fire("deleteTile",tile);
}
await removeTile(spell.tile);assert(!removed);
await removeTile(shared.tile);assert(removed);
dart.region.behaviors.push({type:"other",id:"other"});await removeTile(dart.tile);assert.equal(dart.region.behaviors[0].id,"other");
await removeTile(gas.tile);assert(!scene.regions.includes(gas.region));assert(!scene.regions.includes(cloud.region));
let patch;await fire("preCreateTile",{flags:{[id]:{pitOpen:true,summonState:{},jb2aVideo:"custom"}},updateSource:d=>patch=d});
assert.equal(Object.keys(patch).length,2);
const {canPlayFreeJB2a}=await import("../Scripts/trap-effects.mjs");
const {usesMidiQol}=await import("../Scripts/trap-settings.mjs");
for(const midi of [false,true])for(const jb of [false,true])for(const seq of [false,true]){
  game.modules=new Map([["midi-qol",{active:midi}],["JB2A_DnD5e",{active:jb}],["sequencer",{active:seq}]]);
  globalThis.Sequence=seq?class{}:undefined;
  assert.equal(usesMidiQol(),midi);assert.equal(!!canPlayFreeJB2a(),jb&&seq);
}
// A failed tile update should not stop the other traps from resetting.
const failed=add("failed","dartWall");
failed.tile.update=()=>{throw new Error("Simulated failure")};
const original=console.error;
let errors=0;
console.error=()=>{errors++};
try {await reset()} finally {console.error=original}
assert.equal(errors,1);
assert(log.at(-1).includes("Reset 6 of 7"));
assert.equal(trapState(failed.tile),"Triggered");
const count=pit.tile.flags.disarmGeneration;
game.users.activeGM.isSelf=false;
await reset();
assert.equal(pit.tile.flags.disarmGeneration,count);
game.users.activeGM.isSelf=true;
game.modules.clear();
assert(!usesMidiQol());assert(!canPlayFreeJB2a());
game.settings.get=()=>false;
assert(!usesMidiQol());assert(!canPlayFreeJB2a());
console.log("Scene reset, markers, movement, cleanup, copy and optional module checks passed");
