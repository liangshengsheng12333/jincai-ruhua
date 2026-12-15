// Keep composed Chinese input, emoji sequences and combining marks together.
export const nameLimit=20;
const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;

export function limitName(value) {
  if (typeof value!=='string') return '';
  const line=value.replace(/[\u0000-\u001f\u007f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu,'');
  const parts=graphemes?graphemes.segment(line):line;
  let result='',count=0;
  for (const part of parts) {
    if (++count>nameLimit) break;
    result+=graphemes?part.segment:part;
  }
  return result;
}

export function drawInscription(context,name,ink) {
  if (!name) return;
  context.save();
  context.textAlign='left';
  context.textBaseline='middle';
  context.fillStyle=ink;
  const family='"Songti SC","STSong","Noto Serif CJK SC","SimSun",serif';
  const text='印绘者 · '+name;
  context.font='46px '+family;
  const size=Math.min(46,Math.floor(46*942/context.measureText(text).width));
  context.font=size+'px '+family;
  context.fillText(text,246,1880,942);
  context.restore();
}
