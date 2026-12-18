// A Fibonacci sphere and three inclined particle orbits. Depth controls dot brightness.
(() => {
  const canvas = document.querySelector('#scanField'), ctx = canvas.getContext('2d');
  const button = document.querySelector('#scanToggle'), motion = matchMedia('(prefers-reduced-motion: reduce)');
  const points = [], tau = Math.PI * 2;
  for (let i = 0; i < 800; i++) {
    const y = 1 - (i + .5) / 400, r = Math.sqrt(1 - y*y), a = i * 2.399963;
    points.push([r*Math.cos(a),y,r*Math.sin(a)]);
  }
  let frame = 0, visible = false, paused = motion.matches, phase = 0, previous = 0;
  function draw(time) {
    frame = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || !visible || document.hidden) return;
    if (!paused && previous) phase += Math.min(time-previous,50)*.00055;
    previous=time;
    const d=Math.min(devicePixelRatio,2), radius=Math.min(w*.26,h*.31);
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);}
    ctx.setTransform(d,0,0,d,w*d*.5,h*d*.51);ctx.clearRect(-w,-h,w*2,h*2);
    const a=phase*.6, cs=Math.cos(a), sn=Math.sin(a);
    for(const [x,y,z] of points){
      const depth=x*sn+z*cs, px=x*cs-z*sn, scan=Math.max(0,1-Math.abs(y-.82*Math.sin(phase*1.6))*9);
      ctx.fillStyle=scan>.1?'#d9ff91':'#6ae9b4';
      ctx.globalAlpha=.15+.49*(depth+1)/2+.32*scan;
      const size=.85+(depth+1)*.45+scan;
      ctx.fillRect(px*radius,(y*.96+depth*.27)*radius,size,size);
    }
    ctx.globalAlpha=1;
    for(let orbit=0;orbit<3;orbit++){
      const tilt=-.48+orbit*.49, ct=Math.cos(tilt), st=Math.sin(tilt), r=radius*(1.46+orbit*.13);
      const pos=t=>{const x=Math.cos(t)*r,y=Math.sin(t)*r*(.22+orbit*.04);return [x*ct-y*st,x*st+y*ct];};
      ctx.save();ctx.rotate(tilt);ctx.strokeStyle='#73cc9839';ctx.lineWidth=1;
      ctx.beginPath();ctx.ellipse(0,0,r,r*(.22+orbit*.04),0,0,tau);ctx.stroke();ctx.restore();
      const head=phase*(1.3+orbit*.34)+orbit*2.4;
      for(let j=0;j<39;j++){
        const [x,y]=pos(head-j*.027);ctx.fillStyle=orbit===1?'#bafc74':'#87f4dc';ctx.globalAlpha=(1-j/39)**2;
        ctx.beginPath();ctx.arc(x,y,(1-j/42)*(j===0?3.5:2),0,tau);ctx.fill();
      }
      ctx.globalAlpha=1;
    }
    if(!paused)frame=requestAnimationFrame(draw);
  }
  function refresh(){cancelAnimationFrame(frame);previous=0;button.textContent=paused?'▷':'Ⅱ';button.setAttribute('aria-label',paused?'Play scan animation':'Pause scan animation');frame=requestAnimationFrame(draw);}
  button.onclick=()=>{paused=!paused;refresh();};
  motion.addEventListener('change',()=>{paused=motion.matches;refresh();});
  new ResizeObserver(refresh).observe(canvas);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh();}).observe(canvas);
  document.addEventListener('visibilitychange',refresh);
})();
