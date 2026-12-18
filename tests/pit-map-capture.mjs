import assert from "node:assert/strict";
globalThis.Hooks={on(){}};
const {pitMode,pitPanels,pitFragments,pitPoint}=await import("../Scripts/pit-motion.mjs");
const {drawPitPreview}=await import("../Scripts/pit-map-capture.mjs");
assert.equal(pitMode("unknown"),"doubleX");
assert.deepEqual(pitPanels("right",0.5)[0].dest,{x:0.5,y:0,w:0.5,h:1});
assert.deepEqual(pitPanels("top",0.5)[0].dest,{x:0,y:0,w:1,h:0.5});
assert.deepEqual(pitPanels("bottom",0.5)[0].dest,{x:0,y:0.5,w:1,h:0.5});
assert.equal(pitPanels("doubleX",0.5).length,2);
assert.deepEqual(pitPanels("doubleY",0.5)[1].dest,{x:0,y:0.75,w:1,h:0.25});
assert.equal(pitFragments(0).length,72);
assert.equal(pitFragments(1).length,0);
assert.deepEqual(pitFragments(0.5),pitFragments(0.5));
const pt=pitPoint({x:10,y:20,width:100,height:40,rotation:Math.PI/2},0,0);
assert.ok(Math.abs(pt[0]-30)<1e-8 && Math.abs(pt[1]+30)<1e-8);
const calls=[];
const ctx=new Proxy({}, {get:(_,key)=>(...args)=>calls.push([key,...args]),set:()=>true});
const floor={width:200,height:100},hole={};
drawPitPreview(ctx,floor,hole,0.5,"left");
assert.deepEqual(calls.filter(c=>c[0]==="drawImage"),[
  ["drawImage",hole,0,0,200,100],["drawImage",floor,0,0,200,100,0,0,100,100]
]);
calls.length=0;
drawPitPreview(ctx,floor,hole,1,"doubleX");
assert.deepEqual(calls.filter(c=>c[0]==="drawImage"),[["drawImage",hole,0,0,200,100]]);
console.log("Pit motion geometry and preview passed");
