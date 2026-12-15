import assert from "node:assert/strict";
globalThis.Hooks={on:()=>{}};
const {wallTargets,closeSlidingWall}=await import("../Scripts/sliding-wall.mjs");
const token=(name,x,y,level="up",size=100)=>({
  name,x,y,level,actor:{},getCenterPoint(){return {x:this.x,y:this.y}},
  getSize(){return {width:size,height:size}}
});
const blocker=token("In path",150,200);
const tokens=[
  blocker,token("North",50,150),token("South",50,250),
  token("Pressure plate",50,550),token("Next row",50,350),
  token("Past end",250,150),token("Below",50,200,"down"),
  token("Large",160,380,{id:"up"},200)
];
const tile={id:"t",uuid:"tile.t"};
let created=0;
const scene=tile.parent={grid:{size:100},tokens,tiles:new Map([["t",tile]]),walls:[],
  async createEmbeddedDocuments(type,[data]){
    assert.equal(type,"Wall");
    assert.deepEqual(data.c,[0,200,200,200]);
    created++;
    return [data];
  }};
const c=[0,200,200,200];
const expected=[["In path",true],["North",false],["South",false],["Large",false]];
for(const line of [c,[200,200,0,200]]) {
  assert.deepEqual(wallTargets(scene,line,["up"]).map(r=>[r.token.name,r.inPath]),expected);
}
const diagonal={grid:scene.grid,tokens:[token("On diagonal",100,100),token("Off",500,100)]};
assert.deepEqual(wallTargets(diagonal,[0,0,200,200],["up"]).map(r=>r.token.name),["On diagonal"]);
assert.equal(wallTargets(diagonal,[100,0,100,200],["up"])[0].inPath,true);
globalThis.CONST={WALL_MOVEMENT_TYPES:{NORMAL:1},WALL_SENSE_TYPES:{NORMAL:1}};
globalThis.game={system:{id:"dnd5e"},users:{activeGM:{isSelf:true}},messages:new Map()};
const warnings=[],rolled=[];
globalThis.ui={notifications:{warn:text=>warnings.push(text)}};
let dialog=0,pending=true;
globalThis.foundry={applications:{api:{DialogV2:{wait:async options=>{
  assert.equal(options.modal,false);
  assert.equal(created,0);
  assert.equal(rolled.length,4);
  dialog++;
  if(dialog===2) pending=false;
  if(dialog===3) blocker.y=250;
  assert(dialog<=3);
  return true;
}}}}};
const context={tile,action:{data:{barrier:c,levels:["up"]}}};
const status=await closeSlidingWall(context,async t=>{
  rolled.push(t.name);
  const request={id:t.name,getFlag:()=>pending};
  game.messages.set(t.name,request);
  return request;
});
assert.equal(status,"Closed");
assert.equal(created,1);
assert.deepEqual(rolled,expected.map(([name])=>name));
assert.equal(warnings.length,2);
assert.match(warnings[0],/saves/);
assert.match(warnings[1],/tokens/);
blocker.y=200;
foundry.applications.api.DialogV2.wait=async()=>false;
assert.match(await closeSlidingWall({...context,noActor:true},assert.fail),/Kept open/);
assert.equal(created,1);
scene.tokens=[tokens[3]];
assert.equal(await closeSlidingWall(context,assert.fail),"Closed");
assert.equal(created,2);
console.log("Sliding wall saves, token sizes, floor filtering, obstruction retries and cancellation passed");
