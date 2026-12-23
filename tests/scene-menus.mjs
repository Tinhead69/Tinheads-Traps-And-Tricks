import assert from "node:assert/strict";
const hooks={};
globalThis.Hooks={on:(name,fn)=>{hooks[name]=fn;}};
globalThis.game={user:{isGM:true}};
const {groupSceneTools,flyoutPosition}=await import("../Scripts/scene-menus.mjs");
assert.deepEqual(flyoutPosition({left:48,right:82,top:260,height:36},{width:36,height:360,top:12},
  {width:38,height:156},{width:1000,height:600}),{left:86,top:12});
assert.deepEqual(flyoutPosition({left:960,right:996,top:580,height:36},null,
  {width:38,height:156},{width:1000,height:600}),{left:918,top:438});
let ran=[],opened;
const action=name=>({name,icon:"fa-solid fa-star",visible:true,order:2,onChange:()=>ran.push(name)});
const native=action("native");
const tools={native,createTrap:action("createTrap"),resetAllTraps:action("resetAllTraps"),
  mapCapture:action("mapCapture"),createTrick:action("createTrick"),retractingDoor:action("retractingDoor"),
  createRotatingTorch:action("createRotatingTorch")};
const levels={tools:{levelTool:action("levelTool")}};
groupSceneTools(tools,(title,items,event)=>opened={title,items,event},true);
assert.equal(tools.native,native);
assert.equal(levels.tools.levelTool.name,"levelTool");
assert.deepEqual(Object.keys(tools),["native","trapAnimatorTraps","trapAnimatorTricks"]);
const event={};
tools.trapAnimatorTraps.onChange(event);
assert.equal(opened.title,"Traps");
assert.equal(opened.event,event);
assert.deepEqual(opened.items.map(i=>i.label),["Create Trap","Reset All Traps"]);
opened.items[1].run();
tools.trapAnimatorTricks.onChange(event);
assert.deepEqual(opened.items.map(i=>i.label),["Map Capture","Pivot Wall","Retracting Door","Rotating Torch"]);
opened.items[2].run();
assert.deepEqual(ran,["resetAllTraps","retractingDoor"]);
const playerTools={createTrap:{...action("createTrap"),visible:false}};
groupSceneTools(playerTools,()=>assert.fail("Player menu opened"),false);
assert.equal(playerTools.trapAnimatorTraps.visible,false);
playerTools.trapAnimatorTraps.onChange(event);
console.log("Scene tool grouping, action dispatch and GM visibility passed");
