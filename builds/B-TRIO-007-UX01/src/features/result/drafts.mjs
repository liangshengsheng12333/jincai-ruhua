import {generateCard,runCardTask,triggerDownload} from './export.mjs';
import {limitName} from './inscription.mjs';
import {validSeal,normalizedSize} from './seals.mjs';

const drafts=new Map();
const storageKey=id=>'jincai-ruhua:v2:work-card:'+encodeURIComponent(id);

export function sameDesign(snapshot,theme,seal,inscription='') {
  return Boolean(snapshot && snapshot.theme.id===theme && (snapshot.inscription??'')===inscription && snapshot.seal?.id===seal?.id &&
    snapshot.seal?.x===seal?.x && snapshot.seal?.y===seal?.y && normalizedSize(snapshot.seal?.size)===normalizedSize(seal?.size));
}

function createJob() {
  let pending=null,last=null;
  const listeners=new Set();
  const update=()=>listeners.forEach(listener=>listener());
  function cancelPending() {
    if (!pending) return;
    pending.controller.abort();
    pending=null;
  }
  function clear() {
    cancelPending();
    if (last?.url) URL.revokeObjectURL(last.url);
    last=null;
  }
  return {
    get current() { return pending?.snapshot; },
    get last() { return last; },
    observe(listener) { listeners.add(listener); return ()=>listeners.delete(listener); },
    clear,
    cancel() { cancelPending(); update(); },
    dispose() { clear(); update(); listeners.clear(); },
    async start(snapshot,canSave) {
      if (sameDesign(pending?.snapshot,snapshot.theme.id,snapshot.seal,snapshot.inscription)) return;
      clear();
      const task={snapshot,controller:new AbortController()};
      pending=task;
      update();
      try {
        const blob=await runCardTask(signal=>generateCard(snapshot,signal),task.controller);
        if (pending!==task || !canSave(snapshot)) return;
        const url=URL.createObjectURL(blob);
        last={snapshot,status:'generated',url};
        try { triggerDownload(url,snapshot.filename); }
        catch { last.downloadBlocked=true; }
      } catch (error) {
        if (pending===task) last={snapshot,status:error.name==='TimeoutError'?'timeout':'failed'};
      } finally {
        if (pending===task) { pending=null; update(); }
      }
    }
  };
}

export function discardCardDraft(artworkId) {
  const draft=drafts.get(artworkId);
  drafts.delete(artworkId);
  draft?.job.dispose();
  try { sessionStorage.removeItem(storageKey(artworkId)); } catch {}
}

export function cardDraft(content,snapshot) {
  const id=content.artworkId;
  const signature=JSON.stringify([content.contentVersion,content.art.version,snapshot.confirmedOffsets,
    snapshot.paintRegions??snapshot.paintCounts]);
  const existing=drafts.get(id);
  if (existing?.signature===signature) return existing;
  if (existing) discardCardDraft(id);
  let seal=null,inscription='';
  try {
    const stored=JSON.parse(sessionStorage.getItem(storageKey(id)));
    if (stored?.signature===signature) {
      seal=validSeal(stored.seal);
      inscription=limitName(stored.inscription).trim();
    }
  } catch {}
  const draft={id,signature,seal,inscription,job:createJob()};
  drafts.set(id,draft);
  return draft;
}

function persist(draft) {
  draft.job.clear();
  const {id,signature,seal,inscription}=draft;
  try {
    if (seal || inscription) sessionStorage.setItem(storageKey(id),JSON.stringify({signature,seal,inscription}));
    else sessionStorage.removeItem(storageKey(id));
  } catch {}
}

export function setDraftSeal(draft,seal) {
  if (drafts.get(draft.id)!==draft) return;
  draft.seal=validSeal(seal);
  persist(draft);
}

export function setDraftInscription(draft,value) {
  const inscription=limitName(value).trim();
  if (drafts.get(draft.id)!==draft || inscription===draft.inscription) return;
  draft.inscription=inscription;
  persist(draft);
}
