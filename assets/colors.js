// App colors for BombaScope: Original, Flexoki Light, Flexoki Dark, Flexoki Auto (follows the phone).
// The radar and waterfall stay on a dark screen in every choice so they stay readable.
(function(){
 var KEY='bs-colors';
 var L='html[data-t="fl"] ', D='html[data-t="fd"] ';
 function both(sel,rule){return 'html[data-t] '+sel+'{'+rule+'}'}
 var css=[
  // Lens (camera view): keep it dark over the camera, switch to Flexoki accents
  'html[data-t]{--acc:#3AA99F;--warm:#D0A215;--hot:#D14D41;--ink:#CECDC3;--dim:#878580;--glass:rgba(16,15,15,.62)}',
  // Dashboard: shared
  both('.aurora','display:none'),
  both('.panel','backdrop-filter:none;-webkit-backdrop-filter:none'),
  both('canvas.scope,canvas.water','background:#100F0F;border-radius:12px'),
  // Flexoki light
  L+'body{color:#100F0F;background:#F2F0E5}',
  L+'.panel{background:#FFFCF0;border-color:#E6E4D9;box-shadow:0 1px 0 #DAD8CE,0 8px 24px rgba(16,15,15,.06)}',
  L+'.ptitle,'+L+'.stat i,'+L+'.scanline,'+L+'.empty-note,'+L+'.aprow .nm small,'+L+'.slider,'+L+'.sector div{color:#6F6E69}',
  L+'.clock{color:#403E3C}'+L+'h1 span,'+L+'.ptitle .live{color:#24837B}'+L+'.logo{border-color:#24837B;background:#FFFCF0}',
  L+'.badge{background:rgba(36,131,123,.1);color:#24837B;border-color:rgba(36,131,123,.5)}'+L+'.badge.sim{background:#FFE7CE;color:#BC5215;border-color:#BC5215}',
  L+'.st-EMPTY{color:#878580}'+L+'.st-STILL{color:#205EA6}'+L+'.st-MOTION{color:#24837B}'+L+'.st-ACTIVE{color:#BC5215}'+L+'.st-CALIBRATING{color:#5E409D}',
  L+'.confbar,'+L+'#calibBar{background:#E6E4D9}'+L+'.confbar div{background:linear-gradient(90deg,#24837B,#66800B,#BC5215)}',
  L+'#calibBox{color:#5E409D}'+L+'#calibBar div{background:#5E409D}',
  L+'.sector div{background:#F2F0E5}'+L+'.sector div i{background:#24837B}'+L+'.sector div.on{color:#100F0F;background:rgba(36,131,123,.15)}',
  L+'.aprow{border-color:#E6E4D9}'+L+'.dot{background:#B7B5AC}'+L+'.dot.conn{background:#24837B;box-shadow:none}',
  L+'#log .tm{color:#878580}'+L+'#log .alert{color:#24837B}'+L+'#log .anomaly-t{color:#AF3029}'+L+'#log .ok{color:#205EA6}',
  L+'.chip{border-color:rgba(36,131,123,.5);color:#24837B;background:rgba(36,131,123,.08)}'+L+'.chip.locked{border-color:#DAD8CE;color:#878580;background:#F2F0E5}',
  L+'button{color:#FFFCF0;background:#24837B;border-color:#24837B}'+L+'button:active{background:#1C6C66}'+L+'button.ghost{background:#F2F0E5;border-color:#DAD8CE;color:#100F0F}',
  L+'.slider input{accent-color:#24837B}'+L+'.limits{color:#575653}'+L+'.limits b{color:#100F0F}',
  L+'#overlay{background:rgba(242,240,229,.88)}'+L+'#overlay .card{background:#FFFCF0;border-color:#DAD8CE}'+L+'#overlay p{color:#575653}',
  L+'header a[href="lens.html"]{background:#24837B!important;color:#FFFCF0!important}',
  // Flexoki dark
  D+'body{color:#CECDC3;background:#100F0F}',
  D+'.panel{background:#1C1B1A;border-color:#282726;box-shadow:none}',
  D+'.ptitle,'+D+'.stat i,'+D+'.scanline,'+D+'.empty-note,'+D+'.aprow .nm small,'+D+'.slider,'+D+'.sector div{color:#878580}',
  D+'.clock{color:#B7B5AC}'+D+'h1 span,'+D+'.ptitle .live{color:#3AA99F}'+D+'.logo{border-color:#3AA99F;background:#1C1B1A}',
  D+'.badge{background:rgba(58,169,159,.12);color:#3AA99F;border-color:rgba(58,169,159,.5)}'+D+'.badge.sim{background:#40200D;color:#DA702C;border-color:#DA702C}',
  D+'.st-EMPTY{color:#6F6E69}'+D+'.st-STILL{color:#4385BE}'+D+'.st-MOTION{color:#3AA99F}'+D+'.st-ACTIVE{color:#DA702C}'+D+'.st-CALIBRATING{color:#8B7EC8}',
  D+'.confbar,'+D+'#calibBar{background:#282726}'+D+'.confbar div{background:linear-gradient(90deg,#3AA99F,#879A39,#DA702C)}',
  D+'#calibBox{color:#8B7EC8}'+D+'#calibBar div{background:#8B7EC8}',
  D+'.sector div{background:#282726}'+D+'.sector div i{background:#3AA99F}'+D+'.sector div.on{color:#CECDC3;background:rgba(58,169,159,.16)}',
  D+'.aprow{border-color:#282726}'+D+'.dot{background:#575653}'+D+'.dot.conn{background:#3AA99F;box-shadow:none}',
  D+'#log .tm{color:#6F6E69}'+D+'#log .alert{color:#3AA99F}'+D+'#log .anomaly-t{color:#D14D41}'+D+'#log .ok{color:#4385BE}',
  D+'.chip{border-color:rgba(58,169,159,.5);color:#3AA99F;background:rgba(58,169,159,.08)}'+D+'.chip.locked{border-color:#343331;color:#878580;background:#1C1B1A}',
  D+'button{color:#CECDC3;background:rgba(58,169,159,.16);border-color:#3AA99F}'+D+'button:active{background:rgba(58,169,159,.32)}'+D+'button.ghost{background:#282726;border-color:#343331;color:#CECDC3}',
  D+'.slider input{accent-color:#3AA99F}'+D+'.limits{color:#B7B5AC}'+D+'.limits b{color:#CECDC3}',
  D+'#overlay{background:rgba(16,15,15,.85)}'+D+'#overlay .card{background:#1C1B1A;border-color:#343331}'+D+'#overlay p{color:#B7B5AC}',
  D+'header a[href="lens.html"]{background:#3AA99F!important;color:#100F0F!important}'
 ].join('\n');
 var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
 var mq=window.matchMedia?matchMedia('(prefers-color-scheme: dark)'):null;
 var NAMES={'original':'Original','flexoki-light':'Flexoki Light','flexoki-dark':'Flexoki Dark','flexoki-auto':'Flexoki Auto'};
 var ORDER=['original','flexoki-light','flexoki-dark','flexoki-auto'];
 function get(){try{return localStorage.getItem(KEY)||'original'}catch(e){return 'original'}}
 function apply(){
  var c=get(),t=c==='flexoki-light'?'fl':c==='flexoki-dark'?'fd':c==='flexoki-auto'?(mq&&mq.matches?'fd':'fl'):'';
  if(t)document.documentElement.setAttribute('data-t',t);else document.documentElement.removeAttribute('data-t');
 }
 if(mq&&mq.addEventListener)mq.addEventListener('change',apply);
 apply();
 // A button that steps through the four choices
 window.BSColors={button:function(b){
  function lab(){b.textContent='Colors: '+NAMES[get()]}
  b.onclick=function(){var n=ORDER[(ORDER.indexOf(get())+1)%ORDER.length];try{localStorage.setItem(KEY,n)}catch(e){}apply();lab()};
  lab();
 }};
})();
