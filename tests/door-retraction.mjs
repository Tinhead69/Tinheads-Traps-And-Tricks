import assert from "node:assert/strict";
import {slideDirection,slideOffset,openingCorners,panelDepth,drawRetractingPanel} from "../Scripts/door-retraction.mjs";

assert.equal(slideDirection(0,1),"Right");
assert.equal(slideDirection(0,-1),"Left");
assert.equal(slideDirection(Math.PI/2,1),"Down");
assert.equal(slideDirection(Math.PI/2,-1),"Up");
assert.equal(slideDirection(Math.PI,1),"Left");
assert.equal(slideOffset(100,1,0.25),25);
assert.equal(slideOffset(100,-1,2),-100);
assert.equal(slideOffset(100,1,-1),0);
assert.throws(()=>slideOffset(100,0,0.5));
assert.deepEqual(openingCorners([0,0,100,0],20),[0,10,100,10,100,-10,0,-10]);
assert.deepEqual(openingCorners([0,0,0,100],20),[-10,0,-10,100,10,100,10,0]);
assert.throws(()=>openingCorners([0,0,0,0],20));

const door={width:100,rotation:0};
const frame={width:300,height:200,rotation:0};
const source={width:300,height:200};
const mask={left:100,right:200,top:90,bottom:110};
assert.equal(panelDepth(door,frame,mask,source),20);
const calls=[];
const ctx=Object.fromEntries(["save","translate","scale","rotate","beginPath","rect","clip","drawImage","restore"]
  .map(name=>[name,(...args)=>calls.push([name,...args])]));
drawRetractingPanel(ctx,"panel",door,frame,source,mask,-1,0.5);
assert.deepEqual(calls.find(c=>c[0]==="rect"),["rect",-50,-10,100,20]);
assert.ok(calls.some(c=>c[0]==="translate" && c[1]===-50 && c[2]===0));
assert.ok(calls.findIndex(c=>c[0]==="clip")<calls.findIndex(c=>c[0]==="drawImage"));
assert.equal(calls.at(-1)[0],"restore");

const hooks={};
globalThis.Hooks={on:(name,fn)=>{hooks[name]=fn;}};
const {pivotUpdate,restorePivot,syncClip}=await import("../Scripts/pivot-wall.mjs");
const original={type:"swing"};
const scene={};
let flag;
const parent={children:[],addChild(child){this.children.push(child);child.parent=this;}};
globalThis.PIXI={Graphics:class {
  beginFill(){return this;}
  drawPolygon(points){this.points=points;return this;}
  endFill(){return this;}
  destroy(){this.destroyed=true;}
}};
globalThis.canvas={scene,level:{id:"level"}};
globalThis.CONST={WALL_DOOR_TYPES:{SECRET:2}};
const mesh={parent};
const wall={id:"door",parent:scene,c:[0,0,100,0],door:2,levels:["level"],
  object:{doorMeshes:new Set([mesh])},getFlag:()=>flag,toObject:()=>({animation:original})};
const update=pivotUpdate(wall,"panel.png",{mode:"retract",direction:-1,duration:1000,thickness:20});
assert.equal(update.animation.type,"slide");
assert.equal(update.animation.direction,-1);
assert.deepEqual(restorePivot(update["flags.trap-animator.pivotWall"]).animation,original);
flag={...update["flags.trap-animator.pivotWall"],clipDepth:20,
  floor:{level:"level",endpoints:wall.c,texture:"panel.png"}};
wall.animation=update.animation;
syncClip(wall);
const first=mesh.mask;
assert.deepEqual(first.points,[0,10,100,10,100,-10,0,-10]);
syncClip(wall);
assert.equal(mesh.mask,first);
flag.clipDepth=30;
syncClip(wall);
assert.ok(first.destroyed);
const second=mesh.mask;
wall.c=[0,0,90,0];
syncClip(wall);
assert.ok(second.destroyed);
assert.equal(mesh.mask,null);
console.log("Retracting door geometry, preview clipping, persistence and mask cleanup passed");
