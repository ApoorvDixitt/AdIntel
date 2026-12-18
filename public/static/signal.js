// Rotating wire sculpture. Depth-sorted cross sections keep the near face legible.
(() => {
  const canvas = document.querySelector('#signal');
  const ctx = canvas.getContext('2d');
  const toggle = document.querySelector('#motionToggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tau = 2 * Math.PI;
  let paused = reduced.matches, visible = true, frame = 0, phase = 0, previous = 0;
  function paint(time) {
    frame = 0;
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    if (!paused && previous) phase += Math.min(time - previous, 50) * .00016;
    previous = time;
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w*d) || canvas.height !== Math.round(h*d)) {
      canvas.width = Math.round(w*d); canvas.height = Math.round(h*d);
    }
    ctx.setTransform(d,0,0,d,0,0); ctx.clearRect(0,0,w,h);
    const size = Math.min(w*.345,h*.55);
    const rings = [];
    for (let i=0; i<96; i++) {
      const a=tau*i/96, turn=a+phase, depth=Math.sin(turn);
      const ring=[];
      for (let j=0; j<=32; j++) {
        const b=tau*j/32, twist=b+2*a;
        const radial=1+.32*Math.cos(twist)+.09*Math.sin(3*a);
        const x=radial*Math.cos(turn), z=radial*depth, y=.38*Math.sin(twist)+.21*Math.cos(2*a);
        ring.push([w*.50+size*(x*.95+y*.25),h*.51+size*(y*.92+z*.43-x*.23)]);
      }
      rings.push({ring,depth,hue:100+57*(1+Math.cos(a-.5))/2});
    }
    rings.sort((a,b)=>a.depth-b.depth);
    for (const {ring,depth,hue} of rings) {
      ctx.beginPath(); ring.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.strokeStyle='hsla('+hue+',87%,'+(56+10*depth)+'%,'+(.53+.30*depth)+')';
      ctx.lineWidth=.85+.38*depth; ctx.stroke();
    }
    if (!paused && visible && !document.hidden) frame=requestAnimationFrame(paint);
  }
  function refresh() {
    cancelAnimationFrame(frame); previous=0;
    toggle.textContent=paused?'▷':'Ⅱ';
    toggle.setAttribute('aria-label',paused?'Play animation':'Pause animation');
    toggle.title=toggle.getAttribute('aria-label');
    if (visible && !document.hidden) frame=requestAnimationFrame(paint);
  }
  toggle.onclick=()=>{paused=!paused;refresh()};
  reduced.addEventListener('change',()=>{paused=reduced.matches;refresh()});
  new ResizeObserver(refresh).observe(canvas);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()}).observe(canvas);
  document.addEventListener('visibilitychange',refresh);
  refresh();
})();
