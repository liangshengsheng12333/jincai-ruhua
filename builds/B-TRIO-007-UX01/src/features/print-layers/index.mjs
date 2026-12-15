import {el} from '../../shared/ui.mjs';
import {printLayerNotes} from './notes.mjs';

export function createPrintLayers({content, startLabel, onClose, onStart}) {
  const {art, artworkId, title: artworkTitle} = content;
  const notes = printLayerNotes[artworkId];
  // The zero-offset demonstration uses the approved disjoint separations.
  // The workbench can use other files with registration bleed.
  const overview = new URL(art.overview, document.baseURI);
  const original = name => new URL(name + '.png', overview).href;
  const detailsFiles = ['paint-1-1', 'paint-1-2', 'paint-1-3', 'paint-2-1', 'paint-2-2', 'paint-2-3'];
  const layers = [
    {name:'墨线', color:'#453a32', images:[original('line')]},
    {name:'青绿套色', color:'#376a56', images:[original('plate-1')]},
    {name:'朱红套色', color:'#a53c31', images:[original('plate-2')]},
    {name:'手绘细节', color:'#c87859', images:detailsFiles.map(original)}
  ];
  const combined = {name:'合印', images:layers.flatMap(layer => layer.images)};
  const modes = [...layers, combined];
  const section = el('section', undefined, {class:'print-layers'});
  const header = el('header', undefined, {class:'print-layers-head'});
  const title = el('h2', '拆版合印', {tabindex:'-1', autofocus:''});
  const back = el('button', '返回选画', {type:'button', class:'quiet'});
  back.onclick = onClose;
  const make = el('button', startLabel, {type:'button', class:'primary print-layers-start'});
  make.onclick = onStart;
  const actions = el('div', undefined, {class:'print-layers-actions'});
  actions.append(back, make);
  header.append(title, actions);

  const layout = el('div', undefined, {class:'print-layers-layout'});
  const figure = el('figure', undefined, {class:'print-layers-figure'});
  const frame = el('div', undefined, {class:'print-layers-frame'});
  const canvas = el('canvas', undefined, {width:art.width, height:art.height, role:'img'});
  frame.style.aspectRatio = art.width + ' / ' + art.height;
  const message = el('div', undefined, {class:'print-layers-message'});
  const status = el('span', undefined, {role:'status'});
  const retry = el('button', '重新载入本层', {type:'button'});
  message.append(status, retry);
  const details = el('div', undefined, {class:'print-layers-labels', 'aria-hidden':'true'});
  for (const region of art.regions) {
    const label = el('span', region.title);
    label.style.left = region.x * 100 + '%';
    label.style.top = (region.y + region.ry) * 100 + '%';
    details.append(label);
  }
  frame.append(canvas, details, message);
  const caption = el('figcaption', undefined, {'aria-live':'polite', 'aria-atomic':'true'});
  const captionTitle = el('strong');
  const captionText = el('span');
  caption.append(captionTitle, captionText);
  figure.append(frame, caption);

  const sidebar = el('div', undefined, {class:'print-layers-side'});
  const group = el('div', undefined, {class:'print-layers-choices', role:'group', 'aria-label':'单看一层或合印'});
  const controls = modes.map((mode, index) => {
    const button = el('button', undefined, {type:'button', class: mode === combined ? 'print-layers-combine' : 'print-layers-choice'});
    if (mode.color) {
      const swatch = el('i', undefined, {'aria-hidden':'true'});
      swatch.style.backgroundColor = mode.color;
      button.append(swatch);
    }
    button.append(mode.name);
    button.onclick = () => show(index);
    group.append(button);
    return button;
  });
  sidebar.append(el('h3', artworkTitle), group);
  layout.append(sidebar, figure);
  section.append(header, layout);

  const decoded = new Map();
  function readImage(src) {
    if (!decoded.has(src)) {
      const image = new Image();
      image.src = src;
      decoded.set(src, image.decode().then(() => image).catch(error => {
        decoded.delete(src);
        throw error;
      }));
    }
    return decoded.get(src);
  }

  let request = 0;
  async function show(index) {
    const current = ++request;
    const mode = modes[index];
    controls.forEach((button, i) => button.setAttribute('aria-pressed', i === index));
    if (document.activeElement === retry) controls[index].focus({preventScroll:true});
    canvas.hidden = details.hidden = retry.hidden = true;
    captionTitle.textContent = mode === combined ? '合印全图' : mode.name;
    captionText.textContent = notes[index];
    status.textContent = '正在载入画层…';
    message.hidden = false;
    try {
      const images = await Promise.all(mode.images.map(readImage));
      if (current !== request) return;
      const context = canvas.getContext('2d');
      context.fillStyle = art.background;
      context.fillRect(0, 0, art.width, art.height);
      for (const img of images) context.drawImage(img, 0, 0);
      canvas.setAttribute('aria-label', artworkTitle + ' · ' + mode.name);
      canvas.hidden = false;
      details.hidden = mode !== layers[3];
      message.hidden = true;
    } catch {
      if (current !== request) return;
      status.textContent = '这一层画稿暂未载入。';
      retry.hidden = false;
      retry.onclick = () => show(index);
    }
  }
  show(0);
  return section;
}
