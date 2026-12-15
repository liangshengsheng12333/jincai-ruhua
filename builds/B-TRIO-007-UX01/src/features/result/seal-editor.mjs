import {el} from '../../shared/ui.mjs';
import {button,node} from '../../shared/workbench.mjs';
import {createThemeSwitch} from '../../app/theme.mjs';
import {limitName,nameLimit} from './inscription.mjs';
import {getAudioManager} from '../../app/audio.mjs';
import {cardWidth,cardHeight,drawCardDetails,renderCardBase,runCardTask} from './export.mjs';
import {blessings,sealPosition,sealSprite,suggestedPosition,overlapsCardText,sealSize,normalizedSize,sealWidthAt} from './seals.mjs';

const nameOf=id=>blessings.find(item=>item.id===id)?.text??'';

export function makeSealChoices(choose,label) {
  const group=el('div',undefined,{class:'seal-choices',role:'group','aria-label':label});
  const options=blessings.map(seal=>{
    const option=button('',()=>choose(seal.id),'seal-choice');
    option.setAttribute('aria-label',seal.text);
    const mark=el('canvas',undefined,{width:128,height:128,'aria-hidden':'true'});
    mark.getContext('2d').drawImage(sealSprite(seal.id),0,0,128,128);
    option.append(mark,node('span','seal-name',seal.text));
    group.append(option);
    return option;
  });
  function select(id) {
    options.forEach((option,i)=>option.setAttribute('aria-pressed',String(blessings[i].id===id)));
  }
  return {group,select};
}

export function createSealEditor({snapshot,getSeal,getName,applyName,applySeal,savePane}) {
  const dialog=el('dialog',undefined,{class:'seal-editor','aria-labelledby':'seal-editor-title'});
  const header=node('div','seal-editor-head');
  const title=el('h2','作品卡预览',{id:'seal-editor-title'});
  const close=button('返回成画',()=>dialog.close(),'secondary');
  header.append(title,close);

  const stage=node('div','seal-preview-stage');
  const paper=node('div','seal-paper');
  const canvas=el('canvas',undefined,{class:'seal-preview-canvas',width:cardWidth,height:cardHeight,role:'img'});
  const target=el('button',undefined,{type:'button',class:'seal-placement','aria-label':'选择落印位置，按回车盖章',
    'aria-describedby':'seal-position-help','aria-keyshortcuts':'ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space'});
  const ghost=el('span',undefined,{class:'seal-ghost','aria-hidden':'true'});
  target.append(ghost);
  paper.append(canvas,target);
  const loadStatus=el('p',undefined,{class:'seal-load',role:'status'});
  const retry=button('重试预览',()=>loadPaper(),'secondary');
  const sizing=el('div',undefined,{class:'seal-size-tools',role:'group','aria-label':'待盖朱印大小与盖章'});
  const minus=button('−',()=>resize(-sealSize.step),'secondary');
  const plus=button('＋',()=>resize(sealSize.step),'secondary');
  minus.setAttribute('aria-label','缩小朱印');
  plus.setAttribute('aria-label','放大朱印');
  const sizeReadout=el('output',undefined,{'aria-label':'朱印大小'});
  const confirm=button('盖在此处',()=>stamp(),'primary');
  sizing.append(node('span','seal-size-label','朱印大小'),minus,sizeReadout,plus,confirm);
  stage.append(paper,sizing,loadStatus,retry);
  const panel=node('div','seal-editor-tools');
  const caption=node('p','seal-paper-caption');
  const paperRow=node('div','seal-paper-row');
  paperRow.append(caption,createThemeSwitch());
  const nameLabel=el('label','个人落款（选填）',{for:'card-inscription',class:'seal-editor-subhead'});
  const input=el('input',undefined,{type:'text',id:'card-inscription',placeholder:'昵称或 ID，如 @纸上鲤鱼',
    autocomplete:'off',spellcheck:'false','aria-describedby':'card-inscription-help'});
  const hint=el('p','最多 '+nameLimit+' 字，落款印在画心下方。',{id:'card-inscription-help',class:'seal-position-help'});
  const clear=button('清空',()=>{
    input.value='';
    commitName();
    input.focus();
  },'quiet');
  clear.setAttribute('aria-label','清空落款');
  const nameRow=node('div','seal-name-row');
  nameRow.append(input,clear);
  let composing=false;
  function commitName() {
    const limited=limitName(input.value);
    if (input.value!==limited) input.value=limited;
    clear.disabled=!input.value;
    applyName(limited);
    repaint();
  }
  input.addEventListener('compositionstart',()=>{ composing=true; });
  input.addEventListener('compositionend',()=>{ composing=false; commitName(); });
  input.addEventListener('input',event=>{ if (!composing && !event.isComposing) commitName(); });
  const detail=node('details','seal-footer-detail');
  const detailWindow=el('div',undefined,{class:'seal-footer-scroll',tabindex:'0',role:'region','aria-label':'放大的卡底，可左右滚动查看题字与印章'});
  const detailCanvas=el('canvas',undefined,{width:1504,height:296,role:'img'});
  detailWindow.append(detailCanvas);
  detail.append(node('summary','','放大看卡底'),node('p','seal-position-help','左右滑动或按方向键，可查看整行题字与印章。'),detailWindow);
  function drawDetail() {
    if (!detail.open || !base) return;
    detailCanvas.getContext('2d').drawImage(canvas,48,1654,1504,296,0,0,1504,296);
    detailCanvas.setAttribute('aria-label',canvas.getAttribute('aria-label')+'，卡底局部');
  }
  detail.addEventListener('toggle',drawDetail);
  const choices=makeSealChoices(choose,'选择祝福印');
  const instruction=el('p',undefined,{class:'seal-position-help',id:'seal-position-help'});
  const status=el('p',undefined,{class:'seal-selection-status',role:'status'});
  const changes=node('div','seal-edit-actions');
  const cancel=button('取消选印',()=>{ arm(null); setStatus(); },'quiet');
  const remove=button('取消盖印',()=>{
    arm(null);
    applySeal(null);
    repaint();
    setStatus('已移除祝福印。');
  },'quiet');
  changes.append(cancel,remove);
  panel.append(paperRow,node('h3','seal-editor-subhead','祝福印'),choices.group,instruction,status,changes,
    nameLabel,nameRow,hint,detail,savePane.element);
  const body=node('div','seal-editor-body');
  body.append(stage,panel);
  dialog.append(header,body);

  let base=null,design=null,chosen=null,position={...suggestedPosition},preparing=null,previewDate=null;
  let size=sealSize.initial,focusAfterLoad=false;
  function setStatus(message) {
    status.textContent=message??(getSeal()?'已盖「'+nameOf(getSeal().id)+'」':'本稿尚未盖祝福印。');
  }
  function ready() {
    target.disabled=!chosen || !base;
    ghost.hidden=!chosen || !base;
    cancel.hidden=!chosen;
    remove.hidden=!getSeal();
    sizing.hidden=!chosen;
    minus.disabled=!base || size<=sealSize.min;
    plus.disabled=!base || size>=sealSize.max;
    confirm.disabled=!base;
    sizeReadout.value=size+'%';
    instruction.textContent=chosen?
      '点卡面选位置，再点朱印或「盖在此处」。':
      getSeal()?'选另一枚可换印，重选当前朱印可调整位置和大小。':'选一枚朱印，再在卡面选定位置。';
    if (chosen && matchMedia('(hover: hover) and (pointer: fine)').matches) {
      instruction.textContent+=' 指向虚线框，上滚放大、下滚缩小。方向键移位，回车盖章。';
    }
    choices.select(chosen??getSeal()?.id);
    savePane.update(Boolean(chosen),!base,design?.dateLabel);
  }
  function move(x,y) {
    position=sealPosition(x,y,size);
    paper.style.setProperty('--stamp-width',sealWidthAt(size)*100+'%');
    paper.style.setProperty('--stamp-x',position.x*100+'%');
    paper.style.setProperty('--stamp-y',position.y*100+'%');
  }
  function arm(id) {
    chosen=id;
    if (id) {
      const initial=getSeal()??suggestedPosition;
      size=normalizedSize(initial.size);
      move(initial.x,initial.y);
    }
    if (base) repaint();
    else ready();
  }
  function resize(delta) {
    if (!chosen || !base) return;
    size=normalizedSize(size+delta);
    move(position.x,position.y);
    repaint();
    setStatus(overlapsCardText({...position,size})?'此处有题字，请换个位置。':'已选「'+nameOf(chosen)+'」，待落印。');
  }
  function choose(id) {
    arm(id);
    setStatus('已选「'+nameOf(id)+'」，待落印。');
    if (base) target.focus({preventScroll:true});
    else focusAfterLoad=true;
  }
  function repaint() {
    if (!base) return;
    const c=canvas.getContext('2d');
    c.drawImage(base,0,0);
    const visible=chosen?{id:chosen,...position,size}:getSeal();
    drawCardDetails(c,{...design,seal:visible,inscription:getName()});
    canvas.setAttribute('aria-label',design.title+'完整作品卡，'+(visible?(chosen?'待盖':'已盖')+nameOf(visible.id)+'，大小 '+visible.size+'%':'未盖祝福印')+(getName()?'，印绘者 · '+getName():'，无个人落款'));
    drawDetail();
    ready();
  }
  async function loadPaper() {
    preparing?.abort();
    const attempt=new AbortController();
    preparing=attempt;
    previewDate=new Date();
    design=snapshot(previewDate);
    caption.textContent=(design.theme.id==='plain'?'素笺':'金笺')+' · 1600 × 2000 PNG';
    base=null;
    detailCanvas.getContext('2d').clearRect(0,0,1504,296);
    ready();
    paper.style.visibility='hidden';
    stage.setAttribute('aria-busy','true');
    loadStatus.textContent='正在准备作品卡…';
    loadStatus.hidden=false;
    retry.hidden=true;
    try {
      const next=await runCardTask(signal=>renderCardBase(design,signal),attempt);
      if (preparing!==attempt || !dialog.open) return;
      base=next;
      repaint();
      paper.style.visibility='';
      loadStatus.hidden=true;
      if (chosen && focusAfterLoad) target.focus({preventScroll:true});
      focusAfterLoad=false;
    } catch (error) {
      if (preparing!==attempt || !dialog.open) return;
      loadStatus.textContent=error.name==='TimeoutError'?'作品卡预览生成超时，请重试。':'作品卡预览暂时无法生成。';
      retry.hidden=false;
    } finally {
      if (preparing===attempt) {
        preparing=null;
        stage.setAttribute('aria-busy','false');
      }
    }
  }
  function refresh() {
    if (!dialog.open) return;
    if (design?.theme.id!==snapshot(previewDate).theme.id) loadPaper();
    else ready();
  }
  function point(event) {
    const box=target.getBoundingClientRect();
    return {x:(event.clientX-box.left)/box.width,y:(event.clientY-box.top)/box.height};
  }
  ghost.addEventListener('wheel',event=>{
    if (!chosen || !base || event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    resize(event.deltaY<0?sealSize.step:-sealSize.step);
  },{passive:false});
  target.addEventListener('keydown',event=>{
    const direction={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,-.01],ArrowDown:[0,.01]}[event.key];
    if (!chosen || !direction) return;
    event.preventDefault();
    move(position.x+direction[0],position.y+direction[1]);
    repaint();
    setStatus('待落印位置，横向 '+Math.round(100*position.x)+'%，纵向 '+Math.round(100*position.y)+'%。');
  });
  target.addEventListener('click',event=>{
    if (!chosen || !base) return;
    if (event.detail===0 || event.target===ghost) {
      stamp();
      return;
    }
    const p=point(event);
    move(p.x,p.y);
    repaint();
    setStatus(overlapsCardText({...position,size})?'此处有题字，请换个位置。':'位置已选好，可调大小或盖章。');
  });
  function stamp() {
    if (!chosen || !base) return;
    if (overlapsCardText({...position,size})) {
      setStatus('此处有题字，请移动朱印后再落印。');
      return;
    }
    const stamp={id:chosen,...position,size};
    arm(null);
    applySeal(stamp);
    repaint();
    setStatus('「'+nameOf(stamp.id)+'」已落印。');
    getAudioManager().playSealStamp();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const press=el('span',undefined,{class:'seal-press','aria-hidden':'true'});
      press.addEventListener('animationend',()=>press.remove(),{once:true});
      press.addEventListener('animationcancel',()=>press.remove(),{once:true});
      paper.append(press);
    }
    savePane.save.focus({preventScroll:true});
  }
  function dispose() {
    if (base) canvas.getContext('2d').clearRect(0,0,cardWidth,cardHeight);
    preparing?.abort();
    preparing=null;
    design=null;
    previewDate=null;
    base=null;
    chosen=null;
    focusAfterLoad=false;
  }
  dialog.addEventListener('close',()=>{ if (!dialog.open) dispose(); });
  function open(id) {
    if (dialog.open) return;
    input.value=getName();
    clear.disabled=!input.value;
    composing=false;
    dialog.showModal();
    arm(id??null);
    setStatus(id?'已选「'+nameOf(id)+'」，待落印。':undefined);
    focusAfterLoad=Boolean(id);
    loadPaper();
  }
  return {dialog,open,refresh,dispose,get previewDate() { return previewDate; }};
}
