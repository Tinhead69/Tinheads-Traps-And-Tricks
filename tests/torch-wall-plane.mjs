import assert from "node:assert/strict";
import {wallBasis,wallMatrix,transformPoint,inversePoint,wallAtlasLayout,wallDisplayFrame,wallHitPoint,TORCH_FRAMES} from "../Scripts/torch-wall-plane.mjs";
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
for (const angle of [0,37,90,-122]) for (const side of [-1,1]) {
  const wall={x:40,y:30,angle,side,depth:12,verticalScale:0.55};
  const {nx,ny}=wallBasis(wall);
  const front={x:wall.x+nx*wall.depth,y:wall.y+ny*wall.depth};
  for (const turn of [0,15,90,180,270,360]) {
    for (const depth of [0,6,12]) {
      const m=wallMatrix(wall,turn,depth);
      const fixed=transformPoint(m,front);
      near(fixed.x,wall.x+nx*depth);near(fixed.y,wall.y+ny*depth);
      near(m[0]*m[3]-m[1]*m[2],1);
      const p={x:53,y:22},q=transformPoint(m,p),back=inversePoint(m,q);
      near(back.x,p.x);near(back.y,p.y);
    }
  }
  const identity=wallMatrix(wall,0);
  [1,0,0,1,0,0].forEach((n,i)=>near(identity[i],n));
  const points=[{x:30,y:10},{x:55,y:10},{x:55,y:40},{x:30,y:40}];
  const atlas=wallAtlasLayout(points,wall);
  assert.equal(atlas.count,TORCH_FRAMES);
  assert.ok(atlas.cellWidth*atlas.cols<=4096 && atlas.cellHeight*atlas.rows<=4096);
  for (let i=0;i<TORCH_FRAMES;i++) for (const depth of [0,12]) for (const p of points) {
    const q=transformPoint(wallMatrix(wall,i*360/TORCH_FRAMES,depth),p),b=atlas.bounds;
    assert.ok(q.x>=b.left && q.x<=b.left+b.width && q.y>=b.top && q.y<=b.top+b.height);
  }
  const frame={x:200,y:300,width:200,height:100,imageWidth:100,imageHeight:100};
  const p={x:53,y:22},q=transformPoint(wallMatrix(wall,90),p);
  const hit=wallHitPoint(frame,wall,90,{x:100+q.x*2,y:250+q.y});
  near(hit.x,p.x);near(hit.y,p.y);
  const display=wallDisplayFrame(frame,atlas);
  near(display.width,atlas.bounds.width*2);
  near(display.height,atlas.bounds.height);
}
console.log("Wall attachment, projection, depth, atlas bounds and hit tests passed");
