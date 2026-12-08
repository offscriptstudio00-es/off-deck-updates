'use strict';
(() => {
 const pet=document.getElementById('pet'), bubble=document.getElementById('bubble');
 const messages={happy:'¡Qué alegría!',dance:'¡A bailar!',sleep:'Zzz…',idle:'¡Hola!',walk:'Voy a dar una vuelta'};
 const pets=['robot','ghost','fox','cat','slime','dragon','penguin','frog','owl'];
 function setPet(type){const petType=pets.includes(type)?type:'robot';pet.querySelector('.pet-sprite').style.backgroundImage=`url(assets/pets/${petType}-idle.png)`;pet.dataset.pet=petType;}
 setPet('robot');
 window.offi.onPet(setPet);
 let drag=null, timer=0;
 function react(action){pet.className='pet '+(action||'idle');bubble.textContent=messages[action]||'¡Hola!';pet.classList.add('talk');clearTimeout(timer);timer=setTimeout(()=>{pet.classList.remove('talk');if(action!=='walk')pet.className='pet idle';},2600);}
 window.offi.onMotion(react);
 // Reacciones de OFFI 2.0 (música, CPU, notas, hambre…) que manda el agente
 function say(msg,anim){const a=anim==='groove'?'dance':['happy','dance','sleep','walk'].includes(anim)?anim:(anim==='eat'?'happy':anim==='sweat'||anim==='sad'?'idle':'happy');pet.className='pet '+a+' talk';bubble.textContent=msg;clearTimeout(timer);timer=setTimeout(()=>{pet.classList.remove('talk');pet.className=life&&life.sleeping?'pet sleep':'pet idle';},3200);}
 let life=null;
 window.offi.onSay&&window.offi.onSay(r=>r&&say(r.msg,r.anim));
 window.offi.onLife&&window.offi.onLife(l=>{life=l;if(l.sleeping&&!pet.classList.contains('talk'))pet.className='pet sleep';});
 pet.addEventListener('pointerdown',e=>{drag={x:e.screenX,y:e.screenY,moved:false};pet.setPointerCapture(e.pointerId);});
 pet.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.screenX-drag.x,dy=e.screenY-drag.y;if(!drag.moved&&Math.abs(dx)+Math.abs(dy)<4)return;drag.moved=true;drag.x=e.screenX;drag.y=e.screenY;window.offi.move(window.screenX+dx,window.screenY+dy);});
 pet.addEventListener('pointerup',()=>{const moved=drag&&drag.moved;drag=null;if(!moved&&window.offi.act)window.offi.act('pet');else react('happy');});
 pet.addEventListener('dblclick',()=>react('dance'));
 pet.addEventListener('contextmenu',e=>{e.preventDefault();window.offi.act?window.offi.act('feed'):react('sleep');});
 setTimeout(()=>react('happy'),900);
})();
