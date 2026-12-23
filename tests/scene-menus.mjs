import assert from "node:assert/strict";
const hooks={};
globalThis.Hooks={on:(name,fn)=>{hooks[name]=fn;}};
globalThis.game={user:{isGM:true}};
const {groupSceneTools,flyoutPosition,shiftNavigationForFlyout}=await import("../Scripts/scene-menus.mjs");
assert.deepEqual(flyoutPosition({left:48,right:82,top:260,height:36},{width:36,height:360,top:12},
  {width:38,height:156},{width:1000,height:600}),{left:86,top:12});
assert.deepEqual(flyoutPosition({left:960,right:996,top:580,height:36},null,
  {width:38,height:156},{width:1000,height:600}),{left:918,top:438});
const values=new Map([["translate",["2px 0px","important"]]]);
const style={
  getPropertyValue:k=>values.get(k)?.[0]??"",
  getPropertyPriority:k=>values.get(k)?.[1]??"",
  setProperty:(k,v,p="")=>values.set(k,[v,p]),
  removeProperty:k=>values.delete(k)
};
const nav={style,getBoundingClientRect:()=>({left:96,right:996,top:10,bottom:130,width:900,height:120})};
const flyout={getBoundingClientRect:()=>({left:84,right:122,top:10,bottom:166})};
const restore=shiftNavigationForFlyout(nav,flyout,1000);
assert.equal(style.getPropertyValue("translate"),"30px 0px");
assert.equal(style.getPropertyValue("max-width"),"868px");
restore();
assert.equal(style.getPropertyValue("translate"),"2px 0px");
assert.equal(style.getPropertyPriority("translate"),"important");
assert.equal(style.getPropertyValue("max-width"),"");
shiftNavigationForFlyout(nav,{getBoundingClientRect:()=>({left:0,right:40,top:10,bottom:50})},1000)();
assert.equal(style.getPropertyValue("translate"),"2px 0px");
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
