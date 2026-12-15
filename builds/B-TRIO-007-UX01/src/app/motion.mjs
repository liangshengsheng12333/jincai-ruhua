const peelDuration=700;

function peelFrames() {
  const cover=[], curl=[], shadow=[];
  const polygon=points=>`polygon(${points.map(([x,y])=>`${(x*100).toFixed(2)}% ${(y*100).toFixed(2)}%`).join(',')})`;
  for (let i=0; i<=24; i++) {
    const offset=i/24;
    // In sheet coordinates, x - y is 1 at the upper right and -1 at the lower left.
    const front=1.012-2.047*offset;
    const lift=Math.sin(Math.PI*offset)**.8;
    const fold=.023+.23*lift;
    const edge=[], turn=[], cast=[];
    for (let j=0; j<=12; j++) {
      const x=-.4+j*.15;
      const bow=Math.max(0,1-((x-(1+front)/2)/.69)**2);
      const y=x-front-.082*lift*bow;
      edge.push([x,y]);
      turn.push([x,y+fold*(.37+.63*bow)]);
      cast.push([x,y-.11*lift*(.48+.52*bow)]);
    }
    const crease=`${(1+front+.065*lift)*50}%`;
    cover.push({offset,clipPath:polygon([[-.4,3],[1.4,3],...edge.slice().reverse()])});
    curl.push({offset,clipPath:polygon([...turn,...edge.slice().reverse()]),'--lotus-peel-crease':crease});
    shadow.push({offset,clipPath:polygon([...edge,...cast.reverse()]),'--lotus-peel-crease':crease,opacity:lift});
  }
  return {cover,curl,shadow};
}

// Effects run over the committed view. Removing them always reveals that view.
export function createMotion(engine,{onChange = () => {}} = {}) {
  let current = null;

  function end(run) {
    if (!run || run !== current) return false;
    current = null;
    for (const effect of run.effects) effect.cancel();
    run.cover?.remove();
    engine.unlock(run.token);
    onChange();
    return true;
  }

  function begin(label,setup) {
    const token = engine.lock();
    if (token === null) return false;
    const run = {token,label,effects:[]};
    current = run;
    const pending = [];
    function animate(node,frames,options) {
      const effect=node.animate(frames,options);
      run.effects.push(effect);
      pending.push(effect.finished);
    }
    try {
      setup(run,animate);
    } catch {
      Promise.allSettled(pending);
      end(run);
      return false;
    }
    Promise.all(pending).then(() => end(run), () => end(run));
    onChange();
    return true;
  }

  function play(images,{reduced = false,label = '正在显色'} = {}) {
    const layers = Array.from(images);
    if (current || reduced || !layers.length || layers.some(layer => typeof layer?.animate !== 'function'))
      return false;
    const duration = 160;
    const stagger = Math.min(duration,(500-duration)/Math.max(1,layers.length-1));
    return begin(label,(_run,animate)=>{
      for (const [i,layer] of layers.entries()) {
        animate(layer,[{opacity:0},{opacity:1}],{
          duration,delay:i*stagger,easing:'ease-out',fill:'backwards'
        });
      }
    });
  }

  function playPeel(sheet,{reduced = false,label = '正在揭纸'} = {}) {
    if (current || reduced || !sheet?.isConnected || typeof sheet.animate!=='function' ||
        !globalThis.CSS?.supports('clip-path','polygon(0 0, 100% 0, 0 100%)')) return false;
    const frames=peelFrames();
    const options={duration:peelDuration,easing:'cubic-bezier(.38,.08,.36,.98)',fill:'both'};
    return begin(label,(run,animate)=>{
      const holder=sheet.ownerDocument.createElement('div');
      holder.className='lotus-peel';
      holder.setAttribute('aria-hidden','true');
      run.cover=holder;
      for (const part of ['shadow','cover','curl']) {
        const layer=sheet.ownerDocument.createElement('div');
        layer.className=`lotus-peel-${part}`;
        holder.append(layer);
        animate(layer,frames[part],options);
      }
      sheet.append(holder);
    });
  }

  return {
    get active() { return current !== null; },
    get label() { return current?.label ?? ''; },
    play,
    playPeel,
    skip() { return end(current); }
  };
}
