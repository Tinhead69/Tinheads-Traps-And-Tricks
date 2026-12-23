// Geometry in scene pixels. The panel slides beneath a fixed opening clip.
export function slideDirection(rotation, direction) {
  const x=Math.cos(rotation)*direction, y=Math.sin(rotation)*direction;
  return Math.abs(x)>=Math.abs(y) ? (x>=0 ? "Right" : "Left") : (y>=0 ? "Down" : "Up");
}

export function slideOffset(width, direction, progress) {
  if (!Number.isFinite(width) || width<=0 || ![1,-1].includes(direction) || !Number.isFinite(progress))
    throw new Error("Invalid door slide geometry.");
  return width*direction*Math.max(0,Math.min(1,progress));
}

export function openingCorners(c, depth) {
  const [x,y,x2,y2]=c;
  const length=Math.hypot(x2-x,y2-y);
  if (!Number.isFinite(length) || !length || !Number.isFinite(depth) || depth<=0)
    throw new Error("Invalid door opening geometry.");
  const nx=-(y2-y)/length*depth/2, ny=(x2-x)/length*depth/2;
  return [x+nx,y+ny,x2+nx,y2+ny,x2-nx,y2-ny,x-nx,y-ny];
}

// Match the padded texture dimensions used for the saved door panel.
export function panelDepth(door, frame, mask, source) {
  const sx=frame.width/source.width, sy=frame.height/source.height;
  const x=((mask.left+mask.right)/2-source.width/2)*sx;
  const y=((mask.top+mask.bottom)/2-source.height/2)*sy;
  const w=(mask.right-mask.left)*sx, h=(mask.bottom-mask.top)*sy;
  const a=frame.rotation-door.rotation, c=Math.abs(Math.cos(a)), s=Math.abs(Math.sin(a));
  const extent=Math.abs(x)*s+Math.abs(y)*c+(w*s+h*c)/2;
  const pixels=Math.max(1,Math.round(door.width/sx));
  return Math.max(1,Math.ceil(2*extent*pixels/door.width-1e-6))*door.width/pixels;
}

// The fixed clip reveals the floor as the artwork travels along the door.
export function drawRetractingPanel(ctx, panel, door, frame, source, mask, direction, progress) {
  const {width:w,height:h}=source;
  const depth=panelDepth(door,frame,mask,source);
  ctx.save();
  ctx.translate(w/2,h/2);
  ctx.scale(w/frame.width,h/frame.height);
  ctx.rotate(door.rotation-frame.rotation);
  ctx.beginPath();
  ctx.rect(-door.width/2,-depth/2,door.width,depth);
  ctx.clip();
  ctx.translate(slideOffset(door.width,direction,progress),0);
  ctx.rotate(frame.rotation-door.rotation);
  ctx.scale(frame.width/w,frame.height/h);
  ctx.translate(-w/2,-h/2);
  ctx.drawImage(panel,0,0);
  ctx.restore();
}
