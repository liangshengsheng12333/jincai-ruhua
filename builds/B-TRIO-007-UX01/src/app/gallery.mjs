import {el} from '../shared/ui.mjs';

const progress = {
  idle:['两版套色后，亲手添彩、盖印留款。', '开始制作'],
  printing:['套印进度已保留', '继续套印'],
  printed:['双版已印好', '查看套印'],
  painting:['正在局部彩绘', '继续彩绘'],
  complete:['这幅画已完成', '查看成画']
};

const intros = {
  'lotus-and-carp':'套印抱鱼童子与莲花，再为童子的双颊和鲤鱼的鳞片添彩。',
  'peony-and-bird':'套印牡丹与枝叶的主色，再细绘花心和鸟翼。',
  'spring-children':'套印两层主色，再为童子的袖口与兔形花灯添彩。'
};

function createArtwork({overviewSrc, overviewAlt, art}, onShowLayers) {
  const mount = el('div', undefined, {class:'gallery-mount'});
  const img = el('img', undefined, {
    alt:overviewAlt, width:art.width, height:art.height, draggable:'false', fetchpriority:'high', tabindex:'-1'
  });
  img.hidden = true;
  const warning = el('div', undefined, {class:'gallery-image-error'});
  const status = el('p', undefined, {role:'status'});
  const retry = el('button', '重新加载画稿', {type:'button', class:'quiet'});
  retry.hidden = true;
  warning.append(status, retry);

  img.addEventListener('error', () => {
    img.hidden = true;
    status.textContent = '画稿暂时无法显示。';
    retry.hidden = false;
  });
  img.addEventListener('load', () => {
    img.hidden = false;
    status.textContent = '';
    if (document.activeElement === retry) img.focus({preventScroll:true});
    retry.hidden = true;
  });
  retry.onclick = () => {
    const url = new URL(overviewSrc, document.baseURI);
    url.searchParams.set('retry', Date.now());
    status.textContent = '正在重新加载画稿…';
    img.src = url.href;
  };
  img.src = overviewSrc;

  mount.append(img, warning);
  const figure = el('figure', undefined, {class:'gallery-artwork'});
  const caption = el('figcaption', 'AI 年画教学图');
  if (onShowLayers) {
    const explore = el('button', '拆版看印色', {type:'button', class:'print-layers-entry', 'aria-haspopup':'dialog'});
    explore.onclick = onShowLayers;
    caption.prepend(explore);
  }
  figure.append(mount, caption);
  return figure;
}

function createSelection(artworks, selectedId, phases, onSelect) {
  const field = el('fieldset', undefined, {class:'gallery-selection'});
  field.append(el('legend', '选一幅年画', {class:'gallery-selection-label'}));
  const choices = el('div', undefined, {class:'gallery-choices'});
  for (const item of artworks) {
    const phase = phases?.get(item.artworkId);
    const phaseState = phase === 'complete' ? 'complete' : phase && phase !== 'idle' ? 'making' : 'idle';
    const choice = el('label', undefined, {class:'gallery-choice', 'data-phase-state':phaseState});
    const input = el('input', undefined, {type:'radio', name:'artwork', value:item.artworkId});
    input.checked = item.artworkId === selectedId;
    input.addEventListener('change', () => { if (input.checked) onSelect(item.artworkId); });
    choice.append(input, el('span', item.title, {class:'gallery-choice-name'}));
    choices.append(choice);
  }
  field.append(choices);
  return field;
}

export function createGallery({artworks, selectedId, phases, onSelect, onStart, onLearn, onShowLayers, onFindBlessing}) {
  const content = artworks.find(item => item.artworkId === selectedId);
  const page = el('div', undefined, {class:'gallery-page'});
  const gallery = el('section', undefined, {class:'gallery', 'aria-labelledby':'gallery-title'});
  const selection = el('div', undefined, {class:'gallery-selection-block'});
  const title = el('h1', '杨柳青年画展', {
    id:'gallery-title', class:'gallery-title', 'data-opening-focus':'', tabindex:'-1'
  });
  const controls = el('div', undefined, {class:'gallery-controls'});
  const [state, label] = progress[phases.get(selectedId)] || ['画稿配置暂不可用', '重新打开这幅'];
  const start = el('button', label, {type:'button', class:'primary gallery-start'});
  start.onclick = event => {
    if (event.pointerType === 'mouse' && event.detail > 1) return;
    onStart();
  };
  const actions = el('div', undefined, {class:'gallery-actions'});
  actions.append(start);
  if (onLearn) {
    const learn = el('button', '了解这幅画', {type:'button', class:'quiet gallery-learn'});
    learn.onclick = onLearn;
    actions.append(learn);
  }
  if (onFindBlessing) {
    const find = el('button', '画中找祝福', {type:'button', class:'quiet gallery-learn'});
    find.onclick = onFindBlessing;
    actions.append(find);
  }
  controls.append(
    el('h2', content.title, {class:'gallery-artwork-title'}),
    el('p', intros[selectedId] || content.intro, {class:'gallery-intro'}),
    el('p', state, {class:'gallery-progress', role:'status'}),
    actions
  );
  selection.append(title, createSelection(artworks, selectedId, phases, onSelect));
  gallery.append(selection, createArtwork(content, onShowLayers && (() => onShowLayers(label))), controls);
  page.append(gallery);
  return page;
}
