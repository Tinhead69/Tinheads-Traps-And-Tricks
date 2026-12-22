import assert from "node:assert/strict";
import {suggestTiltGuide,flameShift} from "../Scripts/torch-tilt.mjs";
const width=30,height=24,data=new Uint8ClampedArray(width*height*4);
for(let i=0;i<data.length;i+=4) data.set([70,60,50,255],i);
for(let y=8;y<15;y++) for(let x=13;x<20;x++) data.set([255,230,75,255],4*(y*width+x));
data.set([255,230,75,255],4*(3*width+3)); // isolated highlight
const outline=[{x:2,y:2},{x:25,y:2},{x:25,y:20},{x:2,y:20}];
const guide=suggestTiltGuide({width,height,data},outline);
assert.ok(guide);
assert.equal(guide.pixels[4*(3*width+3)+3],0);
assert.equal(guide.pixels[4*(10*width+15)+3],255);
assert.equal(guide.spec.hinge.x,16.5);
assert.ok(flameShift(guide.spec,90).y>0);
assert.equal(suggestTiltGuide({width,height,data:new Uint8ClampedArray(data.length)},outline),null);
assert.equal(suggestTiltGuide({width,height,data},[]),null);
console.log("Temporary preview detection, isolation and direction passed");
