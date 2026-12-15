import {el} from '../../shared/ui.mjs';
import {button,node} from '../../shared/workbench.mjs';
import {currentTheme} from '../../app/theme.mjs';
import {cardWidth,cardHeight,cardTimeLimit,createExportSnapshot} from './export.mjs';
import {cardDraft,setDraftSeal,setDraftInscription,sameDesign} from './drafts.mjs';
import {blessings} from './seals.mjs';
import {makeSealChoices,createSealEditor} from './seal-editor.mjs';

function cardStyle() {
  if (document.getElementById('jincai-card-style')) return;
  document.head.append(el('link',undefined,{id:'jincai-card-style',rel:'stylesheet',href:new URL('./seal.css',import.meta.url).href}));
}

function createSavePane(draft,capture,isCurrent,canSave,includePreview) {
  const element=node('div','card-save-pane');
  const actions=node('div','wb-actions');
  const save=button('保存作品卡',()=>{
    if (isCurrent()) draft.job.start(capture(),canSave);
  },'primary');
  if (includePreview) save.dataset.focus='save-artwork';
  actions.append(save);
  const status=el('p',undefined,{class:'wb-export-status',role:'status'});
  const backup=node('div','wb-export-result');
  element.append(actions,status,backup);
  let shownUrl=null;
  function update(placing=false,waitingForPreview=false,dateLabel) {
    const theme=currentTheme();
    const busy=sameDesign(draft.job.current,theme,draft.seal,draft.inscription);
    const candidate=draft.job.last;
    const exactPreviewDate=!dateLabel || candidate?.snapshot.dateLabel===dateLabel;
    const last=!placing && !waitingForPreview && exactPreviewDate &&
      sameDesign(candidate?.snapshot,theme,draft.seal,draft.inscription)?candidate:null;
    const failed=last?.status==='failed' || last?.status==='timeout';
    save.disabled=busy || placing || waitingForPreview;
    save.setAttribute('aria-busy',String(busy));
    save.textContent=busy?'正在生成…':failed?'重试生成作品卡':'保存作品卡';
    const text=busy?'正在生成本稿作品卡…':last?.status==='timeout'?
      `已等候 ${cardTimeLimit/1000} 秒，作品卡生成超时，请重试。`:
      failed?'作品卡暂时无法生成，请重试。':last?.status==='generated'?
        (last.downloadBlocked?'作品卡已生成，请打开完整图片另存。':'作品卡已生成。若下载未开始，可打开完整图片另存。'):'';
    if (text!==status.textContent) status.textContent=text;
    const url=last?.url??null;
    if (url===shownUrl) return;
    shownUrl=url;
    backup.replaceChildren();
    if (!url) return;
    const links=node('div','wb-export-links');
    const viewer=new URL('./full-image.html',import.meta.url);
    viewer.hash=new URLSearchParams({image:url,file:last.snapshot.filename}).toString();
    links.append(el('a','在新页打开完整图片',{href:viewer.href,target:'_blank',rel:'noopener'}));
    backup.append(links);
    if (includePreview) {
      const details=node('details','wb-export-backup');
      details.append(node('summary','','查看已生成的 PNG'),el('img',undefined,{
        class:'wb-export-preview',src:url,alt:last.snapshot.title+' · '+last.snapshot.dateLabel,
        width:cardWidth,height:cardHeight,loading:'lazy'
      }));
      backup.append(details);
    }
  }
  return {element,save,update};
}

export function createSaveControls(ctx) {
  cardStyle();
  const section=node('div','wb-result-actions');
  const draft=cardDraft(ctx.content,ctx.snapshot);
  const isCurrent=()=>!ctx.ui.isCurrent || ctx.ui.isCurrent();
  const app=document.getElementById('app');
  const isThisResult=()=>app.dataset.phase==='complete' && app.dataset.artwork===ctx.content.artworkId;
  const canSave=snapshot=>isThisResult() && sameDesign(snapshot,currentTheme(),draft.seal,draft.inscription);
  const capture=(date=new Date())=>createExportSnapshot(ctx.content,ctx.snapshot,currentTheme(),date,draft.seal,draft.inscription);
  const pane=createSavePane(draft,capture,isCurrent,canSave,true);
  const selection=el('p',undefined,{class:'seal-launch-note',role:'status'});
  const choices=makeSealChoices(id=>{ if (isCurrent()) editor.open(id); },'本稿祝福印');
  const editor=createSealEditor({snapshot:capture,getSeal:()=>draft.seal,getName:()=>draft.inscription,
    applyName(value) {
      if (!isCurrent()) return;
      setDraftInscription(draft,value);
      update();
    },
    applySeal(seal) {
      if (!isCurrent()) return;
      setDraftSeal(draft,seal);
      update();
    },savePane:createSavePane(draft,()=>capture(editor.previewDate),isCurrent,canSave,false)
  });
  const preview=button('预览作品卡',()=>{ if (isCurrent()) editor.open(); },'secondary');
  const launcher=node('section','seal-launcher');
  launcher.append(node('h3','seal-launch-title','祝福印与落款'),choices.group,selection,preview);
  section.append(launcher,editor.dialog);
  const navigation=node('div','wb-actions');
  navigation.append(button('返回彩绘',()=>{ if (isCurrent()) ctx.ui.returnToPainting(); },'quiet'),
    button('换一幅画',()=>{ if (isCurrent()) ctx.ui.returnToGallery(); },'quiet'));
  section.append(pane.element,node('p','wb-help card-format','1600 × 2000 PNG · 保存完整作品'),navigation);
  function update() {
    if (!isCurrent()) return;
    const pending=draft.job.current;
    if (pending && !sameDesign(pending,currentTheme(),draft.seal,draft.inscription)) draft.job.clear();
    pane.update();
    choices.select(draft.seal?.id);
    const selected=blessings.find(item=>item.id===draft.seal?.id);
    const text=selected?'已盖「'+selected.text+'」，可选新印或在预览中取消。':'选一枚朱印，或打开预览填写昵称。';
    if (text!==selection.textContent) selection.textContent=text;
    editor.refresh();
  }
  const unobserve=draft.job.observe(update);
  const observer=new MutationObserver(()=>{
    if (section.isConnected) update();
    else {
      observer.disconnect();
      unobserve();
      editor.dispose();
      if (!isThisResult()) draft.job.cancel();
    }
  });
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const stage=document.getElementById('stage');
  if (stage) observer.observe(stage,{childList:true});
  update();
  return section;
}
