import assert from "node:assert/strict";
import {tiltBasis,tiltPoint,flameShift,cupFaces,tiltLayout,tiltHit,TILT_FRAMES,drawTiltFrame} from "../Scripts/torch-tilt.mjs";
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const spec={plate:{x:10,y:40},hinge:{x:50,y:40},side:1,radius:12,height:18};
for (const side of [-1,1]) {
 const s={...spec,side},b=tiltBasis(s);
 for (const a of [0,30,60,90]) {
  const hinge=tiltPoint(s,a,0,0,0);
  near(hinge.x,50);near(hinge.y,40);near(hinge.z,0);
  const rim=tiltPoint(s,a,0,0,18),t=a*Math.PI/180;
  near(rim.x,50+b.dx*18*Math.sin(t));near(rim.y,40+b.dy*18*Math.sin(t));
  near(rim.z,18*Math.cos(t));
  assert.ok(cupFaces(s,a).every(f=>f.vertices.every(p=>Number.isFinite(p.x+p.y+p.z))));
 }
 const f=flameShift(s,90);near(f.x,0);near(f.y,side*18);
 const points=[{x:45,y:35},{x:55,y:35},{x:55,y:45},{x:45,y:45}];
 const layout=tiltLayout(s,points),box=layout.bounds;
 assert.equal(layout.count,TILT_FRAMES);
 assert.ok(layout.cellWidth*layout.cols<=4096 && layout.cellHeight*layout.rows<=4096);
 for (let i=0;i<TILT_FRAMES;i++) {
  const a=i*90/(TILT_FRAMES-1),shift=flameShift(s,a);
  for (const p of points) {
   const q={x:p.x+shift.x,y:p.y+shift.y};
   assert.ok(q.x>=box.left && q.x<=box.left+box.width && q.y>=box.top && q.y<=box.top+box.height);
  }
  for (const face of cupFaces(s,a)) for (const p of face.vertices)
   assert.ok(p.x>=box.left && p.x<=box.left+box.width && p.y>=box.top && p.y<=box.top+box.height);
 }
 assert.equal(tiltHit({x:25,y:40},s,points,90),true);
 assert.equal(tiltHit({x:500,y:500},s,points,90),false);
}
assert.throws(()=>tiltBasis({...spec,plate:spec.hinge}),/hinge/);
// Flame is translated in image coordinates with no rotation or scaling.
let args; const ctx={drawImage:(...a)=>{args=a;},save(){},restore(){},translate(){},rotate(){},
 createLinearGradient:()=>({addColorStop(){}}),beginPath(){},ellipse(){},fill(){},stroke(){},
 moveTo(){},lineTo(){},closePath(){},arc(){}};
const flame={};drawTiltFrame(ctx,spec,flame,90);
assert.equal(args[0],flame);near(args[1],0);near(args[2],18);
console.log("Sideways tilt geometry, flame orientation, hit testing and atlas bounds passed");
