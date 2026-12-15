import {el} from '../../shared/ui.mjs';
import {button,node,placeLayers} from '../../shared/workbench.mjs';

const versions=[['painting','完整作品'],['comparison','前后对照'],['line','线稿']];
const initialSplit=50;
const keySteps={ArrowLeft:-5,ArrowDown:-5,ArrowRight:5,ArrowUp:5};

// Edge can deliver both touch pointer events after a drag without a compatibility click.
// Commit a line-view tap on release. Movement, scrolling and cancellation abandon it.
function onLineTap(button,selectLine) {
  let start=null;
  const withinTap=event=>Math.hypot(event.clientX-start.x,event.clientY-start.y)<=10;
  button.addEventListener('pointerdown',event=>{
    start=event.pointerType==='touch' && event.isPrimary && event.button===0
      ? {id:event.pointerId,x:event.clientX,y:event.clientY} : null;
  });
  button.addEventListener('pointermove',event=>{
    if (start?.id===event.pointerId && !withinTap(event)) start=null;
  });
  button.addEventListener('pointerup',event=>{
    if (start?.id!==event.pointerId) return;
    const tapped=withinTap(event) && button.contains(document.elementFromPoint(event.clientX,event.clientY));
    start=null;
    if (tapped) selectLine();
  });
  for (const type of ['pointercancel','lostpointercapture']) {
    button.addEventListener(type,event=>{ if (start?.id===event.pointerId) start=null; });
  }
}

export function mountResultComparison(bench,ctx,colorLayers,paintingLayers) {
  const {root,figure,sheet,images,stageLabel}=bench;
  const title=ctx.content.title;
  const plates=colorLayers.flatMap((layer,index)=>layer.offset?[images.children[index]]:[]);
  const paint=node('div','wb-images wb-result-paint');
  placeLayers(paint,paintingLayers.slice(colorLayers.length));
  images.append(paint);

  const divider=el('div',undefined,{class:'wb-result-divider','aria-hidden':'true'});
  divider.append(node('span','wb-result-handle','↔'));
  sheet.append(divider);

  const modes=el('div',undefined,{class:'wb-versions wb-result-modes',role:'group','aria-label':'作品视图'});
  stageLabel.replaceWith(modes);

  const adjustment=node('div','wb-result-adjustment');
  const subjects=ctx.content.art.regions?.map(region=>region.title).filter(Boolean).join('和');
  const help=node('p','wb-result-comparison-help',subjects
    ? `拖动分界可看${subjects}的添彩。方向键每次移动 5 个百分点。`
    : '拖动分界查看添彩细节。方向键每次移动 5 个百分点。');
  help.id='result-comparison-help';
  const before=node('span','wb-result-before');
  const after=node('span','wb-result-after');
  const range=el('input',undefined,{
    class:'wb-result-range',type:'range',min:0,max:100,step:1,value:initialSplit,
    'aria-label':'前后对照分界线','aria-describedby':help.id,'data-focus':'result-comparison'
  });
  const readout=node('div','wb-result-readout');
  readout.append(before,after);
  adjustment.append(readout,range,help);
  figure.append(adjustment);

  function updateSplit(value) {
    range.value=String(value);
    const percent=range.value;
    const remaining=100-Number(percent);
    sheet.style.setProperty('--wb-result-split',`${percent}%`);
    before.textContent=`套色后 ${percent}%`;
    after.textContent=`彩绘后 ${remaining}%`;
    range.setAttribute('aria-valuetext',`左侧套色后 ${percent}%，右侧彩绘后 ${remaining}%`);
    if (ctx.viewState) ctx.viewState.resultSplit=Number(percent);
  }
  updateSplit(ctx.viewState?.resultSplit??initialSplit);
  range.addEventListener('input',()=>updateSplit(range.value));
  range.addEventListener('keydown',event=>{
    const delta=keySteps[event.key];
    if (!delta || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    updateSplit(range.valueAsNumber+delta);
  });

  let drag=null;
  function moveSplit(event) {
    const {left,width}=drag.surface.getBoundingClientRect();
    if (width) updateSplit(Math.round((event.clientX-left)/width*100));
  }
  function releaseSplit() {
    if (!drag) return;
    const {surface,id}=drag;
    drag=null;
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }
  for (const surface of [sheet,range]) {
    surface.addEventListener('pointerdown',event=>{
      if (adjustment.hidden || drag || !event.isPrimary || event.button!==0) return;
      if (ctx.ui.isCurrent && !ctx.ui.isCurrent()) return;
      // Keep the native slider for mouse and keyboard. Edge can abandon a
      // native touch drag when its first movement is mostly vertical.
      if (surface===range && event.pointerType!=='touch') return;
      drag={surface,id:event.pointerId};
      surface.setPointerCapture(event.pointerId);
      if (surface===range || event.pointerType==='mouse') {
        event.preventDefault();
        range.focus({preventScroll:true});
        moveSplit(event);
      }
    });
    surface.addEventListener('pointermove',event=>{
      if (event.pointerId===drag?.id) moveSplit(event);
    });
    surface.addEventListener('pointerup',event=>{
      if (event.pointerId!==drag?.id) return;
      moveSplit(event);
      releaseSplit();
    });
    for (const type of ['pointercancel','lostpointercapture']) {
      surface.addEventListener(type,event=>{
        if (event.pointerId===drag?.id) releaseSplit();
      });
    }
  }

  function activate(id) {
    if (ctx.ui.isCurrent && !ctx.ui.isCurrent()) return;
    const next=id==='comparison' && root.dataset.resultStage==='comparison'?'painting':id;
    if (next===root.dataset.resultStage) return;
    select(next);
    if (next==='comparison') range.focus({preventScroll:true});
  }
  const buttons=versions.map(([id,text])=>{
    const item=button(text,()=>activate(id),'version');
    if (id==='line') onLineTap(item,()=>activate(id));
    return item;
  });
  modes.append(...buttons);
  figure.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || root.dataset.resultStage!=='comparison') return;
    event.preventDefault();
    select('painting');
    buttons[0].focus({preventScroll:true});
  });

  function select(stage) {
    releaseSplit();
    if (ctx.viewState) ctx.viewState.comparison=stage;
    root.dataset.resultStage=stage;
    const comparing=stage==='comparison';
    adjustment.hidden=divider.hidden=!comparing;
    paint.hidden=stage==='line';
    for (const plate of plates) plate.hidden=stage==='line';
    buttons.forEach((item,index)=>{
      const [id,text]=versions[index];
      item.setAttribute('aria-pressed',String(id===stage));
      if (id==='comparison') item.textContent=comparing?'关闭对照':text;
    });
    const description=comparing?'左侧套色后，右侧彩绘后':stage==='line'?'墨线线稿':'完整作品，包含本次套印位置和添彩';
    images.setAttribute('aria-label',`${title}，${description}`);
  }
  const remembered=ctx.viewState?.comparison;
  select(versions.some(([id])=>id===remembered)?remembered:'painting');
}
