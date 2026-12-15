import {artworks} from '../../content/catalog.mjs';
import {el} from '../shared/ui.mjs';

const defaultArtwork = artworks.find(work => work.artworkId === 'lotus-and-carp');
const activeOpenings = new WeakMap();
const materials = '/assets/opening/';
const motionTimeout = 3100;

function part(name, tag = 'div') {
  return el(tag, undefined, {class: 'opening-scroll__' + name});
}

function roller(side) {
  const rail = part('rail');
  rail.classList.add('opening-scroll__rail--' + side);
  const sleeve = part('roller');
  const image = el('img', undefined, {
    class: 'opening-scroll__roller-image', alt: '', draggable: 'false',
    src: materials + 'roller-' + side + '.webp', fetchpriority: 'high'
  });
  sleeve.append(image);
  if (side === 'left') {
    const slip = el('span', '津彩入画', {class: 'opening-scroll__seal'});
    sleeve.append(slip);
  }
  rail.append(sleeve);
  return rail;
}

export function mountOpening({root, artwork = defaultArtwork}) {
  if (!root.isConnected) return;
  if (activeOpenings.has(root)) return activeOpenings.get(root);

  const layer = el('div', undefined, {
    class: 'opening-scroll', role: 'dialog', 'aria-modal': 'true',
    'aria-labelledby': 'opening-scroll-title', tabindex: '-1'
  });
  const backdrop = part('backdrop');
  const desk = part('desk');
  desk.setAttribute('aria-hidden', 'true');
  desk.append(part('surface'));
  backdrop.append(desk);
  const mast = part('mast', 'header');
  mast.append(el('img', undefined, {src: '/assets/seal.svg', alt: '', width: 28, height: 28}),
    el('p', '杨柳青年画展'));

  const scene = part('scene');
  scene.setAttribute('aria-hidden', 'true');
  const placement = part('placement'), flight = part('flight'), stage = part('stage');
  const paper = part('paper'), mount = part('mat');
  const thumb = el('img', undefined, {class: 'opening-scroll__underpainting', alt: '',
    draggable: 'false', src: artwork.art.thumbnail, decoding: 'async'});
  const painting = el('img', undefined, {class: 'opening-scroll__painting', alt: '',
    draggable: 'false', src: artwork.overviewSrc, width: artwork.art.width,
    height: artwork.art.height, fetchpriority: 'high', decoding: 'async'});
  paper.append(mount, thumb, painting, part('curl--left'), part('curl--right'));
  const cord = part('cord');
  for (const section of ['loops', 'knot']) {
    cord.append(el('img', undefined, {class: 'opening-scroll__' + section,
      src: materials + 'tie.webp', alt: '', draggable: 'false'}));
  }
  const spread = part('spread');
  spread.append(paper, roller('left'), roller('right'));
  stage.append(spread, cord);
  flight.append(stage);
  placement.append(flight);
  scene.append(placement);

  const caption = part('caption', 'footer');
  const captionText = part('caption-text');
  const title = el('h1', artwork.title, {id: 'opening-scroll-title'});
  captionText.append(title, el('p', '木版套印 · 局部彩绘'));
  const actions = part('actions');
  const button = el('button', undefined, {
    type: 'button', class: 'opening-scroll__button', 'aria-label': '开卷'
  });
  button.append(el('span', '开卷'), el('i', undefined, {'aria-hidden': 'true'}));
  actions.append(button);
  caption.append(captionText, actions);
  layer.append(backdrop, mast, scene, caption);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hero = root.querySelector('.gallery-mount img');
  const previousVisibility = hero?.style.visibility;
  const wasInert = root.inert;
  const listeners = new AbortController(), {signal} = listeners;
  let opening = false, pointer = false, fallback;
  const observer = new MutationObserver(() => {
    if (!root.isConnected || !layer.isConnected) finish(false);
  });

  function measure() {
    const source = placement.getBoundingClientRect();
    const destination = hero?.getBoundingClientRect();
    const aligned = source.width > 0 && destination?.width > 0 && destination.height > 0;
    layer.dataset.handoff = aligned ? 'aligned' : 'fade';
    if (!aligned) return;
    const x = destination.left + destination.width / 2 - source.left - source.width / 2;
    const y = destination.top + destination.height / 2 - source.top - source.height / 2;
    const scale = destination.width / source.width;
    layer.style.setProperty('--gallery-transform', 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')');
  }

  function finish(focusGallery = true) {
    if (signal.aborted) return;
    listeners.abort();
    observer.disconnect();
    clearTimeout(fallback);
    if (opening && hero) hero.style.visibility = previousVisibility;
    layer.remove();
    activeOpenings.delete(root);
    root.inert = wasInert;
    if (wasInert || !focusGallery || !root.isConnected) return;
    const target = root.querySelector('[data-opening-focus]') || root.querySelector('.gallery-start');
    if (target && pointer) {
      target.dataset.pointerArrival = '';
      const clear = () => { delete target.dataset.pointerArrival; };
      target.addEventListener('blur', clear, {once: true});
      target.addEventListener('keydown', clear, {once: true});
    }
    target?.focus({preventScroll: true});
  }

  function open(fromPointer) {
    if (opening) return;
    pointer = fromPointer;
    opening = true;
    if (reduced.matches) return finish();
    button.disabled = true;
    layer.focus({preventScroll: true});
    measure();
    if (hero) hero.style.visibility = 'hidden';
    layer.dataset.motion = 'running';
    fallback = setTimeout(finish, motionTimeout);
  }

  button.addEventListener('click', event => open(event.detail > 0), {signal});
  layer.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      pointer = false;
      finish();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      if (!opening) button.focus({preventScroll: true});
    } else if (!opening && event.target === layer && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      open(false);
    }
  }, {signal});
  backdrop.addEventListener('animationend', event => {
    if (opening && event.target === backdrop) finish();
  }, {signal});
  layer.addEventListener('animationcancel', event => {
    if (opening && (event.target === backdrop || event.target === stage || event.target === spread)) finish();
  }, {signal});
  reduced.addEventListener('change', event => { if (opening && event.matches) finish(); }, {signal});
  window.addEventListener('resize', measure, {signal});
  hero?.addEventListener('load', measure, {signal});
  window.addEventListener('pagehide', () => finish(false), {signal});

  const dismiss = () => finish();
  activeOpenings.set(root, dismiss);
  root.inert = true;
  root.after(layer);
  observer.observe(document.documentElement, {childList: true, subtree: true});
  layer.focus({preventScroll: true});
  return dismiss;
}
