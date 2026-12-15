export const blessings=[
  {id:'abundance',text:'年年有余',shape:'square',seed:29},
  {id:'peace',text:'岁岁平安',shape:'round',seed:71},
  {id:'wishes',text:'万事顺意',shape:'tablet',seed:103}
];

const sprites=new Map();
const spriteSize=256;
export const sealSize={min:80,max:140,step:10,initial:100};
export const suggestedPosition={x:.865,y:.895};

export function normalizedSize(size) {
  if (!Number.isFinite(size)) return sealSize.initial;
  const step=Math.round(size/sealSize.step)*sealSize.step;
  return Math.min(sealSize.max,Math.max(sealSize.min,step));
}

// Fraction of the card width occupied by the full, square impression sprite.
export function sealWidthAt(size) {
  return .132*normalizedSize(size)/100;
}

export function sealPosition(x,y,size) {
  const width=sealWidthAt(size);
  const bounded=(n,margin)=>Math.round(Math.min(1-margin,Math.max(margin,n))*10000)/10000;
  return {x:bounded(x,width/2+.008),y:bounded(y,width*.8/2+.008)};
}

// Reserve the title and colophon; the right-hand footer stays open for a seal.
export function overlapsCardText({x,y,size}) {
  const half=800*sealWidthAt(size);
  const left=x*1600-half,right=x*1600+half;
  const top=y*2000-half,bottom=y*2000+half;
  return (left<1220 && right>380 && top<292 && bottom>175) ||
    (left<1200 && right>85 && top<1918 && bottom>1704);
}

export function validSeal(seal) {
  if (!seal || !blessings.some(item=>item.id===seal.id) ||
      !Number.isFinite(seal.x) || !Number.isFinite(seal.y)) return null;
  const size=normalizedSize(seal.size);
  const position=sealPosition(seal.x,seal.y,size);
  return {id:seal.id,size,...(overlapsCardText({...position,size})?suggestedPosition:position)};
}

function inkRandom(seed) {
  let value=seed;
  return ()=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0;
    return value/4294967296;
  };
}

// Centre lines for the ten carved characters, on a 60 × 64 grid.
const lettering={
  年:'M17 5 Q14 15 6 23 M14 14 Q31 13 51 12 M18 29 Q32 28 47 27 M18 29 L18 44 M6 46 Q29 45 54 43 M33 15 Q32 38 32 59',
  有:'M6 17 Q30 16 54 15 M31 5 Q24 27 6 43 M21 30 Q22 46 19 58 M21 30 Q34 29 47 29 Q48 40 47 53 Q47 60 40 56 M22 39 L45 39 M22 48 Q34 47 46 48',
  余:'M30 5 Q21 19 6 28 M30 6 Q40 19 54 25 M17 26 Q30 25 43 24 M10 38 Q30 36 51 36 M31 26 L31 53 Q31 60 24 56 M20 44 Q15 51 9 55 M41 43 Q49 48 53 54',
  岁:'M30 5 Q29 13 30 23 M11 13 L11 24 Q29 24 49 22 L49 11 M27 29 Q21 39 8 46 M26 34 Q38 33 49 32 Q40 51 14 59 M20 41 Q27 44 31 48',
  平:'M8 13 Q31 12 51 11 M14 21 Q19 25 22 31 M46 20 Q43 25 38 31 M5 39 Q28 38 55 37 M31 13 Q30 36 30 59',
  安:'M29 5 L32 10 M10 16 L8 24 M10 16 Q31 15 51 15 L47 23 M29 24 Q24 34 18 43 Q36 49 50 58 M41 34 Q37 51 10 59 M6 36 Q30 36 54 34',
  万:'M7 13 Q31 12 54 11 M25 14 Q25 39 9 57 M25 29 Q38 28 47 29 Q46 42 43 50 Q41 59 33 55',
  事:'M7 12 Q32 11 54 11 M16 19 Q30 18 45 18 L45 26 Q32 27 16 27 Z M12 34 Q32 33 47 33 L46 49 M5 41 Q31 41 55 40 M13 49 Q31 48 46 48 M31 5 L31 54 Q31 61 24 57',
  顺:'M9 9 Q11 40 5 56 M17 11 L17 50 M24 8 Q24 32 24 56 M30 12 Q41 11 55 10 M43 12 L40 21 M32 47 L32 22 Q41 21 52 22 L52 47 M42 29 Q44 46 30 58 M45 49 Q51 53 55 58',
  意:'M29 4 L32 9 M12 13 Q30 12 48 12 M18 17 L23 23 M42 16 L38 23 M7 25 Q30 25 53 24 M17 31 Q32 30 45 30 L44 44 Q30 45 17 45 Z M18 37 L44 37 M11 50 Q10 54 7 57 M19 50 Q19 59 24 59 Q36 61 40 56 L41 53 M29 50 L34 54 M47 49 Q52 52 55 57'
};

function cutInscription(ink,seal,random) {
  const cut=document.createElement('canvas');
  cut.width=cut.height=spriteSize;
  const mask=cut.getContext('2d',{willReadFrequently:true});
  const size={
    square:{w:80,h:81,dx:41,dy:40},
    round:{w:72,h:69,dx:35,dy:36},
    tablet:{w:57,h:77,dx:31,dy:42}
  }[seal.shape];
  mask.lineCap=mask.lineJoin='round';
  [...seal.text].forEach((character,i)=>{
    mask.save();
    mask.translate(128+(i<2?size.dx:-size.dx),128+(i%2?size.dy:-size.dy));
    mask.rotate((random()-.5)*.035);
    mask.scale(size.w/60,size.h/64);
    mask.translate(-30,-32);
    const width='事顺意'.includes(character)?3.5:4.45;
    for (const stroke of lettering[character].slice(1).split(' M')) {
      mask.lineWidth=width*(.96+.1*random());
      mask.stroke(new Path2D('M'+stroke));
    }
    mask.restore();
  });

  // Ink catches the sides of a few cuts. Keep the centres of the strokes open.
  const pixels=mask.getImageData(0,0,spriteSize,spriteSize).data;
  const edges=[];
  for (let i=spriteSize+1;i<spriteSize*(spriteSize-1);i++) {
    const a=i*4+3;
    if (pixels[a]>140 && (pixels[a-4]<80 || pixels[a+spriteSize*4]<80)) edges.push(i);
  }
  mask.globalCompositeOperation='destination-out';
  mask.fillStyle='rgba(0,0,0,.76)';
  for (let i=0;i<44;i++) {
    const p=edges[Math.floor(random()*edges.length)];
    mask.beginPath();
    mask.ellipse(p%spriteSize,Math.floor(p/spriteSize),.8+random(),.45+random()*.5,random()*Math.PI,0,Math.PI*2);
    mask.fill();
  }

  ink.save();
  ink.globalCompositeOperation='destination-out';
  ink.drawImage(cut,-128,-128);
  // A translucent warm reserve lets the selected paper show through the cuts.
  mask.globalCompositeOperation='source-in';
  mask.fillStyle='rgba(255,239,211,.49)';
  mask.fillRect(0,0,spriteSize,spriteSize);
  ink.globalCompositeOperation='source-over';
  ink.drawImage(cut,-128,-128);
  ink.restore();
}

function makeImpression(seal) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=spriteSize;
  const c=canvas.getContext('2d');
  const random=inkRandom(seal.seed);
  const round=seal.shape==='round',tablet=seal.shape==='tablet';
  const rx=tablet?84:round?116:107, ry=round?109:tablet?119:105;
  const exponent=round ? 1 : tablet ? .36 : .17;
  const contour=[];
  for (let i=0;i<360;i++) {
    const a=i*Math.PI/180,ux=Math.cos(a),uy=Math.sin(a);
    const grain=1+(random()-.5)*.021+.006*Math.sin(5*a+.8);
    const x=rx*Math.sign(ux)*Math.abs(ux)**exponent;
    const y=ry*Math.sign(uy)*Math.abs(uy)**exponent;
    // The tall seal has a narrow waist and clipped shoulders.
    const waist=tablet?1-.12*Math.exp(-((y/ry)**2)/.13):1;
    contour.push([x*grain*waist,y*grain]);
  }
  const path=new Path2D();
  contour.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));
  path.closePath();
  c.translate(128,128);
  c.rotate((round?2:tablet?1.3:-2.1)*Math.PI/180);
  c.fillStyle=tablet?'#923027':round?'#a23429':'#a93024';
  c.fill(path);
  c.save();
  c.clip(path);
  for (let i=0;i<2800;i++) {
    c.fillStyle=i%3?'rgba(78,19,12,.12)':'rgba(255,218,167,.26)';
    c.fillRect((random()-.5)*240,(random()-.5)*240,1+random()*2.7,.6+random()*1.7);
  }
  c.restore();
  c.save();
  c.scale(.92,.93);
  c.strokeStyle='#f7dab2';
  c.lineWidth=round?3.8:2.5;
  c.stroke(path);
  c.restore();
  cutInscription(c,seal,inkRandom(seal.seed*17));
  c.globalCompositeOperation='destination-out';
  for (let i=0;i<250;i++) {
    const [x,y]=contour[Math.floor(random()*contour.length)];
    c.beginPath();
    c.ellipse(x*.99,y*.99,1+random()*3.1,.6+random()*1.8,random()*Math.PI,0,Math.PI*2);
    c.fill();
  }
  for (let i=0;i<440;i++) {
    c.fillRect((random()-.5)*228,(random()-.5)*228,.8+random()*1.6,.5+random()*1.2);
  }
  return canvas;
}

export function sealSprite(id) {
  if (!sprites.has(id)) {
    const seal=blessings.find(item=>item.id===id);
    if (!seal) return null;
    sprites.set(id,makeImpression(seal));
  }
  return sprites.get(id);
}

export function drawBlessing(context,seal) {
  if (!seal) return;
  const sprite=sealSprite(seal.id);
  if (!sprite) return;
  const {width,height}=context.canvas;
  const side=width*sealWidthAt(seal.size);
  context.drawImage(sprite,seal.x*width-side/2,seal.y*height-side/2,side,side);
}
