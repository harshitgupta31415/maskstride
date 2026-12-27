// A small perspective renderer. All vertices are projected from world coordinates.
// Positive z points toward the camera. The two sites use different scene geometry.
(() => {
  "use strict";
  const canvas = document.querySelector("#flare");
  const hero = document.querySelector(".top");
  const lab = document.body.dataset.view === "lab";
  const toggle = document.getElementById("motion");
  const fallback = window.matchMedia("(prefers-reduced-motion: reduce)");
  const c = canvas.getContext("2d", { alpha: true });
  const PI = Math.PI, TAU = 2 * PI, sin = Math.sin, cos = Math.cos;
  const lens = 1120, R = 178;
  const scale = Math.min(1.65, devicePixelRatio || 1, innerWidth < 650 ? 1 : 1.4);
  canvas.width = Math.round(940 * scale);
  canvas.height = Math.round(800 * scale);
  c.scale(scale, scale);
  let seed = lab ? 1945 : 8791;
  function random() {
    seed = (Math.imul(1664525,seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  }
  let time = 0, previous = 0, raf = 0, paused = fallback.matches, visible = true;
  let tx = 0, ty = 0, px = 0, py = 0;
  const stars = Array.from({length: 920}, () => ({
    x: random()*1120-560, y: random()*950-475, z: random()*530-350,
    s: .3+random()**6*1.65, phase: random()*TAU
  }));
  const rocks = Array.from({length: 840}, () => ({
    r: 218+random()**1.4*195, phase: random()*TAU,
    y: (random()-.5)*38, s: .48+random()**6*2.2
  }));
  function glow(x,y,r,colors) {
    const g = c.createRadialGradient(x,y,0,x,y,r);
    for(const [k,v] of colors) g.addColorStop(k,v);
    c.fillStyle = g; c.fillRect(x-r,y-r,2*r,2*r);
  }
  function flare(x,y,s) {
    glow(x,y,s,[[0,"#fff6cc"],[.035,"#ffbf6f"],[.17,"#ff4c18c0"],[.5,"#f3200050"],[1,"#a0000000"]]);
  }
  function starfield() {
    c.globalCompositeOperation = "lighter";
    glow(0,0,449,[[0,"#ff2906"],[.31,"#aa0700"],[.56,"#530006"],[1,"#24000000"]]);
    glow(173,75,340,[[0,"#b41000bb"],[1,"#3a000000"]]);
    for(const v of stars){
      const depth = lens/(lens-v.z);
      const x = (v.x-47*px)*depth;
      const y = (v.y-45*py+7*sin(.35*time+v.phase))*depth;
      const size = depth*v.s;
      c.fillStyle = "rgba(255,137,100,"+(.42+.32*sin(1.2*time+v.phase))+")";
      c.fillRect(x,y,size,size);
    }
  }
  // Keplerian orbital rates, rotating orbital plane and perspective foreshortening.
  function rings(front) {
    const roll = -.43 + .145*sin(time*.46) + .29*px;
    const tilt = .277 + .12*sin(.67*time) + .16*py;
    const ct = cos(tilt), st = sin(tilt);
    c.save(); c.rotate(roll); c.globalCompositeOperation="lighter";
    const start = front ? .011 : PI+.011;
    for (let j=0; j<106; j++){
      const u=j/105, r=213+u*191;
      const rate = .98*(213/r)**1.5;
      const phase = time*rate + u*.5;
      const glowLane = (.13+.61*(1-u)**2)*(.5+.5*sin(3.2*j)**2);
      const light = .48+.42*cos(.52*j+time*1.1);
      c.strokeStyle = "rgba(255,55,14,"+(glowLane*(.27+light))+")";
      c.lineWidth = j%17 === 0 ? 1.5 : .72;
      c.beginPath();
      for(let i=0;i<=115;i++){
        const a=start + PI*i/115, x=r*cos(a), z=r*sin(a);
        const elevation=6*sin(a*3-phase*2+u*3)+3*cos(5*a+u*8+phase);
        const k=lens/(lens-z*ct+elevation*st);
        const sx=x*k, sy=(elevation*ct+z*st)*k;
        if(i===0) c.moveTo(sx,sy); else c.lineTo(sx,sy);
      }
      c.stroke();
    }
    for(const v of rocks) {
      const speed=.98*(213/v.r)**1.5;
      const a=v.phase+time*speed;
      const z=v.r*sin(a);
      if((z>=0)!==front) continue;
      const k=lens/(lens-z*ct+v.y*st);
      const x=v.r*cos(a)*k, y=(v.y*ct+z*st)*k;
      const a0=a-.025*v.s;
      const z0=v.r*sin(a0), k0=lens/(lens-z0*ct+v.y*st);
      c.beginPath();c.moveTo(v.r*cos(a0)*k0,(v.y*ct+z0*st)*k0); c.lineTo(x,y);
      c.strokeStyle=v.s>2?"#ffb34eab":"#ff511876"; c.lineWidth=v.s*k*.68; c.stroke();
      c.fillStyle="#ffb965";c.fillRect(x,y,v.s*k,v.s*k);
    }
    c.restore();
  }
  function planet(){
    rings(false);
    const radius=R*lens/Math.sqrt(lens*lens-R*R);
    c.save();
    c.globalCompositeOperation="source-over";
    c.beginPath(); c.arc(0,0,radius,0,TAU); c.clip();
    const g=c.createRadialGradient(-50,-68,13,0,0,radius);
    for(const [p,col] of [[0,"#160b10"],[.68,"#240609"],[.91,"#5f0906"],[.98,"#c7200b"],[1,"#ff9d5a"]])g.addColorStop(p,col);
    c.fillStyle=g;c.fillRect(-190,-190,380,380);
    c.globalCompositeOperation="lighter";
    // Animated surface meridians, cropped at the perspective horizon.
    const rot=time*.32+.6*px, pitch=.24+.18*py;
    c.rotate(-.28);
    for(let j=-28;j<=28;j++){
      const lat=j*PI/58;
      const y0=R*sin(lat), rr=R*cos(lat);
      let pen=false;
      c.beginPath();
      for(let i=0;i<=135;i++){
        const a=TAU*i/135+rot;
        const x=rr*cos(a), z0=rr*sin(a);
        const y=y0*cos(pitch)-z0*sin(pitch), z=z0*cos(pitch)+y0*sin(pitch);
        if(z < R*R/lens){pen=false;continue}
        const k=lens/(lens-z), sx=x*k, sy=y*k;
        if (pen) c.lineTo(sx,sy); else c.moveTo(sx,sy);
        pen=true;
        const v=sin(j*.36+2*i*.12)+cos(3*i*.026-j*.32)+sin(i*.213+j*.43);
        if(v>1.15) {
          c.fillStyle=v>2.28?"#ff7135ba":"#ff432663";
          c.fillRect(sx,sy,v*.84,v*.84);
        }
      }
      c.strokeStyle="#ff30181c"; c.lineWidth=.65; c.stroke();
    }
    c.restore();
    const angle=3.93+.27*sin(.48*time)+.18*px;
    c.globalCompositeOperation="lighter";
    flare(radius*cos(angle),radius*sin(angle),132+9*sin(time));
    glow(120,99,135,[[0,"#ff2f1477"],[1,"#dd210000"]]);
    rings(true);
  }
  // Two rotating, deforming 3D tori. Every ring is projected as its own polyline.
  function shell(side){
    const t=time, ax=side*(.73+.47*sin(.51*t))+.46*py;
    const ay=.5*t*side+.74*px+side*.87;
    const az=.48*side+.25*sin(.33*t);
    const cx=cos(ax), sx=sin(ax), cy=cos(ay), sy=sin(ay), cz=cos(az), sz=sin(az);
    const n=104, steps=164;
    for(let j=0;j<n;j++){
      const b=j*TAU/n;
      c.beginPath();
      let brightness=0;
      for(let i=0;i<=steps;i++){
        const a=i*TAU/steps;
        const r=157+29*sin(3*a+t*.87+side*.8)+10*cos(4*a-.3*t);
        const tube=57+18*cos(2*a-1.1*t+b);
        const x=(r+tube*cos(b))*cos(a);
        const y=(r+tube*cos(b))*sin(a);
        const z=tube*sin(b)+43*cos(2*a+.68*t+side);
        const ry=y*cx-z*sx, rz=y*sx+z*cx;
        const rx=x*cy+rz*sy, depth=rz*cy-x*sy;
        const k=lens/(lens-depth);
        const u=(rx*cz-ry*sz+side*(74+14*sin(t*.76)))*k;
        const v=(rx*sz+ry*cz+side*23*sin(.62*t))*k;
        if(i===0)c.moveTo(u,v);else c.lineTo(u,v);
        brightness+=k;
        if((i+8*j)%41===0) {
          const dot=(.95+.82*sin(8*a-2.1*t+4*b))*k;
          c.fillStyle=side>0?"#ff9c55bd":"#ff5e41be";
          c.fillRect(u,v,dot,dot);
        }
      }
      const energy=(.13+.21*(.5+.5*sin(b*4-1.3*t))**3)*((brightness/(steps+1))**3);
      c.strokeStyle="rgba("+(side>0?"255,64,14,":"255,28,13,")+Math.min(.8,energy)+")";
      c.lineWidth=j%16===0?1.3:.65; c.stroke();
    }
  }
  function render(){
    c.clearRect(0,0,940,800);c.save();
    c.translate(510+15*px,396+12*py+6*sin(.8*time));
    starfield();
    if(lab)planet();
    else {shell(-1);shell(1);glow(0,0,125,[[0,"#ff591dcc"],[1,"#ff000000"]]);}
    c.restore();
  }
  function frame(stamp){
    if(!previous)previous=stamp;
    if(stamp-previous>=31){
      time+=Math.min(.08,(stamp-previous)/1000); previous=stamp;
      px+=.11*(tx-px);py+=.11*(ty-py);
      render();
    }
    raf=requestAnimationFrame(frame);
  }
  function update(){
    cancelAnimationFrame(raf);
    previous=0;
    toggle.textContent=paused?"▶ Play motion":"Ⅱ Pause motion";
    toggle.setAttribute("aria-label",paused?"Play motion":"Pause motion");
    if(!paused && visible && !document.hidden)raf=requestAnimationFrame(frame);
  }
  toggle.onclick=()=>{paused=!paused;update()};
  fallback.addEventListener("change",e=>{paused=e.matches;update()});
  hero.addEventListener("pointermove",event=>{
    const rect=hero.getBoundingClientRect();
    tx=2*(event.clientX-rect.left)/rect.width-1;
    ty=2*(event.clientY-rect.top)/rect.height-1;
  });
  hero.addEventListener("pointerleave",()=>{tx=0;ty=0});
  document.addEventListener("visibilitychange",update);
  new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;update()}).observe(canvas);
  render();update();
})();
