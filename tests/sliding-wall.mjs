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
  token("Large",160,350,{id:"up"},200),token("Large beyond",160,380,{id:"up"},200)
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
const offset={grid:{size:100,distance:5,units:"ft"},tokens:[
  token("Aelfis",50,50),token("Near",50,150),token("Exactly 5ft",50,199+100),token("Beyond",50,300)
]};
assert.deepEqual(wallTargets(offset,[0,199,200,199],["up"]).map(r=>r.token.name),["Near","Exactly 5ft"]);
offset.grid.distance=10;
assert.deepEqual(wallTargets(offset,[0,200,200,200],["up"]).map(r=>r.token.name),["Near"]);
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

// Open with all saves outstanding. Resolve out of order without reopening.
scene.tokens=tokens;
blocker.y=200;
created=0;
const listeners=new Map(),panel={};
Hooks.on=(k,fn)=>{listeners.set(k,fn);return fn};
Hooks.off=(k,fn)=>{assert.equal(listeners.get(k),fn);listeners.delete(k)};
const sent=[];
let line;
globalThis.PIXI={Graphics:class {
  clear(){return this}
  lineStyle(width){this.width=width;return this}
  moveTo(x,y){this.path=[x,y];return this}
  lineTo(x,y){this.path.push(x,y)}
  destroy(){this.destroyed=true}
}};
globalThis.canvas={scene,ready:true,level:{id:"up"},stage:{scale:{x:1},sortChildren(){},addChild(g){line=g;g.parent=this}}};
foundry.applications.api.DialogV2.wait=async options=>{
  options.render(null,{element:{querySelector:()=>panel}});
  assert.deepEqual(line.path,c);
  assert.equal(line.eventMode,"none");
  canvas.stage.scale.x=2;
  listeners.get("canvasPan")();
  assert.equal(line.width,1.5);
  canvas.level.id="down";
  listeners.get("canvasReady")();
  assert(line.destroyed);
  canvas.level.id="up";
  listeners.get("canvasReady")();
  assert.deepEqual(line.path,c);
  assert.equal(panel.innerHTML.match(/Pending/g).length,4);
  assert.match(panel.innerHTML,/Dexterity · DC 13/);
  for (const i of [2,0,3,1]) {
    sent[i].result=i===2?"Failure (8)":"Success (17)";
    listeners.get("updateChatMessage")(sent[i]);
    if (i===2) assert.equal(panel.innerHTML.match(/Pending/g).length,3);
  }
  assert.match(panel.innerHTML,/South<\/td><td><strong>Failure \(8\)/);
  assert.equal(panel.innerHTML.match(/Success/g).length,3);
  blocker.y=250;
  listeners.get("updateToken")({parent:scene});
  assert.match(panel.innerHTML,/Clear/);
  return true;
};
context.action.data.saveDC=13;
assert.equal(await closeSlidingWall(context,async t=>{
  const m={id:t.name,getFlag:(_,key)=>key==="saveOutcome"?m.result:!m.result};
  sent.push(m);
  game.messages.set(m.id,m);
  await Promise.resolve();
  assert.equal(sent.length,4);
  return m;
}),"Closed");
assert.equal(listeners.size,0);
assert(line.destroyed);
assert.equal(created,1);
