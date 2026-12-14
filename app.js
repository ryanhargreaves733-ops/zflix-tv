/*
 * Zflix for Hisense VIDAA. A plain web app that runs as a home-screen tile in the TV's own app engine (Chrome 111
 * class, 1280×720 CSS pixels), driven entirely by the remote. No server: it talks straight to Google Drive and TMDB.
 *  - Sign-in: the TV shows a 10-digit code; the Zflix phone app signs in to Google and sends the result here sealed
 *    with that code (AES-GCM, same scheme as the Fire TV link) through the ntfy.sh relay, which only sees ciphertext.
 *  - Library: the phone/Fire TV apps keep a copy of the scanned library + TMDB data in the account's hidden app storage
 *    ("zflix-library.json"); this app reads it, so it needs no scanner of its own.
 *  - Watch state, profiles and My List come from the same synced file the other apps use ("zflix-sync.json").
 *  - Playback: the TV's own player streams the file from Drive. It plays MP4 and many MKVs; files it can't open say so.
 */
'use strict';
var API='https://www.googleapis.com/drive/v3/',UP='https://www.googleapis.com/upload/drive/v3/files/',TM='https://api.themoviedb.org/3/',IMG='https://image.tmdb.org/t/p/';
var KEY={L:37,U:38,R:39,D:40,OK:13,BACK:[8,27,461,10009,166],PLAY:[415,250,179],PAUSE:[19],PP:[10252,463],FF:[417,228],RW:[412,227],STOP:[413],RED:403,GREEN:404,YELLOW:405,BLUE:406};
function inK(k,list){return list.indexOf(k)>=0}
var S={auth:get('auth')||null,lib:null,libFile:null,sync:null,syncFile:null,pid:get('pid')||'',titles:[],byId:{},page:'home',dirty:false,stream:[]};
function get(k){try{return JSON.parse(localStorage.getItem('zf_'+k))}catch(e){return null}}
function put(k,v){try{localStorage.setItem('zf_'+k,JSON.stringify(v))}catch(e){}}
function $(s,r){return (r||document).querySelector(s)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
var app=$('#app'),video=$('#video'),pl=$('#player');
// Playback: Google refuses a sign-in inside a video address, so the player asks for v/<file> and the service worker
// (sw.js, running inside this TV's browser) fetches it from Drive with the sign-in header. No server in between.
var SWP=null;
function swReady(){if(SWP)return SWP;
 if(!('serviceWorker' in navigator))return Promise.reject(new Error('this TV\'s browser can\'t run the Zflix player helper'));
 navigator.serviceWorker.addEventListener('message',function(e){if(e.data&&e.data.type==='zf-log'){report('sw: '+e.data.msg);return}if(!e.data||e.data.type!=='zf-token'||!e.ports[0])return;var port=e.ports[0];
  token(e.data.force).then(function(t){port.postMessage({t:t})}).catch(function(err){port.postMessage({err:err.message})})});
 SWP=navigator.serviceWorker.register('sw.js').then(function(){return navigator.serviceWorker.ready}).then(function(){
  if(navigator.serviceWorker.controller)return;
  return new Promise(function(res){navigator.serviceWorker.addEventListener('controllerchange',res);setTimeout(res,4000)})}).then(function(){
  if(!navigator.serviceWorker.controller)throw new Error('the player helper didn\'t start. Close Zflix and open it again')});
 SWP.catch(function(){SWP=null});return SWP}
function giveToken(tok){var c=navigator.serviceWorker&&navigator.serviceWorker.controller;if(c)c.postMessage({t:tok});return tok}
// error reports go to a private ntfy channel so problems on a TV (which has no console) can be seen; never tokens
var DEV=(navigator.userAgent.match(/\(([^)]*)\)/)||['',''])[1].slice(0,60);
function report(msg){try{console.log('zflix: '+msg);if(ZF.logTopic)fetch('https://ntfy.sh/'+ZF.logTopic,{method:'POST',body:String(msg).slice(0,900)+' | '+DEV}).catch(function(){})}catch(e){}}
window.addEventListener('error',function(e){report('error: '+e.message+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)});
window.addEventListener('unhandledrejection',function(e){report('promise: '+(e.reason&&e.reason.message||e.reason))});
// ------------------------------------------------------------------ themes (same 7 as the phone and Fire TV apps, Themes.java)
var THEMES={original:['Original','#141414','#232323','#f26a1b'],pink:['Pink','#281521','#402336','#ff82bd'],bubblegum:['Bubblegum','#10172b','#1b2442','#ff61b8','#47d1ff','bubblegum_bg.jpg',.59],
 spiderman:['Spider-Man','#070a14','#101830','#e62429','#2f6bff','spiderman_bg.jpg',.92],softpink:['Soft Pink','#000000','#0d0709','#ffb3d1'],purplehaze:['Purple Haze','#120a1f','#241240','#b266ff','#8bd450',['#2a1050','#0e0718']],
 aurora:['Aurora','#051a20','#0b2c30','#2de2c8','#7dff8a',['#04202a','#0a4a36']]};
var THEME_ORDER=['original','pink','bubblegum','spiderman','softpink','purplehaze','aurora'];
function themeName(){var n=get('theme');return THEMES[n]?n:'original'}
function mix(hex,w,f){var a=parseInt(hex.slice(1),16),b=parseInt(w.slice(1),16),o=0;for(var i=0;i<3;i++){var sh=16-8*i,x=a>>sh&255,y=b>>sh&255;o=o<<8|Math.round(x+(y-x)*f)}return '#'+(0x1000000+o).toString(16).slice(1)}
function applyTheme(){var t=THEMES[themeName()],r=document.documentElement.style;
 r.setProperty('--bg',t[1]);r.setProperty('--bgf2',t[1]+'f2');r.setProperty('--bg0',t[1]+'00');r.setProperty('--panel',t[2]);r.setProperty('--acc',t[3]);r.setProperty('--accl',mix(t[3],'#ffffff',.45));r.setProperty('--acc2',t[4]||t[3]);
 // Bubblegum and Spider-Man have a picture behind everything, Purple Haze and Aurora a gradient, like the phone app
 var bg=t[1];if(typeof t[5]==='string')bg='linear-gradient('+t[1]+(Math.round((1-t[6])*255)+256).toString(16).slice(1)+','+t[1]+(Math.round((1-t[6])*255)+256).toString(16).slice(1)+'),url('+t[5]+') center/cover no-repeat,'+t[1];else if(t[5])bg='linear-gradient(135deg,'+t[5][0]+','+t[5][1]+')';
 document.body.style.background=bg}
applyTheme();
// ------------------------------------------------------------------ full screen when opened from the TV browser (a home-screen bookmark)
// The TV browser only allows full screen after a button press. So when Zflix is opened from a browser bookmark it shows
// "Press OK for full screen", and that first press switches it on (and does nothing else). Opened as an app (from Home
// Assistant, ?app=1) it is already full screen and shows no hint.
var APPMODE=/[?&]app=1/.test(location.search);
function isFull(){return !!(document.fullscreenElement||document.webkitFullscreenElement)}
function needFull(){return !APPMODE&&!isFull()&&!goFull.no}
function goFull(){var d=document.documentElement,f=d.requestFullscreen||d.webkitRequestFullscreen||d.webkitRequestFullScreen;if(!f){goFull.no=true;fsHint();report('fullscreen: not offered by this browser');return}
 try{var p=f.call(d);if(p&&p.then)p.then(null,function(e){report('fullscreen refused: '+e.message)})}catch(e){report('fullscreen threw: '+e.message)}}
function fsHint(){var h=$('#fshint');if(!h){h=document.createElement('div');h.id='fshint';h.innerHTML='Press <b>OK</b> for full screen';document.body.appendChild(h)}h.style.display=needFull()?'block':'none'}
['fullscreenchange','webkitfullscreenchange'].forEach(function(n){document.addEventListener(n,function(){fsHint();fit()})});
// the layout is 1280×720; a browser window of another size gets it scaled to fit
function fit(){var w=innerWidth,h=innerHeight,b=document.body.style;if(w===1280&&h===720){b.transform='';return}var k=Math.min(w/1280,h/720);b.transform='translate('+Math.round((w-1280*k)/2)+'px,'+Math.round((h-720*k)/2)+'px) scale('+k+')'}
window.addEventListener('resize',fit);fit();fsHint();
function toast(m,ms){var t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(function(){t.style.display='none'},ms||2800)}

// ------------------------------------------------------------------ Google sign-in + Drive
function token(force){
 var a=S.auth;if(!a)return Promise.reject(new Error('Not linked'));
 if(!force&&a.access&&Date.now()<a.exp-90000)return Promise.resolve(a.access);
 var body='client_id='+encodeURIComponent(a.clientId)+'&client_secret='+encodeURIComponent(a.clientSecret)+'&refresh_token='+encodeURIComponent(a.refresh)+'&grant_type=refresh_token';
 return fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body}).then(function(r){return r.json().then(function(j){
  if(!r.ok){if(j.error==='invalid_grant'){S.auth=null;put('auth',null);showLink('Google ended this TV\'s sign-in. Link it again from the phone.');}throw new Error(j.error_description||j.error||'Sign-in failed')}
  a.access=j.access_token;a.exp=Date.now()+(j.expires_in||3600)*1000;put('auth',a);return a.access})})}
function drive(path,opts,again){opts=opts||{};return token(again).then(function(t){var h=opts.headers||{};h.Authorization='Bearer '+t;opts.headers=h;return fetch(path.indexOf('http')===0?path:API+path,opts)}).then(function(r){if(r.status===401&&!again)return drive(path,opts,true);return r})}
function appFile(name){return drive('files?spaces=appDataFolder&pageSize=5&fields=files(id,modifiedTime)&q='+encodeURIComponent("name='"+name+"'")).then(function(r){return r.json()}).then(function(j){return (j.files||[])[0]||null})}
function readFile(id){return drive('files/'+id+'?alt=media').then(function(r){if(!r.ok)throw new Error('Drive '+r.status);return r.json()})}

// ------------------------------------------------------------------ linking (code on screen, sign-in from the phone)
function hex(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=('0'+a[i].toString(16)).slice(-2);return s}
function sha(text){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))}
function openSeal(code,sealed){var raw=Uint8Array.from(atob(sealed.replace(/\s+/g,'')),function(c){return c.charCodeAt(0)});
 return sha('zflix-link:'+code).then(function(k){return crypto.subtle.importKey('raw',k,'AES-GCM',false,['decrypt'])}).then(function(key){return crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12)},key,raw.slice(12))}).then(function(p){return new TextDecoder().decode(p)})}
var es=null;
function showLink(msg){
 closePlayer(true);if(es){es.close();es=null}
 var d=new Uint32Array(3);crypto.getRandomValues(d);var code=(String(d[0]%100000).padStart(5,'0')+String(d[1]%100000).padStart(5,'0'));
 app.innerHTML='<div class="link"><div class="logo"><span class="z">Z</span>FLIX</div><h2>'+esc(msg||'Link this TV to your Google Drive')+'</h2><p><b>iPhone or any phone:</b> open <b>'+esc(ZF.linkPage)+'</b> in the browser and type this code.<br><b>Android:</b> Zflix → Settings → <b>Watch on a Hisense TV (VIDAA)</b>, type this code and tap Link.</p><div class="code">'+code.slice(0,5)+' '+code.slice(5)+'</div><p id="lst">Waiting for your phone…</p></div>';
 V={rows:[],r:0,c:[]};
 sha('zflix-topic:'+code).then(function(h){var topic='zflix-'+hex(h).slice(0,24);es=new EventSource('https://ntfy.sh/'+topic+'/sse?since=15m');
  es.onmessage=function(e){var m;try{m=JSON.parse(e.data)}catch(x){return}if(m.event!=='message'||!m.message)return;$('#lst')&&($('#lst').textContent='Got it — signing in…');
   openSeal(code,m.message).then(function(txt){var p=JSON.parse(txt);
    var body='code='+encodeURIComponent(p.authCode)+'&client_id='+encodeURIComponent(p.clientId)+'&client_secret='+encodeURIComponent(p.clientSecret)+'&redirect_uri='+encodeURIComponent(p.redirect)+'&grant_type=authorization_code&code_verifier='+encodeURIComponent(p.verifier);
    return fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body}).then(function(r){return r.json().then(function(j){if(!r.ok||!j.refresh_token)throw new Error(j.error_description||j.error||'Google did not return a sign-in');
     S.auth={clientId:p.clientId,clientSecret:p.clientSecret,refresh:j.refresh_token,access:j.access_token,exp:Date.now()+(j.expires_in||3600)*1000,account:p.account,settings:p.settings||{}};put('auth',S.auth);es.close();es=null;start()})})
   }).catch(function(err){$('#lst')&&($('#lst').textContent='That didn\'t work: '+err.message+'. Try linking again.')})};
  es.onerror=function(){$('#lst')&&($('#lst').textContent='Waiting for your phone… (reconnecting)')}});
}

// ------------------------------------------------------------------ library
function metaFor(x){var m=S.lib.matches||{};var mm=m['id:'+x.id]||m[x.key];if(!mm||mm.none)return null;return (S.lib.meta||{})[(mm.type==='movie'?'m':'t')+mm.id]||null}
function watchMap(){var w=S.sync&&S.sync.watch&&S.sync.watch[S.pid];return w||{}}
function img(path,size){return path?IMG+size+path:''}
function build(){
 var lib=S.lib.library||{},w=watchMap(),T=[],byId={};
 (lib.movies||[]).forEach(function(x){var m=metaFor(x);var files=(x.files||[]).slice();if(!files.length)return;
  // the TV's player only does H.264 in MP4, so prefer a playable copy (e.g. the converted "x264 … Roku.mp4") over MKV/HEVC
  files.sort(function(a,b){return tvOK(b)-tvOK(a)||(b.ext==='mp4')-(a.ext==='mp4')||(b.size||0)-(a.size||0)});
  var t=base(x,m,'movie');t.files=files;var best=null,bid=files[0].id;files.forEach(function(f){var p=w[f.id];if(p&&!p.gone&&(!best||p.at>best.at)){best=p;bid=f.id}});
  t.play=bid;if(best){t.lastAt=best.at;t.done=!!best.done;t.pos=best.pos||0;t.dur=best.dur||0;if(!t.done&&t.pos>30000){t.started=true;t.prog=t.dur?Math.min(1,t.pos/t.dur):.05}}
  T.push(t);byId[t.id]=t});
 (lib.shows||[]).forEach(function(x){var m=metaFor(x);var t=base(x,m,'show');var ms=m&&m.seasons||{};var flat=[];
  t.seasons=(x.seasons||[]).map(function(se){var sm=ms[String(se.n)]||{},em=sm.episodes||{};return {n:se.n,name:sm.name||se.name||('Season '+se.n),eps:(se.episodes||[]).map(function(e){var x2=em[String(e.e)]||{};var p=w[e.id];var ep={id:e.id,s:se.n,e:e.e,title:x2.name||e.title||('Episode '+e.e),ov:x2.overview||'',still:x2.still?img(x2.still,'w300'):'',ext:e.ext,codec:e.codec,pos:p&&p.pos||0,dur:p&&p.dur||0,at:p&&p.at||0,done:!!(p&&p.done)};flat.push(ep);return ep})}}).filter(function(s){return s.eps.length});
  if(!flat.length)return;var last=null;flat.forEach(function(e){if(e.at&&(!last||e.at>last.at))last=e});
  var next=flat[0];if(last){t.lastAt=last.at;if(!last.done)next=last;else{var i=flat.indexOf(last);next=flat[i+1]||null}}
  t.flat=flat;t.next=next;t.started=!!(last&&next);t.done=!!(last&&!next);if(next){t.play=next.id;t.label=(next.pos>30000&&!next.done?'Resume':'Play')+' S'+next.s+':E'+next.e;t.prog=next.dur&&next.pos?Math.min(1,next.pos/next.dur):0}else{t.play=flat[0].id;t.label='Watch again'}
  T.push(t);byId[t.id]=t});
 S.titles=T;S.byId=byId;
 var list=S.sync&&S.sync.lists&&S.sync.lists[S.pid]||{};T.forEach(function(t){var l=list[t.id];t.inList=!!(l&&l.on)});
}
function base(x,m,type){return {id:x.id,type:type,raw:x,meta:m,title:m&&m.title||x.title,year:m&&m.year||x.year||0,overview:m&&m.overview||'',genres:m&&m.genres||[],rating:m&&m.vote||0,cert:m&&m.cert||'',runtime:m&&m.runtime||0,cast:m&&m.cast||[],director:m&&(m.director||m.creator)||'',poster:m&&m.poster?img(m.poster,'w342'):'',backdrop:m&&m.backdrop?img(m.backdrop,'w780'):'',added:x.added||0,quality:x.quality||'',collection:x.collection&&x.collection.name||'',label:'Play'}}

function rowsFor(page){
 var T=S.titles,rows=[],pool=page==='movies'?T.filter(function(t){return t.type==='movie'}):page==='tv'?T.filter(function(t){return t.type==='show'}):T;
 function by(k,dir){return function(a,b){return dir*((a[k]>b[k])-(a[k]<b[k]))}}
 if(page==='collections'){var c={};T.forEach(function(t){if(t.collection)(c[t.collection]=c[t.collection]||[]).push(t)});Object.keys(c).sort().forEach(function(k){if(c[k].length>=2)rows.push({title:k,items:c[k].sort(by('year',1))})});return rows}
 var cont=pool.filter(function(t){return t.started&&!t.done}).sort(by('lastAt',-1));if(cont.length)rows.push({title:'Continue watching',items:cont});
 var lst=pool.filter(function(t){return t.inList});if(lst.length)rows.push({title:'My List',items:lst});
 rows.push({title:'Recently added',items:pool.slice().sort(by('added',-1)).slice(0,30)});
 if(page==='home'){var tv=T.filter(function(t){return t.type==='show'});if(tv.length)rows.push({title:'TV shows',items:tv.sort(by('title',1))});
  S.stream.forEach(function(r){rows.push(r)})}
 var g={};pool.forEach(function(t){t.genres.forEach(function(x){(g[x]=g[x]||[]).push(t)})});
 Object.keys(g).sort(function(a,b){return g[b].length-g[a].length}).filter(function(k){return g[k].length>=4}).slice(0,page==='home'?6:12).forEach(function(k){rows.push({title:k,items:g[k].sort(by('rating',-1))})});
 rows.push({title:page==='tv'?'All shows A–Z':'All movies A–Z',items:(page==='home'?T.filter(function(t){return t.type==='movie'}):pool).slice().sort(by('title',1))});
 var again=pool.filter(function(t){return t.done});if(again.length)rows.push({title:'Watch it again',items:again.sort(by('lastAt',-1))});
 return rows.filter(function(r){return r.items.length});
}

// ------------------------------------------------------------------ remote-driven focus
// The current view registers rows of focusable elements (data-r/data-c in the markup) with an action each.
var V={rows:[],r:0,c:[],acts:{},onBack:null,onMove:null};
function mount(html,acts,opts){opts=opts||{};app.innerHTML=html;V={rows:[],r:opts.r||0,c:[],acts:acts||{},onBack:opts.onBack||null,onMove:opts.onMove||null};
 var els=app.querySelectorAll('[data-r]');for(var i=0;i<els.length;i++){var e=els[i],r=+e.getAttribute('data-r'),c=+e.getAttribute('data-c');(V.rows[r]=V.rows[r]||[])[c]=e}
 V.rows=V.rows.filter(function(x){return x&&x.length});V.c=V.rows.map(function(){return 0});if(opts.c!=null)V.c[V.r]=opts.c;paint();backBtn()}
// Bookmark mode: the remote's Back closes the TV Browser, so every page has an on-screen Back button
function backBtn(){if(APPMODE)return;var b=$('#bk');if(!b){b=document.createElement('div');b.id='bk';b.innerHTML='&#8249; Back';document.body.appendChild(b)}
 b.style.display=!boot.on&&!P.open&&(V.onBack||S.page!=='home')?'block':'none'}
function cur(){var row=V.rows[V.r];return row?row[Math.min(V.c[V.r]||0,row.length-1)]:null}
function paint(){var f=app.querySelectorAll('.f');for(var i=0;i<f.length;i++)f[i].classList.remove('f');var e=cur();if(!e)return;e.classList.add('f');
 // keep the focused card in view: slide its track sideways and the row list up/down
 var track=e.closest('.track');if(track){var x=Math.max(0,e.offsetLeft-160);track.style.transform='translateX('+(-x)+'px)'}
 var rin=e.closest('.rowsin');if(rin){var row=e.closest('.row');rin.style.transform='translateY('+(-Math.max(0,row.offsetTop-10))+'px)'}
 var gin=e.closest('.gin');if(gin){gin.style.transform='translateY('+(-Math.max(0,e.offsetTop-20))+'px)'}
 var eps=e.closest('.epsin');if(eps){eps.style.transform='translateY('+(-Math.max(0,e.offsetTop-20))+'px)'}
 if(V.onMove)V.onMove(e)}
function move(dr,dc){if(!V.rows.length)return;if(dr){var n=V.r+dr;if(n<0||n>=V.rows.length)return;V.r=n}if(dc){var row=V.rows[V.r];var c=Math.min(V.c[V.r]||0,row.length-1)+dc;if(c<0||c>=row.length)return;V.c[V.r]=c}paint()}
function act(){var e=cur();if(!e)return;var a=V.acts[e.getAttribute('data-a')];if(a)a(e)}

function onKey(k){if(P.open){P.key(k);return true}
 if(k===KEY.U){move(-1,0)}else if(k===KEY.D){move(1,0)}else if(k===KEY.L){move(0,-1)}else if(k===KEY.R){move(0,1)}else if(k===KEY.OK){act()}
 else if(inK(k,KEY.BACK)){if(V.onBack)V.onBack();else if(S.page!=='home')go('home');else{try{window.close()}catch(e){}}}
 else return false;return true}
document.addEventListener('keydown',function(ev){var k=ev.keyCode;if(needFull()&&!inK(k,KEY.BACK)){ev.preventDefault();goFull();return}
 if(k>=37&&k<=40)lockPtr.keyAt=Date.now();if(inK(k,KEY.BACK))trapBack.keyAt=Date.now();
 if(onKey(k))ev.preventDefault()},true);
// TV Browser (bookmark): the remote's arrows move a mouse pointer, and the pointer at the top edge brings back the
// address bar. Pointer lock hides the pointer and keeps it still; its movements become arrow presses instead.
function lockPtr(){if(APPMODE||lockPtr.no||document.pointerLockElement)return;var d=document.documentElement;if(!d.requestPointerLock){lockPtr.no=true;report('pointerlock: not offered');return}
 try{var p=d.requestPointerLock();if(p&&p.then)p.then(null,function(e){report('pointerlock refused: '+e.message)})}catch(e){report('pointerlock threw: '+e.message)}}
lockPtr.keyAt=0;
function trapBack(){if(APPMODE||trapBack.on)return;trapBack.on=true;try{history.pushState({zf:1},'',location.href)}catch(e){report('pushState: '+e.message)}}
window.addEventListener('popstate',function(){if(APPMODE||!trapBack.on)return;try{history.pushState({zf:1},'',location.href)}catch(e){}
 var keyBack=Date.now()-(trapBack.keyAt||0)<500;report('popstate (back) key='+keyBack);if(!keyBack&&!boot.on)onKey(KEY.BACK[1])});
if(!APPMODE)(function(){var ax=0,ay=0,STEP=60,logged=0;
 document.addEventListener('pointerlockchange',function(){report('pointerlock '+(document.pointerLockElement?'on':'off'));ax=ay=0});
 document.addEventListener('pointerlockerror',function(){report('pointerlock error')});
 document.addEventListener('mousemove',function(){if(P.open&&!P.ctl&&!document.pointerLockElement)bump()},true);
 document.addEventListener('mousemove',function(e){if(!document.pointerLockElement||boot.on||typeof V==='undefined'||!V)return;
  if(Date.now()-lockPtr.keyAt<1000)return;   // arrows already arrive as keys: don't move twice
  var dx=e.movementX||0,dy=e.movementY||0;if(logged<6&&(dx||dy)){logged++;report('move '+dx+','+dy)}
  ax+=dx;ay+=dy;
  while(Math.abs(ax)>=STEP||Math.abs(ay)>=STEP){if(Math.abs(ax)>=Math.abs(ay)){onKey(ax>0?KEY.R:KEY.L);ax-=ax>0?STEP:-STEP;ay=0}else{onKey(ay>0?KEY.D:KEY.U);ay-=ay>0?STEP:-STEP;ax=0}}},true)})();

document.addEventListener('click',function(ev){if(boot.on||typeof V==='undefined'||!V)return;if(needFull()){goFull()}
 if(document.pointerLockElement){if(Date.now()-(lockPtr.clickAt||0)<350){lockPtr.no=true;document.exitPointerLock();report('pointerlock: given back by double OK');toast('Pointer back');return}lockPtr.clickAt=Date.now()}
 lockPtr();trapBack();ev.preventDefault();
 var pk=ev.target&&ev.target.closest&&ev.target.closest('[data-pk]');
 if(ev.target&&ev.target.closest&&ev.target.closest('#bk')){onKey(KEY.BACK[1]);return}
 if(P.open){if(pk){P.key(+pk.getAttribute('data-pk'));return}
  var bar=ev.target&&ev.target.closest&&ev.target.closest('#player .bar');if(bar&&video.duration){var rc=bar.getBoundingClientRect();P.seekTo=-1;seekBy((ev.clientX-rc.left)/rc.width*video.duration-video.currentTime);return}
  if(!P.ctl&&!video.paused){bump();return}P.key(KEY.OK);return}
 var el=!document.pointerLockElement&&ev.target&&ev.target.closest&&ev.target.closest('[data-r]');
 if(el)for(var r=0;r<V.rows.length;r++){var c=V.rows[r].indexOf(el);if(c>=0){V.r=r;V.c[r]=c;paint();break}}
 if(el&&el.tagName==='INPUT'){el.focus();return}act()},true);
// what the TV browser sends for the remote (first few events), so the bookmark version can be tuned
if(!APPMODE)(function(){var n=0;function log(t){if(n++<8)report('input '+t+' full='+isFull())}
 document.addEventListener('keydown',function(e){log('key '+e.keyCode)},true);document.addEventListener('click',function(e){log('click '+e.clientX+','+e.clientY)},true)})();

// ------------------------------------------------------------------ pages
var PAGES=[['home','Home'],['movies','Movies'],['tv','TV Shows'],['collections','Collections'],['search','Search'],['settings','Settings']];
function navHtml(){return '<div class="nav"><div class="logo"><span class="z">Z</span>FLIX</div>'+PAGES.map(function(p,i){return '<div class="t'+(S.page===p[0]?' on':'')+'" data-r="0" data-c="'+i+'" data-a="nav'+i+'">'+p[1]+'</div>'}).join('')+'<div class="st">'+esc(prof().name||'')+'</div></div>'}
function navActs(a){PAGES.forEach(function(p,i){a['nav'+i]=function(){go(p[0])}});return a}
function prof(){var p=S.sync&&S.sync.profiles&&S.sync.profiles[S.pid];return p||{}}
function card(t,r,c,tag){var bar=t.prog?'<i class="bar" style="width:'+Math.round(t.prog*100)+'%"></i>':'';return '<div class="card" data-r="'+r+'" data-c="'+c+'" data-a="open" data-id="'+esc(t.id)+'">'+(t.poster?'<img src="'+esc(t.poster)+'" alt="">':'<div class="nm">'+esc(t.title)+'</div>')+(tag?'<span class="tag">'+esc(tag)+'</span>':'')+bar+'</div>'}
function go(page){S.page=page;if(page==='search')return showSearch();if(page==='settings')return showSettings();showRows(page)}
function showRows(page){
 var rows=rowsFor(page),feat=null;
 var html=navHtml()+'<div class="bill" id="bill"></div><div class="rows'+(page==='collections'?' full':'')+'"><div class="rowsin">'+rows.map(function(r,i){return '<div class="row"><h2>'+esc(r.title)+'</h2><div class="track">'+r.items.slice(0,60).map(function(t,j){return card(t,i+1,j,t.stream?t.svc:'')}).join('')+'</div></div>'}).join('')+'</div></div>';
 var acts=navActs({open:function(e){openTitle(e.getAttribute('data-id'))}});
 mount(html,acts,{r:rows.length?1:0,onMove:function(e){var t=S.byId[e.getAttribute('data-id')];if(t&&page!=='collections')billboard(t)}});
 if(!rows.length)$('#bill').innerHTML='<div class="in"><h1>Your library is empty</h1><p>No films found in your folders. Settings → Change folders to pick different ones.</p></div>';
}
function billboard(t){var b=$('#bill');if(!b)return;b.innerHTML=(t.backdrop?'<img src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p>'+esc(t.overview)+'</p></div>'}
function metaLine(t){var a=[];if(t.rating)a.push('★ '+(+t.rating).toFixed(1));if(t.year)a.push(t.year);if(t.type==='show'&&t.seasons)a.push(t.seasons.length+(t.seasons.length===1?' season':' seasons'));else if(t.runtime)a.push(Math.floor(t.runtime/60)+'h '+t.runtime%60+'m');if(t.cert)a.push(t.cert);if(t.quality)a.push(t.quality);if(t.genres.length)a.push(t.genres.slice(0,3).join(' · '));if(t.stream)a.push(t.svc);return a.join('   ')}

// ---- title page
function openTitle(id){var t=S.byId[id];if(!t)return;var back=S.page;
 if(t.stream)return streamPage(t,back);
 var season=t.next?t.next.s:(t.seasons?t.seasons[0].n:0);
 function draw(){var r=0,acts={},html='<div class="detail">'+(t.backdrop?'<img class="bg" src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p class="ov">'+esc(t.overview)+'</p>';
  var facts=[];if(t.cast.length)facts.push('Cast: '+t.cast.slice(0,4).map(function(c){return c.name}).join(', '));if(t.director)facts.push((t.type==='show'?'Created by: ':'Director: ')+t.director);if(facts.length)html+='<div class="facts">'+esc(facts.join('     '))+'</div>';
  var b=['<div class="btn" data-r="'+r+'" data-c="0" data-a="play">▶  '+esc(t.type==='movie'?(t.started?'Resume':t.done?'Play again':'Play'):t.label)+'</div>'];acts.play=function(){playTitle(t,t.play)};
  b.push('<div class="btn" data-r="'+r+'" data-c="1" data-a="list">'+(t.inList?'✓ My List':'+ My List')+'</div>');acts.list=function(){toggleList(t);draw()};
  if(t.type==='movie'&&t.started){b.push('<div class="btn" data-r="'+r+'" data-c="2" data-a="over">Start over</div>');acts.over=function(){playTitle(t,t.play,true)}}
  html+='<div class="btns">'+b.join('')+'</div>';r++;
  if(t.type==='movie'&&t.files.length>1){html+='<div class="sec">VERSIONS IN YOUR DRIVE</div><div class="btns">'+t.files.map(function(f,i){acts['v'+i]=function(){playTitle(t,f.id)};return '<div class="btn" data-r="'+r+'" data-c="'+i+'" data-a="v'+i+'">'+esc((f.quality||'Video')+(f.hdr?' HDR':'')+' · '+(f.ext||'').toUpperCase()+' · '+((f.size||0)/1073741824).toFixed(1)+' GB')+'</div>'}).join('')+'</div>';r++}
  if(t.meta&&t.meta.id)html+='<div class="sec">WHERE TO WATCH</div><div class="wopts" id="wo"><span style="color:#888;font-size:13px">Checking the streaming services…</span></div>';
  html+='</div>';
  if(t.type==='show'){var se=t.seasons.filter(function(s){return s.n===season})[0]||t.seasons[0];
   html+='<div class="eps"><div class="btns" style="margin:0 0 8px">'+t.seasons.map(function(s,i){acts['s'+i]=function(){season=s.n;draw();V.r=r;paint()};return '<div class="btn" data-r="'+r+'" data-c="'+i+'" data-a="s'+i+'">'+esc(s.name)+'</div>'}).join('')+'</div><div class="epsin" style="transition:transform .2s">';r++;
   se.eps.forEach(function(e,i){acts['e'+i]=function(){playTitle(t,e.id)};var st=e.done?'✓ Watched · ':e.pos>30000?'Resume at '+Math.floor(e.pos/60000)+' min · ':'';html+='<div class="ep" data-r="'+(r+i)+'" data-c="0" data-a="e'+i+'">'+(e.still?'<img src="'+esc(e.still)+'" alt="">':'<img alt="">')+'<div><b>'+e.e+'.  '+esc(e.title)+'</b><small>'+esc(st+e.ov)+'</small></div></div>'});
   html+='</div></div>'}
  html+='</div>';mount(html,acts,{onBack:function(){go(back)}});fitEps();
  if(t.meta&&t.meta.id)whereToWatch(t.meta.type==='movie'?'movie':'tv',t.meta.id,true)}
 draw()}
function toggleList(t){t.inList=!t.inList;if(!S.sync)return;var L=S.sync.lists=S.sync.lists||{};var l=L[S.pid]=L[S.pid]||{};l[t.id]={on:t.inList,at:Date.now()};saveSync(true)}

// ---- the services' titles + where to watch (TMDB, the user's own key)
function tmdbKey(){return S.auth&&S.auth.settings&&S.auth.settings.tmdbKey||S.lib&&S.lib.settings&&S.lib.settings.tmdbKey||ZF.tmdbKey||''}
function tmdb(path,q){var k=tmdbKey();if(!k)return Promise.reject(new Error('No TMDB key'));return fetch(TM+path+'?api_key='+encodeURIComponent(k)+'&language=en-GB'+(q?'&'+q:'')).then(function(r){return r.json()})}
var SERVICES=[[8,'Netflix'],[9,'Prime Video'],[337,'Disney+'],[531,'Paramount+'],[350,'Apple TV+'],[39,'NOW']];
function loadStreaming(){if(!tmdbKey())return;var owned={};S.titles.forEach(function(t){if(t.meta)owned[(t.meta.type==='movie'?'movie':'tv')+t.meta.id]=1});
 var jobs=SERVICES.map(function(s){return Promise.all(['movie','tv'].map(function(type){return tmdb('discover/'+type,'with_watch_providers='+s[0]+'&watch_region=GB&with_watch_monetization_types=flatrate%7Cfree%7Cads&sort_by=popularity.desc').then(function(j){return (j.results||[]).map(function(x){x.media=type;return x})}).catch(function(){return []})})).then(function(two){var out=[],a=two[0],b=two[1];for(var i=0;i<Math.max(a.length,b.length);i++){if(a[i])out.push(a[i]);if(b[i])out.push(b[i])}
   var items=out.filter(function(x){return x.poster_path&&!owned[x.media+x.id]}).slice(0,24).map(function(x){var id='s:'+x.media+':'+x.id;var t=S.byId[id]||{id:id,stream:true,type:x.media==='movie'?'movie':'show',tmdb:x.id,media:x.media,title:x.title||x.name,year:(x.release_date||x.first_air_date||'').slice(0,4),overview:x.overview,rating:x.vote_average,genres:[],cast:[],poster:img(x.poster_path,'w342'),backdrop:x.backdrop_path?img(x.backdrop_path,'w780'):'',svc:s[1]};S.byId[id]=t;return t});
   return items.length?{title:'Popular on '+s[1],items:items}:null})});
 Promise.all(jobs).then(function(rows){S.stream=rows.filter(Boolean);if(!P.open&&S.page==='home'&&!V.onBack)showRows('home')})}
function streamPage(t,back){var html='<div class="detail">'+(t.backdrop?'<img class="bg" src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p class="ov">'+esc(t.overview||'')+'</p><div class="sec">WHERE TO WATCH</div><div class="wopts" id="wo"><span style="color:#888;font-size:13px">Checking…</span></div><p style="margin-top:16px;color:#999;font-size:14px">To get it in Zflix, use Request on your phone or Fire Stick.</p></div></div>';
 mount(html,{},{onBack:function(){go(back)}});whereToWatch(t.media,t.tmdb,false)}
// the episode list starts under the title's details, which grow when the streaming services arrive
function fitEps(){var i=$('.detail .in'),e=$('.detail .eps');if(i&&e)e.style.top=Math.max(330,i.offsetTop+i.offsetHeight+8)+'px'}
function whereToWatch(type,id,own){tmdb(type+'/'+id+'/watch/providers').then(function(j){var gb=j.results&&j.results.GB||{};var el=$('#wo');if(!el)return;var html=own?'<div class="wopt"><span class="z">Z</span><div><b>Zflix</b><small>In your library</small></div></div>':'';var seen={};
 [['flatrate','Included',''],['free','Free',''],['ads','Free with ads',''],['rent','Rent','r'],['buy','Buy','r']].forEach(function(k){(gb[k[0]]||[]).forEach(function(p){var key=p.provider_name+(k[2]?k[0]:'');if(seen[key])return;seen[key]=1;var addon=k[0]==='flatrate'&&/channel/i.test(p.provider_name);html+='<div class="wopt"><img src="'+img(p.logo_path,'w92')+'" alt=""><div><b>'+esc(p.provider_name)+'</b><small class="'+(addon?'a':k[2])+'">'+(addon?'Paid add-on':k[1])+'</small></div></div>'})});
 el.innerHTML=html||'<span style="color:#888;font-size:13px">Not streaming in the UK right now.</span>';fitEps()}).catch(function(){var el=$('#wo');if(el)el.innerHTML='';fitEps()})}

// ---- search + settings
function showSearch(){var acts=navActs({open:function(e){openTitle(e.getAttribute('data-id'))},q:function(){var i=$('#q');i.focus()}});
 mount(navHtml()+'<div class="search"><input id="q" placeholder="Search your library" data-r="1" data-c="0" data-a="q"><span id="qn"></span></div><div class="grid"><div class="gin" id="res"></div></div>',acts,{r:1,onBack:function(){go('home')}});
 var inp=$('#q');inp.addEventListener('input',function onq(){inp=this;var q=inp.value.trim().toLowerCase();var res=q.length<2?[]:S.titles.concat(Object.keys(S.byId).map(function(k){return S.byId[k]}).filter(function(t){return t.stream})).filter(function(t){return (t.title+' '+t.year+' '+t.genres.join(' ')+' '+t.cast.map(function(c){return c.name}).join(' ')).toLowerCase().indexOf(q)>=0}).slice(0,40);
  $('#qn').textContent=q.length<2?'':res.length+' results';$('#res').innerHTML=res.map(function(t,i){return card(t,2+Math.floor(i/9),i%9,t.stream?t.svc:'')}).join('');var keep=V.r;mount(app.innerHTML,acts,{r:keep,onBack:function(){go('home')}});var i2=$('#q');i2.value=inp.value;i2.addEventListener('input',onq);if(V.r===1)i2.focus()})}
function showSettings(r0){var ps=S.sync&&S.sync.profiles||{};var ids=Object.keys(ps).filter(function(k){return !ps[k].deleted});var acts=navActs({});
 var html=navHtml()+'<div class="settings"><h1>Settings</h1><p>Linked to '+esc(S.auth&&S.auth.account||'')+'. '+(S.lib&&S.lib.own?'Library scanned on this TV: ':'Library copy from your phone: ')+(S.lib&&S.lib.at?new Date(S.lib.at).toLocaleString('en-GB'):'—')+'.</p><div class="sec">WHO\'S WATCHING</div><div class="btns">'+ids.map(function(id,i){acts['p'+i]=function(){S.pid=id;put('pid',id);build();toast('Watching as '+(ps[id].name||''));go('home')};return '<div class="btn" data-r="1" data-c="'+i+'" data-a="p'+i+'">'+(id===S.pid?'● ':'')+esc((ps[id].avatar?ps[id].avatar+' ':'')+(ps[id].name||'Profile'))+'</div>'}).join('')+'</div>'
  +'<div class="sec">LIBRARY</div><div class="btns"><div class="btn" data-r="2" data-c="0" data-a="reload">Reload library</div>'+(S.lib&&S.lib.own?'<div class="btn" data-r="2" data-c="1" data-a="folders">Change folders</div>':'')+'<div class="btn" data-r="2" data-c="2" data-a="unlink">Link this TV again</div></div><div class="sec">LOOK</div><div class="btns"><div class="btn" data-r="3" data-c="0" data-a="theme">Theme · '+esc(THEMES[themeName()][0])+'</div></div><p>'+(S.lib&&S.lib.own?'This TV finds the films in your Movies and TV folders by itself and checks again every few hours. Reload library to look for new ones now.':'The library comes from your phone or Fire Stick: refresh it there and it arrives here within a few minutes.')+'</p></div>';
 acts.reload=function(){loadAll(true).then(function(){go('home')}).catch(function(e){toast('Couldn\'t reload: '+e.message,5000);go('home')})};acts.folders=function(){S.auth.folders=null;put('auth',S.auth);folderPicker().then(function(){return loadAll(true)}).then(function(){go('home')})};acts.theme=function(){var n=THEME_ORDER[(THEME_ORDER.indexOf(themeName())+1)%THEME_ORDER.length];put('theme',n);applyTheme();toast('Theme: '+THEMES[n][0]);showSettings(3)};acts.unlink=function(){S.auth=null;put('auth',null);showLink()};
 mount(html,acts,{r:r0||1,onBack:function(){go('home')}})}

// ------------------------------------------------------------------ watch state (shared with the other apps)
var saveT=null;
function setProgress(fileId,titleId,pos,dur,done){if(!S.sync)return;var W=S.sync.watch=S.sync.watch||{};var w=W[S.pid]=W[S.pid]||{};var o=w[fileId]||{};o.pos=done?0:Math.round(pos);o.dur=Math.round(dur);o.at=Date.now();o.done=!!(done||o.done&&pos<=0);o.title=titleId;w[fileId]=o;saveSync(done)}
function saveSync(now){clearTimeout(saveT);saveT=setTimeout(pushSync,now?500:60000)}
function pushSync(){if(!S.sync)return Promise.resolve();put('sync',S.sync);
 if(!S.syncFile){var b='zflixsync',body='--'+b+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify({name:'zflix-sync.json',parents:['appDataFolder']})+'\r\n--'+b+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(S.sync)+'\r\n--'+b+'--';
  return drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body:body}).then(function(r){return r.json()}).then(function(j){if(j.id)S.syncFile=j.id}).catch(function(e){report('sync create '+e.message)})}
 // merge with the newest copy first (newest wins per item), like the phone and Fire TV apps do
 return readFile(S.syncFile).then(function(remote){['watch','lists'].forEach(function(sec){var rs=remote[sec]=remote[sec]||{};var ls=S.sync[sec]||{};Object.keys(ls).forEach(function(pid){var r=rs[pid]=rs[pid]||{},l=ls[pid];Object.keys(l).forEach(function(k){if(!r[k]||(l[k].at||0)>(r[k].at||0))r[k]=l[k]})})});S.sync=remote;
  return drive(UP+S.syncFile+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(remote)})}).catch(function(e){console.log('sync',e)})}

// ------------------------------------------------------------------ player
var JOKES=['Rolling one up while the film loads… 🌿','Patience, young grasshopper. Good things come to those who toke.','Grinding the herb… and the bytes.','Quick, grab the snacks before it starts! 🍿','It\'s in your hand, bro. The lighter. It\'s in your hand.','Hold it in… hold it in… nearly there…','Puff, puff, pass… the packets.','Couch lock engaged. Film incoming.','Google Drive\'s taking a fat one. Back in a sec.','Remember to hydrate. And snack. Mostly snack.'];
var P={open:false,t:null,fileId:'',ctl:true,hideT:null,saveTick:null,xray:false,xi:0,next:null,count:-1,countT:null,seekTo:-1,seekT:null,loading:false,jokeT:null};
function findEp(t,fileId){if(!t.flat)return null;for(var i=0;i<t.flat.length;i++)if(t.flat[i].id===fileId)return {ep:t.flat[i],next:t.flat[i+1]||null};return null}
function fileInfo(t,fileId){if(t.type==='movie'){for(var i=0;i<t.files.length;i++)if(t.files[i].id===fileId)return t.files[i];return t.files[0]}var e=findEp(t,fileId);return e?e.ep:{}}
// this TV's browser plays only H.264 in an MP4 container; a file it can't open (MKV, or HEVC/x265) just hangs, so catch it first
function tvOK(f){return f&&(f.ext==='mp4'||f.ext==='m4v')&&!/HEVC|265/i.test(f.codec||'')?1:0}
function playTitle(t,fileId,fromStart){
 if(P.starting)return;var fi=fileInfo(t,fileId)||{};
 if(fi.ext&&!tvOK(fi)){toast((fi.ext!=='mp4'&&fi.ext!=='m4v')?'No TV copy yet — this '+fi.ext.toUpperCase()+' is being converted for the TV. Try again soon.':'No TV copy yet — this HEVC file is being converted. Try again soon.',6000);return}
 P.starting=true;setTimeout(function(){P.starting=false},2000);report('play '+fileId);token().then(function(tok){P.open=true;P.t=t;P.fileId=fileId;P.xray=false;P.next=null;P.count=-1;clearTimeout(P.countT);P.loading=true;
  var w=watchMap()[fileId];var start=!fromStart&&w&&!w.done&&w.pos>5000&&(!w.dur||w.pos<w.dur*0.95)?w.pos/1000:0;
  video.style.display='block';pl.style.display='block';backBtn();if(P.mse)P.mse.stop();P.err='';
  P.drop=0;P.mse=new ZPlayer(video,fileId,{drive:drive,start:start,report:report,onError:function(m){P.err='Can\'t play this file on the TV: '+m+'.'+(P.t.files&&P.t.files.length>1?' Try another version on the title page.':'');P.loading=false;drawP()}});video.play().catch(function(){});
  clearInterval(P.saveTick);P.saveTick=setInterval(function(){if(!video.paused&&video.duration)setProgress(P.fileId,t.id,video.currentTime*1000,video.duration*1000,false)},15000);
  clearInterval(P.jokeT);P.joke=JOKES[Math.floor(Math.random()*JOKES.length)];P.jokeT=setInterval(function(){P.joke=JOKES[Math.floor(Math.random()*JOKES.length)];drawP()},5000);
  // keep the address's sign-in fresh: Drive stops a stream when its hour-long token expires, so renew before then
  clearInterval(P.tokT);P.tokT=setInterval(function(){token(true).catch(function(e){report('token refresh: '+e.message)})},40*60000);
  bump();drawP();if(start>0)toast('Resumed from '+fmt(start))}).catch(function(e){report('cant play: '+e.message);toast('Can\'t play: '+e.message,5000)})}
// Bookmark mode: buttons to click, since the remote's arrows only move the pointer there (data-pk = the key it stands for)
function pbtns(e){if(APPMODE)return '';function b(k,t){return '<span class="pb" data-pk="'+k+'">'+t+'</span>'}
 return '<div class="pbs">'+b(27,'&#8249; Back')+b(403,'&#8722;60 s')+b(37,'&#8722;10 s')+b(13,video.paused?'&#9654; Play':'&#10074;&#10074; Pause')+b(39,'+10 s')+b(404,'+60 s')+(e&&e.next?b(40,'Next episode &#9654;&#9654;'):'')+'</div>'}
function fmt(s){s=Math.max(0,Math.floor(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+(m<10?'0':''):'')+m+':'+(x<10?'0':'')+x}
function bump(){P.ctl=true;clearTimeout(P.hideT);P.hideT=setTimeout(function(){if(!video.paused&&!P.xray&&P.count<0){P.ctl=false;drawP()}},3500);drawP()}
function drawP(){if(!P.open)return;var t=P.t,info=fileInfo(t,P.fileId),e=t.type==='show'?findEp(t,P.fileId):null,d=video.duration||0,c=P.seekTo>=0?P.seekTo:video.currentTime||0;
 var buf=0;try{if(video.buffered.length)buf=video.buffered.end(video.buffered.length-1)}catch(x){}
 var h='';
 if(P.loading&&!P.err)h+='<div class="mid">Loading…<div class="joke">'+esc(P.joke||'')+'</div></div>';
 if(P.err)h+='<div class="msg">'+esc(P.err)+'<br><br><span style="color:#aaa">Press BACK to go back.</span>'+(APPMODE?'':'<div class="pbs"><span class="pb" data-pk="27">&#8249; Back</span></div>')+'</div>';
 if(P.ctl||video.paused){h+='<div class="top"><b>'+esc(t.title)+'</b><span>'+(e?esc('S'+e.ep.s+':E'+e.ep.e+' · '+e.ep.title):'')+'</span></div>';
  h+='<div class="bot"><div class="tl"><span>'+fmt(c)+'</span><div class="bar"><u style="width:'+(d?Math.min(100,buf/d*100):0)+'%"></u><i style="width:'+(d?c/d*100:0)+'%"></i></div><span>-'+fmt(d-c)+'</span></div><div class="hint">OK play/pause   ◀ ▶ skip 10 s   ▲ X-Ray   '+(e?'▼ next episode   ':'')+'BACK exit   ·   RED −60 s   GREEN +60 s</div>'+pbtns(e)+'</div>'}
 if(video.paused&&!P.loading&&P.seekTo<0&&P.xray!==false)h+=xrayHtml();
 if(P.count>=0&&P.next)h+='<div class="next">NEXT EPISODE<b>'+esc('S'+P.next.s+':E'+P.next.e+' · '+P.next.title)+'</b>Playing in '+P.count+'…  (OK now, BACK to stop)'+(APPMODE?'':'<div class="pbs"><span class="pb" data-pk="13">Play now</span><span class="pb" data-pk="27">Stop</span></div>')+'</div>';
 pl.innerHTML=h}
video.addEventListener('playing',function(){if(P.loading)report('playing '+P.fileId+' at '+Math.round(video.currentTime));P.loading=false;P.err='';drawP()});
['loadstart','loadedmetadata','stalled','abort','emptied'].forEach(function(n){video.addEventListener(n,function(){if(P.open)report('video '+n+' '+P.fileId+' ready='+video.readyState+' net='+video.networkState+' src='+(video.currentSrc||'').split('/').slice(-2).join('/'))})});
video.addEventListener('waiting',function(){P.loading=true;drawP()});
// stutter check: once a minute while playing, how far ahead the video is and how many frames the TV dropped (sent only when
// it ran low or dropped frames, so the log shows whether stutter is the download or the TV's own playback)
setInterval(function(){if(!P.open||video.paused)return;var t=video.currentTime,b=video.buffered,ah=0;for(var i=0;i<b.length;i++)if(b.start(i)<=t+0.5&&b.end(i)>=t)ah=b.end(i)-t;
 var q=video.getVideoPlaybackQuality?video.getVideoPlaybackQuality():null,dr=q?q.droppedVideoFrames:(video.webkitDroppedFrameCount||0),tot=q?q.totalVideoFrames:(video.webkitDecodedFrameCount||0);
 var nd=dr-(P.drop||0);P.drop=dr;if(nd>0||ah<15)report('stutter check '+P.fileId+' at '+Math.round(t)+'s: '+Math.round(ah)+'s ahead, '+nd+' frames dropped this minute ('+dr+'/'+tot+' total)')},60000);
video.addEventListener('pause',function(){if(P.open&&!P.loading){P.xray=true;P.xi=0;drawP()}});
video.addEventListener('play',function(){P.xray=false;bump()});
video.addEventListener('timeupdate',function(){if(P.ctl)drawP()});
video.addEventListener('error',function(){if(!P.open)return;var code=video.error?video.error.code:0;report('player error '+code+' file '+P.fileId+' '+(video.error&&video.error.message||''));var info=fileInfo(P.t,P.fileId);
 P.err=code===4?'This TV can\'t play this file'+((info.ext||'')==='mkv'?' (its MKV format isn\'t supported by the TV\'s player)':'')+'. '+(P.t.files&&P.t.files.length>1?'Try one of the other versions on the title page. ':'')+'It plays on the Fire Stick and the phone.':'Playback stopped (error '+code+'). Check the connection and try again.';P.loading=false;drawP()});
video.addEventListener('ended',function(){if(!P.open)return;setProgress(P.fileId,P.t.id,0,(video.duration||0)*1000,true);var e=P.t.type==='show'?findEp(P.t,P.fileId):null;
 if(e&&e.next){P.next=e.next;P.count=8;P.ctl=true;var tick=function(){P.count--;drawP();if(P.count<=0){P.count=-1;playTitle(P.t,P.next.id,true)}else P.countT=setTimeout(tick,1000)};P.countT=setTimeout(tick,1000);drawP()}else closePlayer()});
function closePlayer(silent){if(!P.open)return;if(!silent&&video.duration)setProgress(P.fileId,P.t.id,video.currentTime*1000,video.duration*1000,false);P.open=false;if(P.mse){P.mse.stop();P.mse=null}clearInterval(P.saveTick);clearInterval(P.jokeT);clearInterval(P.tokT);clearTimeout(P.countT);video.pause();video.removeAttribute('src');try{video.load()}catch(e){}video.style.display='none';pl.style.display='none';pl.innerHTML='';P.err='';backBtn();saveSync(true);build();
 if(!silent){var t=P.t;if(V.onBack&&t&&!t.stream)openTitle(t.id);else go(S.page)}}
function seekBy(s){var d=video.duration||0;if(P.seekTo<0)P.seekTo=video.currentTime;P.seekTo=Math.max(0,Math.min(d?d-2:1e9,P.seekTo+s));bump();clearTimeout(P.seekT);P.seekT=setTimeout(function(){video.currentTime=P.seekTo;P.seekTo=-1;video.play().catch(function(){});drawP()},650);drawP()}
P.key=function(k){
 if(P.count>=0){if(k===KEY.OK){clearTimeout(P.countT);P.count=-1;playTitle(P.t,P.next.id,true)}else if(inK(k,KEY.BACK)){clearTimeout(P.countT);P.count=-1;closePlayer()}return}
 if(P.err){if(inK(k,KEY.BACK)||k===KEY.OK)closePlayer();return}
 if(video.paused&&P.xray&&P.seekTo<0){if(k===KEY.U){P.xi=Math.max(0,P.xi-1);drawP();return}if(k===KEY.D){P.xi=Math.min(xrayList().length-1,P.xi+1);drawP();return}if(inK(k,KEY.BACK)){P.xray=false;P.ctl=true;drawP();return}}
 if(k===KEY.OK||inK(k,KEY.PP)||inK(k,KEY.PLAY)&&video.paused||inK(k,KEY.PAUSE)&&!video.paused){if(video.paused)video.play().catch(function(){});else video.pause();bump()}
 else if(k===KEY.L||inK(k,KEY.RW))seekBy(-10);else if(k===KEY.R||inK(k,KEY.FF))seekBy(10);
 else if(k===KEY.RED)seekBy(-60);else if(k===KEY.GREEN)seekBy(60);
 else if(k===KEY.U){video.pause()}
 else if(k===KEY.D){var e=P.t.type==='show'?findEp(P.t,P.fileId):null;if(e&&e.next){setProgress(P.fileId,P.t.id,0,(video.duration||0)*1000,true);playTitle(P.t,e.next.id,true)}else bump()}
 else if(inK(k,KEY.BACK)||inK(k,KEY.STOP))closePlayer();
 else bump()};

// ---- X-Ray (pause): who's in it, and what else they're known for
var people={};
function xrayList(){return (P.t&&P.t.cast||[]).slice(0,14)}
function xrayHtml(){var t=P.t,L=xrayList(),d=video.duration||0,left=Math.max(0,d-(video.currentTime||0)),end=new Date(Date.now()+left*1000);
 var h='<div class="xray"><h3>X-RAY</h3><div class="t">'+esc(t.title)+'</div><div style="font-size:13px;color:#aaa;margin-bottom:10px">Ends at '+('0'+end.getHours()).slice(-2)+':'+('0'+end.getMinutes()).slice(-2)+' · '+Math.round(left/60)+' min left'+(t.rating?' · ★ '+(+t.rating).toFixed(1):'')+'</div><div class="sec">CAST</div>';
 var sel=L[P.xi];L.forEach(function(c,i){h+='<div class="p'+(i===P.xi?' f':'')+'">'+(c.photo?'<img src="'+img(c.photo,'w185')+'" alt="">':'<img alt="">')+'<div><b>'+esc(c.name)+'</b><small>'+esc(c.role?'as '+c.role:'')+'</small></div></div>'});
 if(sel&&people[sel.name])h+='<div class="sec" style="margin-top:12px">'+esc(sel.name.toUpperCase())+' IS ALSO IN</div><div style="font-size:13px;color:#ddd;line-height:1.5">'+esc(people[sel.name])+'</div>';
 else if(sel&&tmdbKey())loadPerson(sel.name);
 if(!L.length)h+='<div style="color:#aaa;font-size:14px">No cast details for this one.</div>';
 return h+'</div>'}
function loadPerson(name){if(people[name]!==undefined)return;people[name]='';tmdb('search/person','query='+encodeURIComponent(name)).then(function(j){var p=(j.results||[])[0];if(!p)return;return tmdb('person/'+p.id+'/combined_credits').then(function(c){var seen={};var list=(c.cast||[]).filter(function(x){var k=x.title||x.name;if(!k||seen[k])return false;seen[k]=1;return x.vote_count>200}).sort(function(a,b){return b.vote_count-a.vote_count}).slice(0,8).map(function(x){return (x.title||x.name)+' ('+(x.release_date||x.first_air_date||'').slice(0,4)+')'});people[name]=list.join(' · ');drawP()})}).catch(function(){})}

// ------------------------------------------------------------------ start-up
var SCANV=20;   // bump to make every TV rescan its Drive once after an update
function loadAll(rescan){
 return Promise.all([appFile('zflix-library.json'),appFile('zflix-sync.json')]).then(function(f){S.libFile=f[0]&&f[0].id;S.syncFile=f[1]&&f[1].id;
  // The TV scans the Drive itself so it always sees the converted H.264 copies. A phone/Fire Stick list can lag, and it
  // marks a show's HEVC file as the episode's main one, which this TV can't play (films still work because the player
  // falls back to the playable copy, but episodes play their main file). So: rescan on demand (Reload library), once
  // after an update, and from then on keep the TV's own fresh library instead of the phone's copy.
  var upgrade=get('scanV')!==SCANV,preferOwn=rescan||upgrade||get('preferOwn');
  var lib=preferOwn?ownLibrary(rescan||upgrade):(S.libFile?readFile(S.libFile):ownLibrary(false));
  return Promise.all([lib,S.syncFile?readFile(S.syncFile):Promise.resolve(get('sync')||{})])}).then(function(d){
  S.lib=d[0];S.sync=d[1]||{};if(d[0]&&d[0].own){put('preferOwn',1);put('scanV',SCANV)}put('lib',S.lib);put('sync',S.sync);var ps=S.sync.profiles||{};if(!S.pid||!ps[S.pid]||ps[S.pid].deleted){S.pid=Object.keys(ps).filter(function(k){return !ps[k].deleted})[0]||'';put('pid',S.pid)}build()})}

// ------------------------------------------------------------------ the TV's own library (no phone needed)
function busy(title,msg){if(P.open)return;app.innerHTML='<div class="link"><div class="logo"><span class="z">Z</span>FLIX</div><h2>'+esc(title)+'</h2><p id="busy">'+esc(msg||'')+'</p></div>';V={rows:[],r:0,c:[],acts:{}}}
function say(msg){var b=$('#busy');if(b)b.textContent=msg}
function ownLibrary(rescan){
 var cached=get('lib');if(cached&&cached.own&&!(cached.folders&&(cached.folders.movies||cached.folders.tv)))cached=null;var fresh=cached&&cached.own&&Date.now()-(cached.at||0)<6*3600000;
 if(cached&&cached.own&&!rescan){if(!fresh&&!ownLibrary.busy){ownLibrary.busy=true;setTimeout(function(){scanNow(false).then(function(l){S.lib=l;build();if(!P.open&&!V.onBack&&S.page!=='search')go(S.page)}).catch(function(e){report('rescan '+e.message)}).then(function(){ownLibrary.busy=false})},3000)}return Promise.resolve(cached)}
 return scanNow(true)}
function scanNow(show){
 return pickFolders(show).then(function(roots){if(show)busy('Finding your films and shows…','Reading your folders…');
  return ZS.scan(drive,roots,show?say:function(){}).then(function(library){
   var old=get('lib')||{};var k=tmdbKey();
   return (k?ZS.enrich(drive,library,old.own?old:null,k,show?say:function(){}).catch(function(e){report('tmdb '+e.message);return {matches:old.matches||{},meta:old.meta||{}}}):Promise.resolve({matches:{},meta:{}})).then(function(md){
    var lib={own:true,at:Date.now(),library:library,matches:md.matches,meta:md.meta,folders:roots};put('lib',lib);return lib})})})}
// Movies + TV folders: remembered per TV; found by name (yours or shared with you), else picked on screen like the phone app's setup
function pickFolders(show){
 if(S.auth.folders&&(S.auth.folders.movies||S.auth.folders.tv))return Promise.resolve(S.auth.folders);
 if(show)busy('Looking for your Movies and TV folders…','');
 // Google lets people untick Drive access on the sign-in screen; without it the TV can't see any folders
 return token().then(function(t){return fetch('https://oauth2.googleapis.com/tokeninfo?access_token='+encodeURIComponent(t)).then(function(r){return r.json()})}).then(function(ti){
  if(ti.scope&&ti.scope.indexOf('auth/drive.readonly')<0&&ti.scope.indexOf('auth/drive ')<0&&!/auth\/drive$/.test(ti.scope))throw new Error('noscope')}).then(function(){
  return findByWalking()}).then(function(fs){
  function find(re){return fs.filter(function(f){return re.test(f.name.trim())})[0]||null}
  var mv=find(/^(movies?|films?)$/i),tv=find(/^(tv|tv shows?|shows|tv series|series)$/i);
  if(mv||tv){S.auth.folders={movies:mv?mv.id:'',tv:tv?tv.id:'',moviesName:mv?mv.name:'',tvName:tv?tv.name:''};put('auth',S.auth);return S.auth.folders}
  return folderPicker()}).catch(function(e){if(e.message==='noscope')return relinkNeeded('Your Google sign-in didn\'t give Zflix access to Google Drive. Link the TV again, and on Google\'s screen tick every box (or press Allow / Select all).');return relinkNeeded('Couldn\'t look at Google Drive: '+e.message)})}
// Start from the folders shared with this account and the top of its own Drive, and look two levels inside them
// (a shared "media" folder holding "movies" and "tv"), like browsing to them in the phone app's folder picker.
var FQ="mimeType = 'application/vnd.google-apps.folder' and trashed = false";
function findByWalking(){var found=[];
 return Promise.all([allFolders(FQ+' and sharedWithMe = true'),allFolders(FQ+" and 'root' in parents")]).then(function(r){var level=r[0].concat(r[1]);found=found.concat(level);
  function down(lv,depth){if(!lv.length||depth>2)return Promise.resolve(found);var groups=[];for(var i=0;i<lv.length&&i<90;i+=30)groups.push(lv.slice(i,i+30));
   return Promise.all(groups.map(function(g){return allFolders(FQ+' and ('+g.map(function(f){return "'"+f.id+"' in parents"}).join(' or ')+')')})).then(function(rs){var next=[].concat.apply([],rs);found=found.concat(next);
    if(found.some(function(f){return /^(movies?|films?)$/i.test(f.name.trim())})&&found.some(function(f){return /^(tv|tv shows?|shows|tv series|series)$/i.test(f.name.trim())}))return found;return down(next,depth+1)})}
  return down(level,1)})}
function allFolders(q){var out=[];function page(tok){return drive('files?pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives&fields=nextPageToken,files(id,name,sharedWithMeTime,parents)&q='+encodeURIComponent(q)+(tok?'&pageToken='+encodeURIComponent(tok):'')).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||('Drive '+r.status));return j})}).then(function(j){out=out.concat(j.files||[]);return j.nextPageToken&&out.length<3000?page(j.nextPageToken):out})}return page('')}
function relinkNeeded(msg){return new Promise(function(){mount('<div class="link"><div class="logo"><span class="z">Z</span>FLIX</div><h2>'+esc(msg)+'</h2><div class="btns" style="justify-content:center"><div class="btn" data-r="0" data-c="0" data-a="again">Link the TV again</div><div class="btn" data-r="0" data-c="1" data-a="retry">Try again</div></div></div>',{again:function(){S.auth=null;put('auth',null);showLink()},retry:function(){start()}},{onBack:function(){}})})}
function folderPicker(){return findByWalking().then(function(all){
 // folders shared with you, and the top of your own Drive, first; everything else after
 var ids={};all.forEach(function(f){ids[f.id]=1});var top=all.filter(function(f){return f.sharedWithMeTime||!(f.parents||[]).some(function(p){return ids[p]})});
 var fs=top.concat(all.filter(function(f){return top.indexOf(f)<0})).slice(0,120);
 if(!fs.length)return relinkNeeded('This Google account can\'t see any folders. Check the Movies and TV folders are shared with '+(S.auth.account||'this account')+', then Try again.');
 return new Promise(function(done){var picked={movies:'',tv:''};
  function step(kind){var acts={},html='<div class="settings"><h1>Which folder has your '+(kind==='movies'?'MOVIES':'TV SHOWS')+'?</h1><p>Pick it with the arrows and OK.</p><div class="gin" style="transition:transform .2s">';
   fs.forEach(function(f,i){acts['f'+i]=function(){picked[kind]=f.id;picked[kind+'Name']=f.name;next(kind)};html+=(i%4===0?'<div class="btns">':'')+'<div class="btn" data-r="'+Math.floor(i/4)+'" data-c="'+(i%4)+'" data-a="f'+i+'">'+esc(f.name)+'</div>'+(i%4===3||i===fs.length-1?'</div>':'')});
   var nr=Math.ceil(fs.length/4);acts.none=function(){next(kind)};html+='<div class="btns"><div class="btn" data-r="'+nr+'" data-c="0" data-a="none">I don\'t have one</div></div></div></div>';mount(html,acts,{onBack:function(){}})}
  function next(kind){if(kind==='movies')return step('tv');S.auth.folders=picked;put('auth',S.auth);done(picked)}
  step('movies')})})}
function start(){
 if(!S.auth){showLink();return}
 if(S.auth.folders&&!S.auth.folders.movies&&!S.auth.folders.tv){S.auth.folders=null;put('auth',S.auth)}
 if(!S.auth.account)drive('about?fields=user(emailAddress)').then(function(r){return r.json()}).then(function(j){if(j.user&&S.auth){S.auth.account=j.user.emailAddress;put('auth',S.auth)}}).catch(function(){});
 var cached=get('lib');if(cached&&cached.own&&!(cached.folders&&(cached.folders.movies||cached.folders.tv)))cached=null;if(cached){S.lib=cached;S.sync=get('sync')||{};build();go('home')}else busy('Loading your library…','');
 loadAll().then(function(){go(S.page);loadStreaming()}).catch(function(e){
  report('load '+e.message);if(!cached){busy('Couldn\'t load your library',e.message+'. Trying again in 30 seconds…');setTimeout(start,30000)}});
 // pick up changes from other devices every few minutes while open
 clearInterval(start.iv);start.iv=setInterval(function(){if(!P.open)loadAll().then(function(){if(!V.onBack&&S.page!=='search')go(S.page)}).catch(function(){})},5*60000);
}
// the old service-worker player never started on the Hisense app engine: remove it if a TV registered it
try{navigator.serviceWorker&&navigator.serviceWorker.getRegistrations&&navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})}).catch(function(){})}catch(e){}
// Opened from a browser bookmark: a full-screen start page comes first (before the link screen or the library).
// OK switches to full screen and then Zflix starts. If this browser can't do full screen, OK just starts it.
function boot(){if(!needFull())return start();boot.on=true;
 app.innerHTML='<div class="link"><div class="logo"><span class="z">Z</span>FLIX</div><div class="fsgo">Press <b>OK</b> to start</div><p>Zflix will fill the whole screen.</p></div>';var h=$('#fshint');if(h)h.style.display='none';
 function go(){if(go.done)return;go.done=1;boot.on=false;document.removeEventListener('keydown',key,true);document.removeEventListener('click',click,true);clearTimeout(t);start()}
 function key(ev){var k=ev.keyCode;if(inK(k,KEY.BACK))return;ev.preventDefault();ev.stopPropagation();goFull();lockPtr();clearTimeout(t);t=setTimeout(go,1500)}
 function click(ev){ev.preventDefault();ev.stopPropagation();goFull();lockPtr();trapBack();clearTimeout(t);t=setTimeout(go,1500)}
 var t=null;document.addEventListener('keydown',key,true);document.addEventListener('click',click,true);
 ['fullscreenchange','webkitfullscreenchange'].forEach(function(n){document.addEventListener(n,function once(){document.removeEventListener(n,once);if(isFull())go()})})}

// one-shot: what video codecs can this TV's browser actually decode via MSE? (diagnosing MKV/HEVC/HDR)
(function(){try{function sup(c){try{return MediaSource.isTypeSupported(c)?'Y':'n'}catch(e){return'?'}}
 report('caps h264='+sup('video/mp4; codecs="avc1.640028"')+' hevc8='+sup('video/mp4; codecs="hvc1.1.6.L93.B0"')+' hevc10='+sup('video/mp4; codecs="hvc1.2.4.L120.B0"')+' hev1='+sup('video/mp4; codecs="hev1.1.6.L93.B0"')+' vp9='+sup('video/mp4; codecs="vp09.00.10.08"')+' mkv='+sup('video/x-matroska')+' webm='+sup('video/webm; codecs="vp9"'))
}catch(e){report('caps err '+e.message)}})();
boot();
