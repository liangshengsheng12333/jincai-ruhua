import {finishedLayers} from '../../shared/workbench.mjs';
import {freezeData} from '../../shared/contracts.mjs';
import {paperPalettes} from '../../shared/paper-palettes.mjs';
import {drawInscription,limitName} from './inscription.mjs';
import {drawBlessing,validSeal} from './seals.mjs';

export const cardWidth=1600,cardHeight=2000;
export const cardTimeLimit=15000;
const serif='"Songti SC","STSong","Noto Serif CJK SC","SimSun","PingFang SC","Microsoft YaHei",serif';
const sans='"PingFang SC","Microsoft YaHei","Heiti SC","Noto Sans CJK SC",sans-serif';
const sourceNote='AI 创作年画风格教学图 · 数字套印与彩绘体验';
const pad=value=>String(value).padStart(2,'0');

// Called synchronously by the save click, before decoding any image.
export function createExportSnapshot(content,snapshot,theme,now=new Date(),seal=null,inscription='') {
  const year=now.getFullYear(),month=pad(now.getMonth()+1),day=pad(now.getDate());
  return freezeData({
    artworkId:content.artworkId,title:content.title,
    width:content.art.width,height:content.art.height,background:content.art.background,
    layers:finishedLayers(content.art,snapshot,{withPaint:true}).map(layer=>({
      src:layer.src,...(layer.offset?{offset:{...layer.offset}}:{})
    })),
    theme:{...(paperPalettes[theme]??paperPalettes.antique)},seal:validSeal(seal),
    inscription:limitName(inscription).trim(),
    dateLabel:`保存日期：${year}-${month}-${day}`,
    filename:`津彩入画_${content.title}_${year}${month}${day}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}_${String(now.getMilliseconds()).padStart(3,'0')}.png`
  });
}

export async function runCardTask(render,controller=new AbortController()) {
  const {signal}=controller;
  signal.throwIfAborted();
  const timeout=new DOMException('作品卡生成已超时','TimeoutError');
  const deadline=performance.now()+cardTimeLimit;
  const timer=setTimeout(()=>controller.abort(timeout),cardTimeLimit);
  let stop;
  const interrupted=new Promise((_,reject)=>{
    stop=()=>reject(signal.reason);
    signal.addEventListener('abort',stop,{once:true});
  });
  try {
    const result=await Promise.race([render(signal),interrupted]);
    signal.throwIfAborted();
    // A synchronous canvas operation can pass the deadline before the timer runs.
    if (performance.now()>=deadline) throw timeout;
    return result;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',stop);
  }
}

async function loadImage(src,signal) {
  signal?.throwIfAborted();
  const image=new Image();
  image.src=src;
  const stop=()=>image.removeAttribute('src');
  signal?.addEventListener('abort',stop,{once:true});
  try {
    await image.decode();
    signal?.throwIfAborted();
    return image;
  } finally {
    signal?.removeEventListener('abort',stop);
  }
}
function canvasAt(width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const context=canvas.getContext('2d');
  if (!context) throw new Error('浏览器未能创建作品卡画布');
  return {canvas,context};
}

export async function composeArtwork(snapshot,signal) {
  const images=await Promise.all(snapshot.layers.map(layer=>loadImage(layer.src,signal)));
  signal?.throwIfAborted();
  const {width,height}=snapshot;
  const {canvas,context}=canvasAt(width,height);
  context.fillStyle=snapshot.background;
  context.fillRect(0,0,width,height);
  snapshot.layers.forEach((layer,index)=>{
    const x=(layer.offset?.x??0)*width,y=(layer.offset?.y??0)*height;
    context.drawImage(images[index],x,y,width,height);
  });
  return canvas;
}

function centeredText(context,text,y,size,family) {
  context.font=`${size}px ${family}`;
  const measured=context.measureText(text).width;
  if (measured>1408) context.font=`${Math.floor(size*1408/measured)}px ${family}`;
  context.fillText(text,800,y);
}

function drawSeal(context,x,y) {
  context.save();
  context.fillStyle='#a33426';
  context.fillRect(x,y,112,112);
  context.strokeStyle='#fff4de';
  context.lineWidth=1.5;
  context.strokeRect(x+7,y+7,98,98);
  context.fillStyle='#fff4de';
  context.font=`600 34px ${serif}`;
  context.textAlign='center';
  context.textBaseline='middle';
  for (const [index,character] of [...'津彩入画'].entries()) {
    context.fillText(character,x+(index<2?78:34),y+35+(index%2)*44);
  }
  context.restore();
}

export async function renderCardBase(snapshot,signal) {
  const [artwork,texture]=await Promise.all([composeArtwork(snapshot,signal),loadImage(snapshot.theme.texture,signal)]);
  signal?.throwIfAborted();
  const {canvas,context}=canvasAt(cardWidth,cardHeight);
  context.fillStyle=snapshot.theme.paper;
  context.fillRect(0,0,1600,2000);
  context.save();
  context.globalAlpha=snapshot.theme.textureAlpha;
  context.fillStyle=context.createPattern(texture,'repeat');
  context.fillRect(0,0,1600,2000);
  context.restore();
  context.strokeStyle=snapshot.theme.line;
  context.lineWidth=2;
  context.strokeRect(48,48,1504,1904);
  context.beginPath();
  for (const y of [362,1638]) {
    context.moveTo(96,y);
    context.lineTo(1504,y);
  }
  context.stroke();
  context.fillStyle=snapshot.theme.ink;
  context.textAlign='center';context.textBaseline='middle';
  centeredText(context,snapshot.title,235,86,serif);
  const scale=Math.min(1408/snapshot.width,1200/snapshot.height);
  const width=snapshot.width*scale,height=snapshot.height*scale;
  const x=(1600-width)/2,y=400+(1200-height)/2;
  context.strokeRect(x,y,width,height);
  context.drawImage(artwork,x,y,width,height);
  drawSeal(context,96,1720);
  context.textAlign='left';
  context.font=`36px ${sans}`;
  context.fillText(snapshot.dateLabel,246,1742,942);
  context.font=`35px ${sans}`;
  context.fillText(sourceNote,246,1798,942);
  return canvas;
}

export function drawCardDetails(context,snapshot) {
  drawBlessing(context,snapshot.seal);
  drawInscription(context,snapshot.inscription,snapshot.theme.ink);
}

export async function generateCard(snapshot,signal) {
  const canvas=await renderCardBase(snapshot,signal);
  drawCardDetails(canvas.getContext('2d'),snapshot);
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    canvas.toBlob(blob=>{
      if (blob?.type==='image/png' && blob.size>0) resolve(blob);
      else reject(new Error('PNG 生成没有返回图片'));
    },'image/png');
  });
}

export function triggerDownload(url,filename) {
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);
  try { link.click(); } finally { link.remove(); }
}

