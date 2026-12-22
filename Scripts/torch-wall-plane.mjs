// Orthographic approximation of a rigid torch rotating about the wall normal.
// Coordinates and depth are in capture pixels. The wall attachment is fixed.
const rad=Math.PI/180;
export const TORCH_FRAMES=24;

export function wallBasis(wall) {
  const a=wall.angle*rad,tx=Math.cos(a),ty=Math.sin(a),side=wall.side<0?-1:1;
  return {tx,ty,nx:-ty*side,ny:tx*side,k:Math.max(0.15,wall.verticalScale)};
}

// Canvas affine matrix mapping the captured front plane to its rotated pose.
// The normal depth is nonnegative for every slice.
export function wallMatrix(wall,angle,depth=wall.depth) {
  const {tx,ty,nx,ny,k}=wallBasis(wall);
  const c=Math.cos(angle*rad),s=Math.sin(angle*rad);
  // Basis columns are tangent and projected vertical (-normal * k).
  const ux=tx,uy=ty,vx=-nx*k,vy=-ny*k,det=ux*vy-uy*vx;
  const a=(ux*c+vx*s)*vy/det+(-ux*s+vx*c)*(-uy)/det;
  const b=(uy*c+vy*s)*vy/det+(-uy*s+vy*c)*(-uy)/det;
  const cc=(ux*c+vx*s)*(-vx)/det+(-ux*s+vx*c)*ux/det;
  const d=(uy*c+vy*s)*(-vx)/det+(-uy*s+vy*c)*ux/det;
  const px=wall.x+nx*wall.depth,py=wall.y+ny*wall.depth;
  const shift=depth-wall.depth;
  return [a,b,cc,d,px-a*px-cc*py+nx*shift,py-b*px-d*py+ny*shift];
}

export function transformPoint(m,p) {
  return {x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]};
}
export function inversePoint(m,p) {
  const det=m[0]*m[3]-m[1]*m[2],x=p.x-m[4],y=p.y-m[5];
  return {x:(m[3]*x-m[2]*y)/det,y:(-m[1]*x+m[0]*y)/det};
}

export function wallAtlasLayout(points,wall) {
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (let i=0;i<TORCH_FRAMES;i++) for (const depth of [0,wall.depth]) {
    const m=wallMatrix(wall,i*360/TORCH_FRAMES,depth);
    for (const p of points) {
      const q=transformPoint(m,p);
      left=Math.min(left,q.x);right=Math.max(right,q.x);
      top=Math.min(top,q.y);bottom=Math.max(bottom,q.y);
    }
  }
  left=Math.floor(left)-2;top=Math.floor(top)-2;
  right=Math.ceil(right)+2;bottom=Math.ceil(bottom)+2;
  const bounds={left,top,width:right-left,height:bottom-top};
  const cols=6,rows=4,scale=Math.min(1,4096/(cols*bounds.width),4096/(rows*bounds.height));
  const cellWidth=Math.max(1,Math.floor(bounds.width*scale));
  const cellHeight=Math.max(1,Math.floor(bounds.height*scale));
  return {bounds,cols,rows,cellWidth,cellHeight,count:TORCH_FRAMES};
}

export function shadeTorch(sprite) {
  const c=document.createElement("canvas");c.width=sprite.width;c.height=sprite.height;
  const ctx=c.getContext("2d");ctx.drawImage(sprite,0,0);
  ctx.globalCompositeOperation="source-in";ctx.fillStyle="#493728";
  ctx.fillRect(0,0,c.width,c.height);return c;
}

export function drawWallTorch(ctx,sprite,shade,wall,angle) {
  const slices=Math.max(1,Math.min(32,Math.ceil(wall.depth*1.5)));
  for (let i=0;i<=slices;i++) {
    const depth=wall.depth*i/slices;
    ctx.save();ctx.transform(...wallMatrix(wall,angle,depth));
    ctx.drawImage(i===slices?sprite:shade,0,0);ctx.restore();
  }
}

export function makeWallAtlas(sprite,shade,points,wall) {
  const layout=wallAtlasLayout(points,wall),{bounds:b,cols,rows,cellWidth:w,cellHeight:h}=layout;
  const c=document.createElement("canvas");c.width=w*cols;c.height=h*rows;
  const ctx=c.getContext("2d");
  for (let i=0;i<layout.count;i++) {
    ctx.save();ctx.translate((i%cols)*w,Math.floor(i/cols)*h);
    ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
    ctx.scale(w/b.width,h/b.height);ctx.translate(-b.left,-b.top);
    drawWallTorch(ctx,sprite,shade,wall,i*360/layout.count);ctx.restore();
  }
  return {canvas:c,layout};
}

export function wallDisplayFrame(frame,layout) {
  const b=layout.bounds,sx=frame.width/frame.imageWidth,sy=frame.height/frame.imageHeight;
  return {x:frame.x-frame.width/2+(b.left+b.width/2)*sx,
    y:frame.y-frame.height/2+(b.top+b.height/2)*sy,
    width:b.width*sx,height:b.height*sy};
}

export function wallHitPoint(frame,wall,angle,point) {
  const p={x:(point.x-frame.x+frame.width/2)*frame.imageWidth/frame.width,
    y:(point.y-frame.y+frame.height/2)*frame.imageHeight/frame.height};
  return inversePoint(wallMatrix(wall,angle),p);
}
