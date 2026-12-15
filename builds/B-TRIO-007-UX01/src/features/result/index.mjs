import {el} from '../../shared/ui.mjs';
import {node,button,missingArt,createBench,finishedLayers} from '../../shared/workbench.mjs';
import {isPaintingComplete} from '../../app/engine.mjs';
import {createSaveControls} from './card-controls.mjs';
import {mountResultComparison} from './lotus.mjs';

export function resultLayers(art,snapshot,stage) {
  return finishedLayers(art,snapshot,{
    plates:stage==='line'?0:2,withPaint:stage==='painting'
  });
}

function createQuiz(ctx) {
  const quiz=node('details','wb-quiz');
  const summary=node('summary','wb-quiz-summary','再了解两件小事');
  summary.append(node('span','wb-quiz-optional','（可选）'));
  const body=node('div','wb-quiz-body');
  quiz.open=Boolean(ctx.viewState?.quizOpen);
  quiz.addEventListener('toggle',()=>{
    if (ctx.ui.isCurrent && !ctx.ui.isCurrent()) return;
    if (ctx.viewState) ctx.viewState.quizOpen=quiz.open;
  });
  quiz.append(summary,body);
  for (const q of ctx.content.questions) {
    const field=node('fieldset','wb-question');
    field.append(el('legend',q.title));
    const selected=ctx.snapshot.quizAnswers[q.id];
    const options=node('div','wb-options');
    for (const option of q.options) {
      const btn=button(option.text,()=>{
        if (ctx.ui.isCurrent && !ctx.ui.isCurrent()) return;
        if (ctx.viewState) ctx.viewState.quizOpen=quiz.open;
        ctx.dispatch({type:'ANSWER',id:q.id,value:option.id});
      },'answer');
      btn.dataset.focus='answer-'+q.id+'-'+option.id;
      btn.setAttribute('aria-pressed',String(option.id===selected));
      btn.disabled=ctx.viewMode==='readonly';
      options.append(btn);
    }
    field.append(options);
    if (selected!==null) {
      const feedback=node('p','wb-answer-note',
        (selected===q.correctId?'答对了。':'还可以再选一次。')+q.explanation);
      feedback.setAttribute('role','status');
      field.append(feedback);
    }
    body.append(field);
  }
  return quiz;
}

export function createResultView(ctx) {
  const art=ctx.content.art;
  if (!art) return missingArt('成画');
  if (!isPaintingComplete(ctx.snapshot)) {
    const pending=node('section','wb-unavailable');
    pending.append(node('p','wb-help','请先确认完成全部画区，再查看和保存最终成画。'),
      button('返回彩绘',()=>{
        if (!ctx.ui.isCurrent || ctx.ui.isCurrent()) ctx.ui.returnToPainting();
      },'primary'));
    return pending;
  }
  const colors=resultLayers(art,ctx.snapshot,'color');
  const bench=createBench(ctx,{feature:'result',title:ctx.content.title,intro:'已按你本次手调的版位合印成画，每幅都有独一无二的印迹。',
    caption:'完整作品',label:ctx.content.title,layers:colors});
  mountResultComparison(bench,ctx,colors,resultLayers(art,ctx.snapshot,'painting'));
  bench.controls.append(createSaveControls(ctx));
  bench.root.append(createQuiz(ctx));
  return bench.root;
}
