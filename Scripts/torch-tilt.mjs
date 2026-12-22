// Orthographic projection of a hinged cup. Coordinates are capture pixels.
export const TILT_FRAMES=19;
const rad=Math.PI/180;
export function tiltBasis({plate,hinge,side}) {
  const x=hinge.x-plate.x,y=hinge.y-plate.y,len=Math.hypot(x,y);
  if (len<1) throw new Error("Set the hinge away from the wall plate.");
  const ux=x/len,uy=y/len,s=side<0?-1:1;
  return {ux,uy,dx:-uy*s,dy:ux*s,len};
}
export function tiltPoint(spec,angle,u,v,z) {
  const {ux,uy,dx,dy}=tiltBasis(spec),c=Math.cos(angle*rad),s=Math.sin(angle*rad);
  const across=v*c+z*s;
  return {x:spec.hinge.x+u*ux+across*dx,y:spec.hinge.y+u*uy+across*dy,z:-v*s+z*c};
}
export function flameShift(spec,angle) {
  const a=angle*rad,{dx,dy}=tiltBasis(spec);
  const distance=spec.height*Math.sin(a)+spec.radius*0.35*Math.sin(a)*Math.cos(a);
  return {x:dx*distance,y:dy*distance};
}
const brass=[157,111,56],gold=[205,160,80],dark=[78,55,36];
export function cupFaces(spec,angle) {
  const faces=[],n=40,r=spec.radius,h=spec.height;
  const point=(radius,z,i)=>{
    const a=i*2*Math.PI/n;
    return tiltPoint(spec,angle,radius*Math.cos(a),radius*Math.sin(a),z);
  };
  const add=(vertices,color)=>faces.push({vertices,color});
  for (let i=0;i<n;i++) {
    const j=i+1;
    add([point(r*.26,0,i),point(r*.26,0,j),point(r,h,j),point(r,h,i)],brass);
    add([point(r*.85,h,i),point(r*.85,h,j),point(r*.25,h*.32,j),point(r*.25,h*.32,i)],dark);
    add([point(r,h,i),point(r,h,j),point(r*.85,h,j),point(r*.85,h,i)],gold);
    for (const z of [h*.25,h*.62]) {
      const rr=r*(.26+.74*z/h)+.4,rr2=rr+.6;
      add([point(rr,z,i),point(rr,z,j),point(rr2,z+1.4,j),point(rr2,z+1.4,i)],gold);
    }
  }
  return faces.sort((a,b)=>a.vertices.reduce((s,p)=>s+p.z,0)/a.vertices.length
    -b.vertices.reduce((s,p)=>s+p.z,0)/b.vertices.length);
}
function shade(vertices,color) {
  const [a,b,c]=vertices,ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z;
  const vx=c.x-a.x,vy=c.y-a.y,vz=c.z-a.z;
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
  const len=Math.hypot(nx,ny,nz)||1;
  const k=.5+.48*Math.abs((-.35*nx-.5*ny+.79*nz)/len);
  return "rgb("+color.map(v=>Math.round(Math.min(255,v*k))).join(",")+")";
}
export function drawTiltMetal(ctx,spec,angle) {
  const {ux,uy,len}=tiltBasis(spec),r=spec.radius;
  ctx.save();ctx.translate(spec.plate.x,spec.plate.y);ctx.rotate(Math.atan2(uy,ux));
  const metal=ctx.createLinearGradient(0,-r*.4,0,r*.4);
  metal.addColorStop(0,"#30251b");metal.addColorStop(.4,"#b18a4b");metal.addColorStop(1,"#493323");
  ctx.fillStyle=metal;ctx.strokeStyle="#292019";ctx.lineWidth=Math.max(.8,r/12);
  ctx.beginPath();ctx.ellipse(0,0,r*.28,r*.9,0,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.moveTo(0,-r*.23);ctx.lineTo(len,-r*.19);ctx.lineTo(len,r*.19);
  ctx.lineTo(0,r*.23);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.arc(len,0,r*.24,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();
  for (const {vertices,color} of cupFaces(spec,angle)) {
    ctx.fillStyle=shade(vertices,color);ctx.beginPath();
    ctx.moveTo(vertices[0].x,vertices[0].y);
    for (const p of vertices.slice(1)) ctx.lineTo(p.x,p.y);
    ctx.closePath();ctx.fill();
  }
}
export function tiltLayout(spec,flamePoints) {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const include=p=>{left=Math.min(left,p.x);top=Math.min(top,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);};
  const r=spec.radius;
  include({x:spec.plate.x-r,y:spec.plate.y-r});include({x:spec.plate.x+r,y:spec.plate.y+r});
  for (let i=0;i<TILT_FRAMES;i++) {
    const angle=i*90/(TILT_FRAMES-1),shift=flameShift(spec,angle);
    for (const f of cupFaces(spec,angle)) for (const p of f.vertices) include(p);
    for (const p of flamePoints) include({x:p.x+shift.x,y:p.y+shift.y});
  }
  left=Math.floor(left)-3;top=Math.floor(top)-3;
  const bounds={left,top,width:Math.ceil(right)+3-left,height:Math.ceil(bottom)+3-top};
  const cols=5,rows=4,scale=Math.min(1,4096/(cols*bounds.width),4096/(rows*bounds.height));
  return {bounds,cols,rows,count:TILT_FRAMES,cellWidth:Math.max(1,Math.floor(bounds.width*scale)),
    cellHeight:Math.max(1,Math.floor(bounds.height*scale))};
}
export function drawTiltFrame(ctx,spec,flame,angle) {
  drawTiltMetal(ctx,spec,angle);
  const shift=flameShift(spec,angle);ctx.drawImage(flame,shift.x,shift.y);
}
export function makeTiltAtlas(spec,flame,points) {
  const layout=tiltLayout(spec,points),{bounds:b,cols,rows,cellWidth:w,cellHeight:h}=layout;
  const canvas=document.createElement("canvas");canvas.width=w*cols;canvas.height=h*rows;
  const ctx=canvas.getContext("2d");
  for (let i=0;i<layout.count;i++) {
    ctx.save();ctx.translate(i%cols*w,Math.floor(i/cols)*h);
    ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.scale(w/b.width,h/b.height);ctx.translate(-b.left,-b.top);
    drawTiltFrame(ctx,spec,flame,i*90/(layout.count-1));ctx.restore();
  }
  return {canvas,layout};
}
export function tiltHit(point,spec,flamePoints,angle) {
  const inside=(p,poly)=>{
    let hit=false;
    for (let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[i],b=poly[j];
      if ((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) hit=!hit;
    }
    return hit;
  };
  const shift=flameShift(spec,angle);
  if (inside({x:point.x-shift.x,y:point.y-shift.y},flamePoints)) return true;
  const {ux,uy,len}=tiltBasis(spec),dx=point.x-spec.plate.x,dy=point.y-spec.plate.y;
  const along=dx*ux+dy*uy,across=-dx*uy+dy*ux;
  if (along>=-spec.radius*.3 && along<=len && Math.abs(across)<=spec.radius*.25) return true;
  return cupFaces(spec,angle).some(f=>inside(point,f.vertices));
}

// Suggest a temporary preview from bright flame pixels inside the current outline.
// These suggestions are never saved as capture settings.
export function suggestTiltGuide(source,outline) {
  const {width:w,height:h,data}=source;
  if (!outline || outline.length<3) return null;
  const inside=(x,y)=>{
    let hit=false;
    for (let i=0,j=outline.length-1;i<outline.length;j=i++) {
      const a=outline[i],b=outline[j];
      if ((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) hit=!hit;
    }
    return hit;
  };
  const left=Math.max(0,Math.floor(Math.min(...outline.map(p=>p.x))));
  const right=Math.min(w,Math.ceil(Math.max(...outline.map(p=>p.x))));
  const top=Math.max(0,Math.floor(Math.min(...outline.map(p=>p.y))));
  const bottom=Math.min(h,Math.ceil(Math.max(...outline.map(p=>p.y))));
  const mask=new Uint8Array(w*h);
  for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
    const i=4*(y*w+x),r=data[i],g=data[i+1],b=data[i+2];
    if (data[i+3] && Math.min(r,g)>150 && Math.min(r,g)-b>55 && inside(x+.5,y+.5)) mask[y*w+x]=1;
  }
  // Keep the largest connected bright region, avoiding isolated highlights.
  let best=[];
  for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
    const start=y*w+x;
    if (mask[start]!==1) continue;
    const queue=[start];mask[start]=2;
    for (let k=0;k<queue.length;k++) {
      const n=queue[k],px=n%w,py=Math.floor(n/w);
      for (const m of [px>left?n-1:-1,px+1<right?n+1:-1,py>top?n-w:-1,py+1<bottom?n+w:-1]) {
        if (m>=0 && mask[m]===1) {mask[m]=2;queue.push(m);}
      }
    }
    if (queue.length>best.length) best=queue;
  }
  if (best.length<3) return null;
  let minX=w,minY=h,maxX=0,maxY=0,xSum=0,ySum=0;
  const pixels=new Uint8ClampedArray(data.length);
  for (const n of best) {
    const x=n%w,y=Math.floor(n/w),i=4*n;
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    xSum+=x+.5;ySum+=y+.5;pixels.set(data.subarray(i,i+4),i);
  }
  const hinge={x:xSum/best.length,y:ySum/best.length};
  const radius=Math.max(3,Math.min(60,Math.max(maxX-minX+1,maxY-minY+1)*.48));
  const plate={x:Math.max(0,left-(hinge.x-left)*.25),y:hinge.y};
  if (hinge.x-plate.x<1) return null;
  const points=[{x:minX,y:minY},{x:maxX+1,y:minY},{x:maxX+1,y:maxY+1},{x:minX,y:maxY+1}];
  return {spec:{hinge,plate,side:1,radius,height:Math.min(80,Math.max(3,radius*1.4))},points,pixels};
}
