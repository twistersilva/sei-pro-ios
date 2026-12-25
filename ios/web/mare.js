/* Maré — comportamento visual. A comunicação com o SEI continua em popup.js. */
(() => {
 const $=q=>document.querySelector(q);
 const root=$('.mare'), scene=$('.scene'), mode=$('#desktop'), motion=$('#motion'), stage=$('.stage');
 const canvas=$('.scene canvas'), ctx=canvas.getContext('2d');
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 let moving=true,paused=false,frame,last=0,time=0,x=0,y=0,tx=0,ty=0,burst=-5;
 try{paused=localStorage.getItem('mare.pause')==='1'}catch{}
 const stars=Array.from({length:68},(_,i)=>[i*169.32%429,18+i*63.88%198,i%4*.34+.44]);
 const {sin,cos,PI}=Math;
 function paint(t){
  if(!ctx)return;
  ctx.setTransform(2,0,0,2,0,0);
  ctx.clearRect(0,0,430,245);
  ctx.globalCompositeOperation='lighter';
  for(let j=0;j<2;j++){
   for(let i=0;i<28;i++){
    const k=i/27,shift=12*sin(t*.73+j*3+k)+y*14;
    ctx.beginPath();
    if(!j){
     ctx.moveTo(-2,83+k*83+shift);
     ctx.bezierCurveTo(107+23*x,109+121*k-shift,138,253-53*k,238,136-shift);
     ctx.bezierCurveTo(322,43+k*152+shift,359+21*x,38+k*94-shift,432,87+k*76+shift);
    }else{
     ctx.moveTo(-2,144+55*k-shift);
     ctx.bezierCurveTo(68,40+k*130,144+x*28,80+94*k+shift,215,137);
     ctx.bezierCurveTo(335,190+k*86,356,155-63*k,434,166-65*k-shift);
    }
    ctx.strokeStyle='rgba(34,222,210,'+(i===0?.57:(.067+.12*(1-k)))+')';
    ctx.lineWidth=i===0?1.05:.6;ctx.stroke();
   }
  }
  for(const [a,b,r] of stars){
   const h=a+4*sin(t*.84+b)+x*6,v=b+7*cos(t*.64+a)+y*6;
   ctx.fillStyle='rgba(135,255,250,'+(.48+.38*sin(t*1.5+a))+')';
   ctx.beginPath();ctx.arc(h,v,r,0,PI*2);ctx.fill();
   if(r>1.4&&a%4<1){ctx.fillRect(h-.4,v-4,.8,8);ctx.fillRect(h-3,v-.42,6,.84)}
  }
  const progress=(t-burst)/.75;
  if(progress<1)for(let i=0;i<19;i++){
   const a=i*2.4,r=65+(135+i%4*12)*(1-(1-progress)**3);
   ctx.fillStyle='rgba(139,253,249,'+(1-progress)+')';ctx.beginPath();
   ctx.arc(215+cos(a)*r,126+sin(a)*r*.54,2.6*(1-progress)+.3,0,PI*2);ctx.fill();
  }
 }
 function loop(now){
  if(!moving||document.hidden)return;
  frame=requestAnimationFrame(loop);
  if(now-last<32)return;
  time+=Math.min(.06,(now-last)/1000);last=now;
  x+=(tx-x)*.18;y+=(ty-y)*.18;paint(time);
 }
 function refresh(){
  moving=!paused&&!reduce.matches;
  root.classList.toggle('still',!moving);
  const label=reduce.matches?'Movimento reduzido pelo sistema':moving?'Pausar animações':'Retomar animações';
  motion.title=label;motion.setAttribute('aria-label',label);motion.disabled=reduce.matches;
  motion.setAttribute('aria-pressed',String(moving));
  cancelAnimationFrame(frame);
  if(moving&&!document.hidden)frame=requestAnimationFrame(loop);
  else{burst=-5;x=y=tx=ty=0;paint(time);root.getAnimations?.({subtree:true}).forEach(a=>a.cancel())}
 }
 motion.onclick=()=>{paused=!paused;try{localStorage.setItem('mare.pause',paused?'1':'0')}catch{}refresh()};
 reduce.addEventListener('change',refresh);document.addEventListener('visibilitychange',refresh);
 refresh();
 const ease='cubic-bezier(.23,1,.32,1)';
 function play(el,frames,duration=380,delay=0){
  if(moving&&el.animate)return el.animate(frames,{duration,easing:ease,delay,fill:'backwards'});
 }
 function sync(){
  const on=mode.getAttribute('aria-checked')==='true'&&!$('#width-options').hidden;
  const changed=on!==root.classList.contains('on');
  root.classList.toggle('on',on);scene.setAttribute('aria-disabled',String(mode.disabled));
  if(changed&&moving){
   burst=time;
   play($('.seal'),[{transform:'scale(.62)'},{transform:'scale(1.18)',offset:.5},{transform:'scale(1)'}],530,100);
   play($('.slip'),[{transform:'translateY(0)'},{transform:'translateY(-19px)',offset:.38},{transform:'translateY(0)'}],650);
   if(on)play($('#width-options'),[{opacity:0,transform:'translateY(-7px)'},{opacity:1,transform:'none'}],290);
  }
 }
 sync();
 const watch=new MutationObserver(sync);watch.observe(mode,{attributes:true});watch.observe($('#width-options'),{attributes:true});
 let start=null;
 scene.onpointerdown=e=>{if(e.isPrimary&&e.button===0)start=[e.clientX,e.clientY]};
 scene.onpointermove=e=>{
  if(!moving)return;
  const b=scene.getBoundingClientRect();
  tx=(e.clientX-b.left)/b.width*2-1;ty=(e.clientY-b.top)/b.height*2-1;
  stage.style.setProperty('--ry',tx*14+'deg');stage.style.setProperty('--rx',-ty*11+'deg');
 };
 scene.onpointerup=e=>{
  if(!start||!e.isPrimary)return;
  const dx=e.clientX-start[0],dy=e.clientY-start[1];start=null;
  if(Math.abs(dy)>32||mode.disabled)return;
  if(Math.abs(dx)<14||(Math.abs(dx)>32&&(dx>0)!==root.classList.contains('on')))mode.click();
 };
 scene.onpointerleave=scene.onpointercancel=()=>{start=null;tx=ty=0;stage.removeAttribute('style')};
 $('#width').addEventListener('change',()=>play($('.float .folder .slip'),[{transform:'translateY(-16px)'},{transform:'none'}],480));
 document.querySelectorAll('.cards a').forEach((card,i)=>{
  play(card,[{opacity:.1,transform:'translateY(22px)'},{opacity:1,transform:'translateY(0)'}],400,55*i);
  card.onpointermove=e=>{if(moving)card.style.setProperty('--shine',e.clientX-card.getBoundingClientRect().left+'px')};
  card.onpointerdown=e=>{
   if(!moving)return;
   const b=card.getBoundingClientRect(),wave=document.createElement('i');wave.className='wave-tap';
   wave.style.left=e.clientX-b.left-8+'px';wave.style.top=e.clientY-b.top-8+'px';card.append(wave);
   play(wave,[{transform:'scale(.3)',opacity:.9},{transform:'scale(38)',opacity:0}],570);
   setTimeout(()=>wave.remove(),610);
   play(card.querySelector('.mainicon'),[{transform:['translateY(5px)','rotate(-17deg)','rotate(65deg)'][i]},{transform:'none'}],450);
  };
 });
})();
