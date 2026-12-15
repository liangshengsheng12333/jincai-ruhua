import {el} from '../../shared/ui.mjs';
import {blessingDetails} from './details.mjs';

const svgNamespace = 'http://www.w3.org/2000/svg';
const percent = (part, whole) => part / whole * 100 + '%';

export function createBlessing({content, startLabel, onClose, onStart}) {
  const {artworkId, art:{width, height}, title:artworkTitle, overviewSrc, overviewAlt} = content;
  const puzzle = blessingDetails[artworkId];
  const total = Object.keys(puzzle.clues).length;
  const box = el('section', undefined, {class:'blessing'});
  const head = el('header', undefined, {class:'blessing-head'});
  const title = el('h2', '画中找祝福', {tabindex:'-1', autofocus:''});
  const close = el('button', '返回选画', {type:'button', class:'quiet'});
  close.onclick = onClose;
  head.append(title, close);

  const board = el('div', undefined, {class:'blessing-board', role:'group', 'aria-label':'画内细节'});
  const img = el('img', undefined, {width, height, alt:overviewAlt, draggable:'false'});
  board.append(img);
  const error = el('div', undefined, {class:'blessing-error'});
  const retry = el('button', '重新加载画稿', {type:'button'});
  error.append(el('p', '画稿暂未载入。', {role:'status'}), retry);
  error.hidden = true;
  const figure = el('figure', undefined, {class:'blessing-art'});
  const caption = el('figcaption', '《' + artworkTitle + '》 · 题材教学图');
  const foundNames = el('span', undefined, {class:'blessing-found-names', 'aria-hidden':'true'});
  caption.append(foundNames);
  figure.append(board, error, caption);

  const outlines = document.createElementNS(svgNamespace, 'svg');
  outlines.setAttribute('class', 'blessing-outlines');
  outlines.setAttribute('viewBox', `0 0 ${width} ${height}`);
  outlines.setAttribute('aria-hidden', 'true');
  board.append(outlines);

  const guide = el('aside', undefined, {class:'blessing-guide', 'aria-label':'找画提示'});
  const count = el('p', undefined, {class:'blessing-count'});
  const prompt = el('h3', puzzle.prompt);
  const message = el('p', puzzle.guidance, {class:'blessing-message'});
  const feedback = el('div', undefined, {class:'blessing-feedback', role:'status', 'aria-atomic':'true'});
  feedback.append(count, prompt, message);
  const help = el('p', '键盘可用 Tab 逐处查看，按回车或空格选定。', {class:'blessing-keys'});
  const restart = el('button', '重新找一遍', {type:'button', class:'quiet'});
  restart.hidden = true;
  const start = el('button', startLabel, {type:'button', class:'primary'});
  start.onclick = onStart;
  const actions = el('div', undefined, {class:'blessing-actions'});
  actions.append(start, restart);
  guide.append(feedback, help, actions);

  const closeups = el('div', undefined, {class:'blessing-closeups', role:'group', 'aria-label':'找到的细节放大图'});
  closeups.hidden = true;
  const body = el('div', undefined, {class:'blessing-body'});
  body.append(guide, figure, closeups);
  box.append(head, body);

  const found = new Set();
  const entries = puzzle.spots.map(spot => {
    const {id, outline, anchor, description} = spot;
    const xs = outline.map(([x]) => x);
    const ys = outline.map(([, y]) => y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const hitWidth = Math.max(...xs) - left;
    const hitHeight = Math.max(...ys) - top;
    const hit = el('button', undefined, {
      class:'blessing-hit', type:'button', 'aria-label':description, 'data-spot':id
    });
    hit.style.left = percent(left, width);
    hit.style.top = percent(top, height);
    hit.style.width = percent(hitWidth, width);
    hit.style.height = percent(hitHeight, height);
    hit.style.clipPath = 'polygon(' + outline.map(([x, y]) =>
      percent(x - left, hitWidth) + ' ' + percent(y - top, hitHeight)).join(',') + ')';
    const pin = el('span', undefined, {class:'blessing-pin', 'aria-hidden':'true'});
    pin.style.left = percent(anchor[0], width);
    pin.style.top = percent(anchor[1], height);
    const entry = {spot, hit, pin};
    hit.onclick = event => {
      event.stopPropagation();
      choose(entry);
    };
    board.append(hit, pin);
    return entry;
  });

  function updateCount() {
    count.textContent = `已找到 ${found.size} / ${total}`;
  }

  function addDetail({spot, pin, hit}, clue) {
    const points = spot.outline.map(point => point.join(',')).join(' ');
    const contrast = document.createElementNS(svgNamespace, 'path');
    contrast.setAttribute('d', 'M' + points + ' Z');
    const outline = document.createElementNS(svgNamespace, 'polygon');
    outline.setAttribute('points', points);
    outline.dataset.spot = spot.id;
    outlines.append(contrast, outline);
    pin.dataset.found = 'true';
    hit.setAttribute('aria-label', (spot.caption || clue.name) + '，已找到');
    foundNames.append(el('span', spot.caption || clue.name));

    const [left, top, right, bottom] = spot.crop;
    const cropWidth = right - left;
    const cropHeight = bottom - top;
    const card = el('figure', undefined, {class:'blessing-closeup'});
    const crop = el('div', undefined, {class:'blessing-closeup-image'});
    const closeImage = el('img', undefined, {src:overviewSrc, alt:'', width, height, draggable:'false'});
    crop.style.aspectRatio = `${cropWidth} / ${cropHeight}`;
    closeImage.style.width = percent(width, cropWidth);
    closeImage.style.left = percent(-left, cropWidth);
    closeImage.style.top = percent(-top, cropHeight);
    crop.append(closeImage);
    card.append(crop, el('figcaption', spot.caption || clue.name));
    closeups.append(card);
  }

  function choose(entry) {
    if (found.size === total) return;
    const spot = entry?.spot;
    if (!spot?.clue) {
      message.textContent = spot?.hint || puzzle.backgroundHint;
      return;
    }
    const clue = puzzle.clues[spot.clue];
    if (found.has(spot.clue)) {
      message.textContent = clue.repeatHint || puzzle.repeatHint;
      return;
    }
    found.add(spot.clue);
    addDetail(entry, clue);
    updateCount();
    if (found.size < total) {
      message.textContent = clue.foundHint;
      return;
    }
    prompt.textContent = puzzle.verse;
    feedback.dataset.complete = 'true';
    message.textContent = puzzle.explanation;
    for (const {hit} of entries) {
      hit.tabIndex = -1;
      hit.setAttribute('aria-disabled', 'true');
    }
    restart.hidden = false;
    closeups.hidden = false;
  }

  board.onclick = () => choose(null);
  restart.onclick = () => {
    found.clear();
    outlines.replaceChildren();
    foundNames.replaceChildren();
    closeups.replaceChildren();
    closeups.hidden = true;
    for (const {spot, hit, pin} of entries) {
      hit.tabIndex = 0;
      hit.removeAttribute('aria-disabled');
      delete pin.dataset.found;
      hit.setAttribute('aria-label', spot.description);
    }
    delete feedback.dataset.complete;
    updateCount();
    prompt.textContent = puzzle.prompt;
    message.textContent = puzzle.guidance;
    restart.hidden = true;
    entries[0].hit.focus();
  };
  board.inert = true;
  img.onload = () => {
    board.inert = false;
    board.hidden = false;
    if (document.activeElement === retry) entries[0].hit.focus();
    error.hidden = true;
  };
  img.onerror = () => {
    board.inert = true;
    board.hidden = true;
    error.hidden = false;
  };
  retry.onclick = () => {
    const url = new URL(overviewSrc, document.baseURI);
    url.searchParams.set('retry', Date.now());
    img.src = url.href;
  };
  img.src = overviewSrc;
  updateCount();
  return box;
}
