/*
 * Gflix for Hisense VIDAA: Zflix rebuilt with the Ghost app's look, for the TV's own app engine (Chrome 111 class,
 * 1280×720 CSS pixels), driven by the remote. The same code runs two ways:
 *  - from the Pi (http://192.168.0.167:8794): the Pi relays Drive to the TV's own player (no MSE, the least memory),
 *    the colours follow the bedroom lights (Room Glow), Ghost and Home Assistant can drive it (play/pause/open…),
 *    films and shows can be requested (Radarr/Sonarr) and the downloads watched, subtitles come from OpenSubtitles;
 *  - from GitHub Pages (no server): everything talks straight to Google Drive and TMDB, the film is downloaded in
 *    pieces and re-packaged for Media Source Extensions (player.js ZPlayer), colours from the posters (Poster Glow).
 * Sign-in: the TV shows a 10-digit code; the Zflix phone app (or the link page) signs in to Google and sends the result
 * sealed with that code (AES-GCM) through ntfy.sh. Library: scanned by the TV itself (scan.js), posters from TMDB.
 * Watch state, profiles and My List are the same synced file the phone and Fire Stick use ("zflix-sync.json").
 */
'use strict';
var API='https://www.googleapis.com/drive/v3/',UP='https://www.googleapis.com/upload/drive/v3/files/',TM='https://api.themoviedb.org/3/',IMG='https://image.tmdb.org/t/p/';
var KEY={L:37,U:38,R:39,D:40,OK:13,BACK:[8,27,461,10009,166],PLAY:[415,250,179],PAUSE:[19],PP:[10252,463],FF:[417,228],RW:[412,227],STOP:[413],RED:403,GREEN:404,YELLOW:405,BLUE:406,INFO:457};
var VERSION='1.1';
function inK(k,list){return list.indexOf(k)>=0}
// served from the Pi? then the Pi's relay, lights, commands and requests are there (same origin)
var PI=/:8794$/.test(location.host)||/[?&]pi=1/.test(location.search);
var SESSION=(function(){try{var s=sessionStorage.getItem('gf_s');if(!s){var a=new Uint8Array(12);crypto.getRandomValues(a);s='';for(var i=0;i<a.length;i++)s+=('0'+a[i].toString(16)).slice(-2);sessionStorage.setItem('gf_s',s)}return s}catch(e){return 'gf'+Date.now()}})();
var S={auth:get('auth')||null,lib:null,libFile:null,sync:null,syncFile:null,pid:get('pid')||'',titles:[],byId:{},page:'home',stream:[],dl:[]};
function get(k){try{var v=localStorage.getItem('gf_'+k);if(v==null)v=localStorage.getItem('zf_'+k);return JSON.parse(v)}catch(e){return null}}
function put(k,v){try{localStorage.setItem('gf_'+k,JSON.stringify(v))}catch(e){}}
function $(s,r){return (r||document).querySelector(s)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function ico(code){return '<i class="mdi">&#x'+code+';</i>'}
var I={rw10:'F0D2A',ff10:'F0D71',skipnext:'F04AD',home:'F02DC',movie:'F0FCE',tv:'F07F4',search:'F0349',dice:'F01CE',cog:'F0493',download:'F0162',play:'F040A',pause:'F03E4',plus:'F0415',check:'F012C',youtube:'F05C3',restart:'F0709',eye:'F0208',eyeoff:'F0209',cc:'F0A17',bulb:'F0335',speed:'F04C5',crown:'F01A5',fire:'F0238',uhd:'F083E',star:'F04CE',ghost:'F02A0',link:'F0339',refresh:'F0450',folder:'F024B',palette:'F03D8',info:'F02FD',child:'F02E7',fix:'F0EAE',flash:'F0241',back:'F004D',sand:'F051F',ok:'F05E0',alert:'F0028'};
var app=$('#app'),video=$('#video'),pl=$('#player'),SQ={q:''},GH=[];
// ------------------------------------------------------------------ error reports (the TV has no console): the Pi's log when served from it, else a private ntfy channel
var DEV=(navigator.userAgent.match(/\(([^)]*)\)/)||['',''])[1].slice(0,60);
function report(msg){try{console.log('gflix: '+msg);if(PI)fetch('/api/log',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({msg:String(msg).slice(0,900),dev:DEV})}).catch(function(){});
 else if(ZF.logTopic)fetch('https://ntfy.sh/'+ZF.logTopic,{method:'POST',body:String(msg).slice(0,900)+' | '+DEV}).catch(function(){})}catch(e){}}
window.addEventListener('error',function(e){report('error: '+e.message+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)});
window.addEventListener('unhandledrejection',function(e){report('promise: '+(e.reason&&e.reason.message||e.reason))});

// ------------------------------------------------------------------ the look: Room Glow (bedroom lights, from the Pi), Poster Glow (the focused title's poster), Blue Dream
var LOOKS=[['room','Room Glow (bedroom lights)'],['poster','Poster Glow'],['blue','Blue Dream']];
function lookName(){var n=get('look');if(n==='room'&&!PI)n='poster';return LOOKS.some(function(l){return l[0]===n})?n:(PI?'room':'poster')}
var roomT=null,roomLast='';
function applyLook(){clearInterval(roomT);var n=lookName();
 if(n==='room'){var poll=function(){fetch('/api/theme').then(function(r){return r.json()}).then(function(j){var k=JSON.stringify(j.lights);if(k===roomLast)return;roomLast=k;GhostTheme.lights((j.lights||[]).map(function(c){return [c[0]/255,c[1]/255,c[2]/255]}))}).catch(function(){})};poll();roomT=setInterval(poll,6000)}
 else if(n==='blue'){GhostTheme.lights([])}
 else if(n==='poster'&&glow.last)posterGlow(glow.last)}
// Poster Glow: the two strongest colours of the poster (TMDB's pictures allow this), like Room Glow from two lights
var glow={last:null,t:null,cache:{}};
function posterGlow(src){glow.last=src;if(lookName()!=='poster')return;clearTimeout(glow.t);glow.t=setTimeout(function(){
 if(glow.cache[src])return GhostTheme.lights(glow.cache[src]);
 var im=new Image();im.crossOrigin='anonymous';im.onload=function(){try{var c=document.createElement('canvas'),W=16,H=24;c.width=W;c.height=H;var g=c.getContext('2d');g.drawImage(im,0,0,W,H);var d=g.getImageData(0,0,W,H).data,b={};
  for(var i=0;i<d.length;i+=4){var r=d[i]/255,gg=d[i+1]/255,bl=d[i+2]/255,mx=Math.max(r,gg,bl),mn=Math.min(r,gg,bl),sat=mx?(mx-mn)/mx:0;if(mx<0.15||sat<0.2)continue;
   var h=0,dd=mx-mn;h=mx===r?((gg-bl)/dd)%6:mx===gg?(bl-r)/dd+2:(r-gg)/dd+4;h=Math.round(((h*60+360)%360)/30);var k=h+'|'+(sat>0.55?1:0);(b[k]=b[k]||{n:0,c:[0,0,0],w:0});b[k].n++;var w=sat*mx;b[k].w+=w;b[k].c[0]+=r*w;b[k].c[1]+=gg*w;b[k].c[2]+=bl*w}
  var ks=Object.keys(b).sort(function(x,y){return b[y].w-b[x].w});var out=ks.slice(0,2).map(function(k){var x=b[k];return [x.c[0]/x.w,x.c[1]/x.w,x.c[2]/x.w]});
  glow.cache[src]=out;if(glow.last===src&&lookName()==='poster')GhostTheme.lights(out)}catch(e){}};im.src=src},350)}
var bd=new Backdrop($('#bd'));bd.start();
var railGhost=null;
// ------------------------------------------------------------------ full screen when opened from the TV browser (a home-screen bookmark)
var APPMODE=/[?&]app=1/.test(location.search);
function isFull(){return !!(document.fullscreenElement||document.webkitFullscreenElement)}
function needFull(){return !APPMODE&&!isFull()&&!goFull.no}
function goFull(){var d=document.documentElement,f=d.requestFullscreen||d.webkitRequestFullscreen||d.webkitRequestFullScreen;if(!f){goFull.no=true;fsHint();report('fullscreen: not offered by this browser');return}
 try{var p=f.call(d);if(p&&p.then)p.then(null,function(e){report('fullscreen refused: '+e.message)})}catch(e){report('fullscreen threw: '+e.message)}}
function fsHint(){var h=$('#fshint');if(!h){h=document.createElement('div');h.id='fshint';h.innerHTML='Press <b>OK</b> for full screen';document.body.appendChild(h)}h.style.display=needFull()?'block':'none'}
['fullscreenchange','webkitfullscreenchange'].forEach(function(n){document.addEventListener(n,function(){fsHint();fit()})});
function fit(){var w=innerWidth,h=innerHeight,b=document.body.style;if(w===1280&&h===720){b.transform='';return}var k=Math.min(w/1280,h/720);b.transform='translate('+Math.round((w-1280*k)/2)+'px,'+Math.round((h-720*k)/2)+'px) scale('+k+')'}
window.addEventListener('resize',fit);fit();fsHint();
function toast(m,ms){var t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(function(){t.style.display='none'},ms||2800)}
function ghostSay(m,ms){var g=$('#ghostsay');if(!g){g=document.createElement('div');g.id='ghostsay';document.body.appendChild(g)}g.innerHTML='<b>Ghost</b> · '+esc(m);g.style.display='block';clearTimeout(ghostSay.t);ghostSay.t=setTimeout(function(){g.style.display='none'},ms||5000)}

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
// the Pi gets the TV's current sign-in (memory only there), so it can fetch films for the TV's player
function handToken(force){return token(force).then(function(t){return fetch('/api/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({s:SESSION,t:t})})}).then(function(r){if(!r.ok)throw new Error('the Pi refused the sign-in ('+r.status+')')})}
function pi(path,body){return fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined).then(function(r){return r.text().then(function(t){var j={};try{j=JSON.parse(t)}catch(e){j={message:t}}if(!r.ok)throw new Error(j.message||t||('Pi '+r.status));return j})})}

// ------------------------------------------------------------------ linking (code on screen, sign-in from the phone)
function hex(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=('0'+a[i].toString(16)).slice(-2);return s}
function sha(text){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))}
var SUBTLE=!!(window.crypto&&crypto.subtle);
function openSeal(code,sealed){if(!SUBTLE)return pi('/api/link/open',{code:code,sealed:sealed}).then(function(j){return JSON.stringify(j)});var raw=Uint8Array.from(atob(sealed.replace(/\s+/g,'')),function(c){return c.charCodeAt(0)});
 return sha('zflix-link:'+code).then(function(k){return crypto.subtle.importKey('raw',k,'AES-GCM',false,['decrypt'])}).then(function(key){return crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12)},key,raw.slice(12))}).then(function(p){return new TextDecoder().decode(p)})}
var es=null;
function wordmark(){return '<div class="wordmark"><b>G</b>FLIX</div>'}
function ghostCanvas(id){return '<canvas id="'+id+'" width="200" height="200"></canvas>'}
function startGhost(id,mood){var c=$('#'+id);if(!c)return null;var g=new Ghost(c);g.mood=mood||'idle';g.start();GH.push(g);return g}
function stopGhosts(){GH.forEach(function(g){g.stop()});GH=[]}
function showLink(msg){
 closePlayer(true);if(es){es.close();es=null}stopGhosts();
 var d=new Uint32Array(3);crypto.getRandomValues(d);var code=(String(d[0]%100000).padStart(5,'0')+String(d[1]%100000).padStart(5,'0'));
 app.innerHTML='<div class="link">'+ghostCanvas('lg')+wordmark()+'<h2>'+esc(msg||'Link this TV to your Google Drive')+'</h2><p><b>iPhone or any phone:</b> open <b>'+esc(ZF.linkPage)+'</b> in the browser and type this code.<br><b>Android:</b> Zflix → Settings → <b>Watch on a Hisense TV (VIDAA)</b>, type this code and tap Link.</p><div class="code">'+code.slice(0,5)+' '+code.slice(5)+'</div><p id="lst">Waiting for your phone…</p></div>';
 V={rows:[],r:0,c:[],acts:{},rail:[]};startGhost('lg','wait');
 (SUBTLE?sha('zflix-topic:'+code).then(function(h){return 'zflix-'+hex(h).slice(0,24)}):pi('/api/link/topic',{code:code}).then(function(j){return j.topic})).then(function(topic){es=new EventSource('https://ntfy.sh/'+topic+'/sse?since=15m');
  es.onmessage=function(e){var m;try{m=JSON.parse(e.data)}catch(x){return}if(m.event!=='message'||!m.message)return;$('#lst')&&($('#lst').textContent='Got it — signing in…');
   openSeal(code,m.message).then(function(txt){var p=JSON.parse(txt);
    var body='code='+encodeURIComponent(p.authCode)+'&client_id='+encodeURIComponent(p.clientId)+'&client_secret='+encodeURIComponent(p.clientSecret)+'&redirect_uri='+encodeURIComponent(p.redirect)+'&grant_type=authorization_code&code_verifier='+encodeURIComponent(p.verifier);
    return fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body}).then(function(r){return r.json().then(function(j){if(!r.ok||!j.refresh_token)throw new Error(j.error_description||j.error||'Google did not return a sign-in');
     S.auth={clientId:p.clientId,clientSecret:p.clientSecret,refresh:j.refresh_token,access:j.access_token,exp:Date.now()+(j.expires_in||3600)*1000,account:p.account,settings:p.settings||{},folders:p.folders&&(p.folders.movies&&p.folders.movies.id||p.folders.tv&&p.folders.tv.id)?{movies:p.folders.movies&&p.folders.movies.id||'',tv:p.folders.tv&&p.folders.tv.id||'',moviesName:p.folders.movies&&p.folders.movies.name||'',tvName:p.folders.tv&&p.folders.tv.name||''}:null};put('auth',S.auth);es.close();es=null;start()})})
   }).catch(function(err){$('#lst')&&($('#lst').textContent='That didn\'t work: '+err.message+'. Try linking again.')})};
  es.onerror=function(){$('#lst')&&($('#lst').textContent='Waiting for your phone… (reconnecting)')}}).catch(function(e){$('#lst')&&($('#lst').textContent='Linking isn\'t working: '+e.message)});
}

// ------------------------------------------------------------------ library
function metaFor(x){var m=S.lib.matches||{};var mm=m['id:'+x.id]||m[x.key];if(!mm||mm.none)return null;return (S.lib.meta||{})[(mm.type==='movie'?'m':'t')+mm.id]||null}
function watchMap(){var w=S.sync&&S.sync.watch&&S.sync.watch[S.pid];return w||{}}
function img(path,size){return path?IMG+size+path:''}
function prof(){var p=S.sync&&S.sync.profiles&&S.sync.profiles[S.pid];return p||{}}
// kids profiles never see 15/18/R titles (as the phone and Fire Stick apps)
function kidsOK(t){if(!prof().kids)return true;return !/^(15|18|R|NC-17|TV-MA|TV-14|X)$/i.test(t.cert||'')}
function build(){
 var lib=S.lib.library||{},w=watchMap(),T=[],byId={};
 (lib.movies||[]).forEach(function(x){var m=metaFor(x);var files=(x.files||[]).slice();if(!files.length)return;
  files.sort(function(a,b){return tvOK(b)-tvOK(a)||(b.ext==='mp4')-(a.ext==='mp4')||(b.size||0)-(a.size||0)});
  var t=base(x,m,'movie');t.files=files;var best=null,bid=files[0].id;files.forEach(function(f){var p=w[f.id];if(p&&!p.gone&&(!best||p.at>best.at)){best=p;bid=f.id}});
  t.uhd=files.some(function(f){return /4K|2160/i.test(f.quality||'')||f.hdr});
  t.play=bid;if(best){t.lastAt=best.at;t.done=!!best.done;t.pos=best.pos||0;t.dur=best.dur||0;if(!t.done&&t.pos>30000){t.started=true;t.prog=t.dur?Math.min(1,t.pos/t.dur):.05}}
  if(kidsOK(t)){T.push(t);byId[t.id]=t}});
 (lib.shows||[]).forEach(function(x){var m=metaFor(x);var t=base(x,m,'show');var ms=m&&m.seasons||{};var flat=[];
  t.seasons=(x.seasons||[]).map(function(se){var sm=ms[String(se.n)]||{},em=sm.episodes||{};return {n:se.n,name:sm.name||se.name||('Season '+se.n),eps:(se.episodes||[]).map(function(e0){var e=bestCopy(e0),p=null;[e0].concat(e0.versions||[]).forEach(function(f){var q=w[f.id];if(q&&!q.gone&&(!p||q.at>p.at))p=q});var x2=em[String(e.e)]||{};var ep={id:e.id,s:se.n,e:e.e,title:x2.name||e.title||('Episode '+e.e),ov:x2.overview||'',still:x2.still?img(x2.still,'w300'):'',ext:e.ext,codec:e.codec,quality:e.quality,pos:p&&p.pos||0,dur:p&&p.dur||0,at:p&&p.at||0,done:!!(p&&p.done)};flat.push(ep);return ep})}}).filter(function(s){return s.eps.length});
  if(!flat.length)return;var last=null;flat.forEach(function(e){if(e.at&&(!last||e.at>last.at))last=e});
  var next=flat[0];if(last){t.lastAt=last.at;if(!last.done)next=last;else{var i=flat.indexOf(last);next=flat[i+1]||null}}
  t.flat=flat;t.next=next;t.started=!!(last&&next);t.done=!!(last&&!next);t.uhd=/4K|2160/i.test(x.quality||'');if(next){t.play=next.id;t.label=(next.pos>30000&&!next.done?'Resume':'Play')+' S'+next.s+':E'+next.e;t.prog=next.dur&&next.pos?Math.min(1,next.pos/next.dur):0}else{t.play=flat[0].id;t.label='Watch again'}
  if(kidsOK(t)){T.push(t);byId[t.id]=t}});
 S.titles=T;S.byId=byId;
 var list=S.sync&&S.sync.lists&&S.sync.lists[S.pid]||{};T.forEach(function(t){var l=list[t.id];t.inList=!!(l&&l.on)});
 S.stream.forEach(function(r){r.items.forEach(function(t){S.byId[t.id]=t})});
}
function base(x,m,type){return {id:x.id,type:type,raw:x,meta:m,title:m&&m.title||x.title,year:m&&m.year||x.year||0,overview:m&&m.overview||'',genres:m&&m.genres||[],rating:m&&m.vote||0,cert:m&&m.cert||'',runtime:m&&m.runtime||0,cast:m&&m.cast||[],director:m&&(m.director||m.creator)||'',poster:m&&m.poster?img(m.poster,'w342'):'',backdrop:m&&m.backdrop?img(m.backdrop,'w780'):'',added:x.added||0,quality:x.quality||'',collection:x.collection&&x.collection.name||'',label:'Play'}}
function by(k,dir){return function(a,b){return dir*((a[k]>b[k])-(a[k]<b[k]))}}
function rowsFor(page){
 var T=S.titles,rows=[],pool=page==='movies'?T.filter(function(t){return t.type==='movie'}):page==='tv'?T.filter(function(t){return t.type==='show'}):T;
 if(page==='collections'){var c={};T.forEach(function(t){if(t.collection)(c[t.collection]=c[t.collection]||[]).push(t)});Object.keys(c).sort().forEach(function(k){if(c[k].length>=2)rows.push({title:k,items:c[k].sort(by('year',1))})});return rows}
 var cont=pool.filter(function(t){return t.started&&!t.done}).sort(by('lastAt',-1));if(cont.length)rows.push({title:'Continue watching',icon:I.play,items:cont});
 if(page==='home'&&S.dl.length)rows.push({title:'Downloading now',icon:I.download,items:S.dl,kind:'dl'});
 var lst=pool.filter(function(t){return t.inList});if(lst.length)rows.push({title:'My List',icon:I.check,items:lst});
 rows.push({title:'Recently added',icon:I.fire,items:pool.slice().sort(by('added',-1)).slice(0,30),tagNew:true});
 var rated=pool.filter(function(t){return t.rating>=5}).sort(by('rating',-1)).slice(0,10);if(rated.length>=5)rows.push({title:'Top 10 in your collection',icon:I.crown,items:rated,kind:'top'});
 if(page==='home'){S.stream.forEach(function(r){rows.push(r)})}
 // Because you watched: what you finished last, and the titles that share two of its genres
 var seen=pool.filter(function(t){return t.lastAt&&t.genres.length}).sort(by('lastAt',-1))[0];
 if(seen){var g0={};seen.genres.forEach(function(x){g0[x]=1});var sim=pool.filter(function(t){return t!==seen&&!t.started&&!t.done&&t.genres.filter(function(x){return g0[x]}).length>=Math.min(2,seen.genres.length)});if(sim.length>=4)rows.push({title:'Because you watched '+seen.title,icon:I.ghost,items:sim.sort(by('rating',-1))})}
 if(page==='home'){var tv=T.filter(function(t){return t.type==='show'});if(tv.length)rows.push({title:'TV shows',icon:I.tv,items:tv.sort(by('title',1))})}
 var uhd=pool.filter(function(t){return t.uhd});if(uhd.length>=3)rows.push({title:'4K & HDR',icon:I.uhd,items:uhd.sort(by('added',-1))});
 var g={};pool.forEach(function(t){t.genres.forEach(function(x){(g[x]=g[x]||[]).push(t)})});
 Object.keys(g).sort(function(a,b){return g[b].length-g[a].length}).filter(function(k){return g[k].length>=4}).slice(0,page==='home'?6:12).forEach(function(k){rows.push({title:k,items:g[k].sort(by('rating',-1))})});
 rows.push({title:page==='tv'?'All shows A–Z':'All movies A–Z',items:(page==='home'?T.filter(function(t){return t.type==='movie'}):pool).slice().sort(by('title',1))});
 var again=pool.filter(function(t){return t.done});if(again.length)rows.push({title:'Watch it again',icon:I.restart,items:again.sort(by('lastAt',-1))});
 return rows.filter(function(r){return r.items.length});
}

// ------------------------------------------------------------------ remote-driven focus
// The current view registers rows of focusable elements (data-r/data-c in the markup) with an action each; the rail
// down the left (data-nav) is its own column, reached with LEFT from the first card of a row.
var V={rows:[],r:0,c:[],acts:{},onBack:null,onMove:null,rail:[],inRail:false,ri:0};
function mount(html,acts,opts){opts=opts||{};stopGhosts();app.innerHTML=html;V={rows:[],r:opts.r||0,c:[],acts:acts||{},onBack:opts.onBack||null,onMove:opts.onMove||null,rail:[],inRail:false,ri:0};
 var els=app.querySelectorAll('[data-r]');for(var i=0;i<els.length;i++){var e=els[i],r=+e.getAttribute('data-r'),c=+e.getAttribute('data-c');(V.rows[r]=V.rows[r]||[])[c]=e}
 V.rows=V.rows.filter(function(x){return x&&x.length});V.rows.forEach(function(row,i){V.rows[i]=row.filter(Boolean)});V.c=V.rows.map(function(){return 0});if(opts.c!=null)V.c[V.r]=opts.c;
 var rl=app.querySelectorAll('[data-nav]');for(var j=0;j<rl.length;j++)V.rail.push(rl[j]);
 V.ri=Math.max(0,V.rail.map(function(e){return e.classList.contains('on')}).indexOf(true));if(!V.rows.length&&V.rail.length)V.inRail=true;
 var lc=$('#railghost');if(lc){railGhost=startGhost('railghost','idle');railGhost.fps=10}else railGhost=null;
 paint();backBtn()}
function backBtn(){if(APPMODE)return;var b=$('#bk');if(!b){b=document.createElement('div');b.id='bk';b.innerHTML='&#8249; Back';document.body.appendChild(b)}
 b.style.display=!boot.on&&!P.open&&(V.onBack||S.page!=='home')?'block':'none'}
function cur(){if(V.inRail)return V.rail[V.ri]||null;var row=V.rows[V.r];return row?row[Math.min(V.c[V.r]||0,row.length-1)]:null}
function paint(){var f=app.querySelectorAll('.f');for(var i=0;i<f.length;i++)f[i].classList.remove('f');var e=cur();if(!e)return;e.classList.add('f');if(V.inRail)return;
 var track=e.closest('.track');if(track){var x=Math.max(0,e.offsetLeft-160);track.style.transform='translateX('+(-x)+'px)'}
 var rin=e.closest('.rowsin');if(rin){var row=e.closest('.row');rin.style.transform='translateY('+(-Math.max(0,row.offsetTop-10))+'px)'}
 var gin=e.closest('.gin');if(gin){gin.style.transform='translateY('+(-Math.max(0,e.offsetTop-20))+'px)'}
 var pin=e.closest('.pin');if(pin){pin.style.transform='translateY('+(-Math.max(0,e.offsetTop-60))+'px)'}
 var eps=e.closest('.epsin');if(eps){eps.style.transform='translateY('+(-Math.max(0,e.offsetTop-20))+'px)'}
 if(V.onMove)V.onMove(e)}
function move(dr,dc){
 if(V.inRail){if(dr){V.ri=Math.max(0,Math.min(V.rail.length-1,V.ri+dr))}else if(dc>0&&V.rows.length){V.inRail=false}paint();return}
 if(!V.rows.length){if(V.rail.length)V.inRail=true;paint();return}
 if(dr){var n=V.r+dr;if(n<0||n>=V.rows.length)return;V.r=n}
 if(dc){var row=V.rows[V.r];var c=Math.min(V.c[V.r]||0,row.length-1)+dc;if(c<0){if(V.rail.length){V.inRail=true;paint()}return}if(c>=row.length)return;V.c[V.r]=c}paint()}
function act(){var e=cur();if(!e)return;if(V.inRail){var n=e.getAttribute('data-nav');if(n==='surprise')return surprise();go(n);return}var a=V.acts[e.getAttribute('data-a')];if(a)a(e)}
function onKey(k){if(tour.on){tour.key(k);return true}if(P.open){P.key(k);return true}
 if(k===KEY.U){move(-1,0)}else if(k===KEY.D){move(1,0)}else if(k===KEY.L){move(0,-1)}else if(k===KEY.R){move(0,1)}else if(k===KEY.OK){act()}
 else if(inK(k,KEY.BACK)){if(V.inRail&&V.rows.length){V.inRail=false;paint()}else if(V.onBack)V.onBack();else if(S.page!=='home')go('home');else{try{window.close()}catch(e){}}}
 else if(k===KEY.YELLOW){surprise()}
 else return false;return true}
document.addEventListener('keydown',function(ev){var k=ev.keyCode;if(needFull()&&!inK(k,KEY.BACK)){ev.preventDefault();goFull();return}
 if(k>=37&&k<=40)lockPtr.keyAt=Date.now();if(inK(k,KEY.BACK))trapBack.keyAt=Date.now();
 if(kb.on&&kb.key(k)){ev.preventDefault();return}
 if(onKey(k))ev.preventDefault()},true);
// TV Browser (bookmark): the remote's arrows move a mouse pointer; pointer lock hides it and turns its movements into arrow presses
function lockPtr(){if(APPMODE||lockPtr.no||document.pointerLockElement)return;var d=document.documentElement;if(!d.requestPointerLock){lockPtr.no=true;return}
 try{var p=d.requestPointerLock();if(p&&p.then)p.then(null,function(){})}catch(e){}}
lockPtr.keyAt=0;
function trapBack(){if(APPMODE||trapBack.on)return;trapBack.on=true;try{history.pushState({gf:1},'',location.href)}catch(e){}}
window.addEventListener('popstate',function(){if(APPMODE||!trapBack.on)return;try{history.pushState({gf:1},'',location.href)}catch(e){}
 var keyBack=Date.now()-(trapBack.keyAt||0)<500;if(!keyBack&&!boot.on)onKey(KEY.BACK[1])});
if(!APPMODE)(function(){var ax=0,ay=0,STEP=60;
 document.addEventListener('pointerlockchange',function(){ax=ay=0});
 document.addEventListener('mousemove',function(){if(P.open&&!P.ctl&&!document.pointerLockElement)bump()},true);
 document.addEventListener('mousemove',function(e){if(!document.pointerLockElement||boot.on||!V)return;if(Date.now()-lockPtr.keyAt<1000)return;
  var dx=e.movementX||0,dy=e.movementY||0;ax+=dx;ay+=dy;
  while(Math.abs(ax)>=STEP||Math.abs(ay)>=STEP){if(Math.abs(ax)>=Math.abs(ay)){onKey(ax>0?KEY.R:KEY.L);ax-=ax>0?STEP:-STEP;ay=0}else{onKey(ay>0?KEY.D:KEY.U);ay-=ay>0?STEP:-STEP;ax=0}}},true)})();
document.addEventListener('click',function(ev){if(boot.on||!V)return;if(needFull()){goFull()}
 if(document.pointerLockElement){if(Date.now()-(lockPtr.clickAt||0)<350){lockPtr.no=true;document.exitPointerLock();toast('Pointer back');return}lockPtr.clickAt=Date.now()}
 lockPtr();trapBack();ev.preventDefault();
 var pk=ev.target&&ev.target.closest&&ev.target.closest('[data-pk]');
 if(ev.target&&ev.target.closest&&ev.target.closest('#bk')){onKey(KEY.BACK[1]);return}
 if(tour.on){tour.key(KEY.OK);return}
 var pb=ev.target&&ev.target.closest&&ev.target.closest('[data-pb]');
 if(P.open){if(pb){P.row='btn';P.act(pb.getAttribute('data-pb'));return}if(pk){P.key(+pk.getAttribute('data-pk'));return}
  var bar=ev.target&&ev.target.closest&&ev.target.closest('#player .bar');if(bar&&video.duration){var rc=bar.getBoundingClientRect();P.seekTo=-1;seekBy((ev.clientX-rc.left)/rc.width*video.duration-video.currentTime);return}
  if(!P.ctl&&!video.paused){bump();return}P.key(KEY.OK);return}
 var el=!document.pointerLockElement&&ev.target&&ev.target.closest&&ev.target.closest('[data-r],[data-nav]');
 if(el){if(el.hasAttribute('data-nav')){V.inRail=true;V.ri=V.rail.indexOf(el);paint();act();return}for(var r=0;r<V.rows.length;r++){var c=V.rows[r].indexOf(el);if(c>=0){V.inRail=false;V.r=r;V.c[r]=c;paint();break}}}
 if(el&&el.tagName==='INPUT'){el.focus();return}act()},true);

// ------------------------------------------------------------------ pages
var PAGES=[['home','HOME',I.home],['movies','FILMS',I.movie],['tv','SHOWS',I.tv],['collections','SETS','F0770'],['search','SEARCH',I.search],['surprise','SURPRISE',I.dice]];
if(PI)PAGES.push(['requests','REQUESTS',I.download]);PAGES.push(['settings','SETTINGS',I.cog]);
function navHtml(){var p=prof();return '<nav class="rail"><div class="logo"><canvas id="railghost" width="116" height="116"></canvas><b>GFLIX</b></div>'+PAGES.map(function(pg){return '<a class="nav'+(S.page===pg[0]?' on':'')+'" data-nav="'+pg[0]+'">'+ico(pg[2])+'<span>'+pg[1]+'</span></a>'}).join('')+'<div class="who"><i>'+esc(p.avatar||'')+'</i>'+esc((p.name||'').toUpperCase())+'</div></nav>'}
function card(t,r,c,row){var tag='';if(t.stream)tag='<span class="tag">'+esc(t.svc)+'</span>';else if(row&&row.tagNew&&Date.now()-(t.added||0)<7*86400000)tag='<span class="tag p">NEW</span>';else if(t.uhd&&row&&row.title!=='4K & HDR')tag='<span class="tag">4K</span>';
 var bar=t.prog?'<div class="bar"><i style="width:'+Math.round(t.prog*100)+'%"></i></div>':'';var rank=row&&row.kind==='top'?'<span class="rank">'+(c+1)+'</span>':'';var done=t.done&&!t.stream?'<span class="done">'+ico(I.check)+'</span>':'';
 return '<div class="card" data-r="'+r+'" data-c="'+c+'" data-a="open" data-id="'+esc(t.id)+'">'+(t.poster?'<img src="'+esc(t.poster)+'" alt="">':'<div class="nm">'+esc(t.title)+'</div>')+tag+done+bar+rank+'</div>'}
function dlCard(d,r,c){return '<div class="card chip" data-r="'+r+'" data-c="'+c+'" data-a="reqs">'+ico(I.download)+'<b>'+esc(d.title)+'<br><span style="color:var(--p)">'+(d.pct||0)+'%'+(d.timeleft?' · '+esc(d.timeleft.replace(/^00:/,'')):'')+'</span></b></div>'}
function go(page){S.page=page;clearInterval(reqPage.iv);if(page==='search')return showSearch();if(page==='settings')return showSettings();if(page==='requests')return reqPage();showRows(page)}
function showRows(page){
 var rows=rowsFor(page);
 var html=navHtml()+'<div class="main"><div class="bill" id="bill"></div><div class="rows'+(page==='collections'?' full':'')+'"><div class="rowsin">'+rows.map(function(r,i){return '<div class="row"><h2>'+(r.icon?ico(r.icon):'')+esc(r.title)+'</h2><div class="track">'+r.items.slice(0,60).map(function(t,j){return r.kind==='dl'?dlCard(t,i,j):card(t,i,j,r)}).join('')+'</div></div>'}).join('')+'</div></div></div>';
 var acts={open:function(e){openTitle(e.getAttribute('data-id'))},reqs:function(){go('requests')}};
 mount(html,acts,{r:0,onMove:function(e){var t=S.byId[e.getAttribute('data-id')];if(t&&page!=='collections')billboard(t)}});
 if(!rows.length)$('#bill').innerHTML='<div class="in"><h1>Your library is empty</h1><p>No films found in your folders. Settings → Change folders to pick different ones.</p></div>';
}
function billboard(t){var b=$('#bill');if(!b)return;b.innerHTML=(t.backdrop?'<img src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><div class="kind">'+esc(t.stream?'Popular on '+t.svc:t.type==='show'?'TV show':'Film')+'</div><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p>'+esc(t.overview)+'</p></div>';if(t.poster)posterGlow(t.poster)}
function metaLine(t){var a=[];if(t.rating)a.push('★ '+(+t.rating).toFixed(1));if(t.year)a.push(t.year);if(t.type==='show'&&t.seasons)a.push(t.seasons.length+(t.seasons.length===1?' season':' seasons'));else if(t.runtime)a.push(Math.floor(t.runtime/60)+'h '+t.runtime%60+'m');if(t.cert)a.push(t.cert);if(t.quality)a.push(t.quality);if(t.genres.length)a.push(t.genres.slice(0,3).join(' · '));if(t.stream)a.push(t.svc);return a.join('   ')}
// Surprise me: something you haven't seen, the better rated the likelier; Ghost says what he picked
function surprise(){var pool=S.titles.filter(function(t){return !t.done&&!t.started&&t.poster});if(!pool.length)pool=S.titles.slice();if(!pool.length)return toast('Nothing to pick from yet');
 var w=pool.map(function(t){return 1+Math.max(0,(t.rating||5)-5)}),sum=w.reduce(function(a,b){return a+b},0),r=Math.random()*sum,i=0;while(i<w.length-1&&(r-=w[i])>0)i++;var t=pool[i];
 ghostSay(['Tonight: '+t.title+'. Trust me.','How about '+t.title+'?','Dice say '+t.title+'.','Not seen '+t.title+' yet? Sorted.'][Math.floor(Math.random()*4)]);openTitle(t.id)}

// ---- title page
function openTitle(id){var t=S.byId[id];if(!t)return;var back=S.page;
 if(t.stream)return streamPage(t,back);
 var season=t.next?t.next.s:(t.seasons?t.seasons[0].n:0);
 function draw(keep){var r=0,acts={},html='<div class="detail">'+(t.backdrop?'<img class="bg" src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><div class="kind">'+esc(t.type==='show'?'TV show':'Film')+(t.collection?' · '+esc(t.collection):'')+'</div><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p class="ov">'+esc(t.overview)+'</p>';
  var facts=[];if(t.cast.length)facts.push('Cast: '+t.cast.slice(0,4).map(function(c){return c.name}).join(', '));if(t.director)facts.push((t.type==='show'?'Created by: ':'Director: ')+t.director);if(facts.length)html+='<div class="facts">'+esc(facts.join('     '))+'</div>';
  var b=[],c=0;function btn(a,label,icon,cls){b.push('<div class="btn'+(cls?' '+cls:'')+'" data-r="'+r+'" data-c="'+(c++)+'" data-a="'+a+'">'+ico(icon)+esc(label)+'</div>')}
  btn('play',t.type==='movie'?(t.started?'Resume':t.done?'Play again':'Play'):t.label,I.play,'pri');acts.play=function(){playTitle(t,t.play)};
  btn('list',t.inList?'My List':'My List',t.inList?I.check:I.plus,t.inList?'lit':'');acts.list=function(){toggleList(t);draw(true)};
  if(t.type==='movie'&&t.started){btn('over','Start over',I.restart);acts.over=function(){playTitle(t,t.play,true)}}
  if(t.meta&&t.meta.id){btn('trailer','Trailer',I.youtube);acts.trailer=function(){trailer(t)}}
  btn('watched',t.done?'Mark unwatched':'Mark watched',t.done?I.eyeoff:I.eye);acts.watched=function(){markWatched(t,!t.done);draw(true)};
  btn('fix',t.meta?'Wrong match?':'Find on TMDB',I.fix);acts.fix=function(){fixMatch(t,back)};
  html+='<div class="btns">'+b.join('')+'</div>';r++;
  if(t.type==='movie'&&t.files.length>1){html+='<div class="sec">Versions in your Drive</div><div class="btns">'+t.files.map(function(f,i){acts['v'+i]=function(){playTitle(t,f.id)};return '<div class="btn small" data-r="'+r+'" data-c="'+i+'" data-a="v'+i+'">'+esc((f.quality||'Video')+(f.hdr?' HDR':'')+' · '+(f.ext||'').toUpperCase()+' · '+((f.size||0)/1073741824).toFixed(1)+' GB')+(tvOK(f)?'':' · not for this TV')+'</div>'}).join('')+'</div>';r++}
  if(t.meta&&t.meta.id)html+='<div class="sec">Where to watch</div><div class="wopts" id="wo"><span style="color:var(--tx2);font-size:13px">Checking the streaming services…</span></div>';
  html+='</div>';
  if(t.type==='show'){var se=t.seasons.filter(function(s){return s.n===season})[0]||t.seasons[0];
   html+='<div class="eps"><div class="btns" style="margin:0 0 8px">'+t.seasons.map(function(s,i){acts['s'+i]=function(){season=s.n;draw();V.r=r;paint()};return '<div class="btn small'+(s.n===season?' lit':'')+'" data-r="'+r+'" data-c="'+i+'" data-a="s'+i+'">'+esc(s.name)+'</div>'}).join('')+'</div><div class="epsin">';r++;
   se.eps.forEach(function(e,i){acts['e'+i]=function(){playTitle(t,e.id)};var st=e.done?'✓ Watched · ':e.pos>30000?'Resume at '+Math.floor(e.pos/60000)+' min · ':'';var pb=e.pos>30000&&!e.done&&e.dur?'<div class="pb"><i style="width:'+Math.round(100*e.pos/e.dur)+'%"></i></div>':'';
    html+='<div class="ep" data-r="'+(r+i)+'" data-c="0" data-a="e'+i+'">'+(e.still?'<img src="'+esc(e.still)+'" alt="">':'<img alt="">')+'<div><b>'+e.e+'.  '+esc(e.title)+(tvOK(e)?'':' <small style="display:inline;color:var(--tx2)">(no TV copy yet)</small>')+'</b><small>'+esc(st+e.ov)+'</small>'+pb+'</div></div>'});
   html+=(window.titleExtras?titleExtras(t,r+se.eps.length,acts):'')+'</div></div>'}else if(window.titleExtras){var tx=titleExtras(t,r,acts);if(tx)html+='<div class="eps"><div class="epsin">'+tx+'</div></div>'}
  html+='</div>';var kr=keep?V.r:0,kc=keep?V.c[V.r]:0;mount(html,acts,{onBack:function(){go(back)},r:kr,c:kc});fitEps();if(t.poster)posterGlow(t.poster);
  if(t.meta&&t.meta.id)whereToWatch(t.meta.type==='movie'?'movie':'tv',t.meta.id,true)}
 draw()}
function toggleList(t){t.inList=!t.inList;if(!S.sync)return;var L=S.sync.lists=S.sync.lists||{};var l=L[S.pid]=L[S.pid]||{};l[t.id]={on:t.inList,at:Date.now()};saveSync(true);toast(t.inList?'Added to My List':'Removed from My List')}
function markWatched(t,done){var ids=t.type==='movie'?[t.play]:t.flat.map(function(e){return e.id});ids.forEach(function(id){setProgress(id,t.id,0,0,done,!done)});build();toast(done?'Marked as watched':'Marked as not watched')}
// the trailer: TMDB's YouTube pick, played in the TV browser's YouTube embed; BACK closes it
function trailer(t){var type=t.meta.type==='movie'?'movie':'tv';tmdb(type+'/'+t.meta.id+'/videos').then(function(j){var v=(j.results||[]).filter(function(x){return x.site==='YouTube'}).sort(function(a,b){return (b.type==='Trailer')-(a.type==='Trailer')+((b.official?1:0)-(a.official?1:0))})[0];
 if(!v)return toast('No trailer for this one');var f=document.createElement('iframe');f.id='trailer';f.allow='autoplay; fullscreen';f.style.cssText='position:absolute;inset:0;width:1280px;height:720px;border:0;z-index:40;background:#000';
 f.src='https://www.youtube-nocookie.com/embed/'+encodeURIComponent(v.key)+'?autoplay=1&rel=0&modestbranding=1&controls=1';document.body.appendChild(f);var prev=V.onBack;V.onBack=function(){f.remove();V.onBack=prev;backBtn()};backBtn();toast('BACK closes the trailer',4000)}).catch(function(){toast('Couldn\'t load the trailer')})}
// Wrong match? Fix it: pick the right film/show from TMDB, remembered for this title, posters and details refreshed
function fixMatch(t,back){var type=t.type==='movie'?'movie':'tv',q=t.raw.title||t.title;
 function show(results,query){var acts={},html=navHtml()+'<div class="page"><h1>'+esc(t.meta?'Wrong match? Pick the right one':'Find on TMDB')+'</h1><p class="sub">'+esc(t.raw.title||t.title)+(t.raw.year?' ('+t.raw.year+')':'')+' · searched “'+esc(query)+'”</p><div class="btns"><div class="btn" data-r="0" data-c="0" data-a="type">'+ico(I.refresh)+esc('Search as a '+(type==='movie'?'TV show':'film')+' instead')+'</div><div class="btn" data-r="0" data-c="1" data-a="kbd">'+ico(I.search)+'Type a different name</div></div><div class="pin" style="margin-top:8px">';
  results.slice(0,16).forEach(function(x,i){acts['x'+i]=function(){pick(x)};var y=(x.release_date||x.first_air_date||'').slice(0,4);html+='<div class="req" data-r="'+(1+i)+'" data-c="0" data-a="x'+i+'">'+(x.poster_path?'<img src="'+img(x.poster_path,'w92')+'" alt="">':'<img alt="">')+'<div><b>'+esc(x.title||x.name)+(y?' ('+y+')':'')+'</b><small>'+esc((x.overview||'').slice(0,140))+'</small></div><div class="state">'+(x.vote_average?'★ '+x.vote_average.toFixed(1):'')+'</div></div>'});
  if(!results.length)html+='<p>Nothing found. Try another name.</p>';html+='</div></div>';
  acts.type=function(){type=type==='movie'?'tv':'movie';run(query)};acts.kbd=function(){kb.open(query,function(v){if(v)run(v)})};
  mount(html,acts,{r:results.length?1:0,onBack:function(){openTitle(t.id)}})}
 function run(query){tmdb('search/'+type,'query='+encodeURIComponent(query)+'&include_adult=false').then(function(j){show(j.results||[],query)}).catch(function(e){toast('TMDB: '+e.message)})}
 function pick(x){var m=S.lib.matches=S.lib.matches||{};m['id:'+t.id]={type:type==='movie'?'movie':'show',id:x.id,score:1,source:'manual',at:Date.now()};delete m[t.raw.key];
  busy('Getting the details…','');ZS.enrich(drive,{movies:t.type==='movie'?[t.raw]:[],shows:t.type==='show'?[t.raw]:[]},S.lib,tmdbKey(),say).then(function(md){S.lib.matches=md.matches;S.lib.meta=md.meta;put('lib',S.lib);build();toast('Fixed: '+(x.title||x.name));openTitle(t.id)}).catch(function(e){toast('Couldn\'t fix it: '+e.message,5000);openTitle(t.id)})}
 run(q)}

// ---- the services' titles + where to watch (TMDB, the user's own key)
function tmdbKey(){return S.auth&&S.auth.settings&&S.auth.settings.tmdbKey||S.lib&&S.lib.settings&&S.lib.settings.tmdbKey||ZF.tmdbKey||''}
function tmdb(path,q){var k=tmdbKey();if(!k)return Promise.reject(new Error('No TMDB key'));return fetch(TM+path+'?api_key='+encodeURIComponent(k)+'&language=en-GB'+(q?'&'+q:'')).then(function(r){return r.json()})}
var SERVICES=[[8,'Netflix'],[9,'Prime Video'],[337,'Disney+'],[531,'Paramount+'],[350,'Apple TV+'],[39,'NOW']];
function streamTitle(x,svc){var id='s:'+x.media+':'+x.id;var t=S.byId[id]||{id:id,stream:true,type:x.media==='movie'?'movie':'show',tmdb:x.id,media:x.media,title:x.title||x.name,year:(x.release_date||x.first_air_date||'').slice(0,4),overview:x.overview,rating:x.vote_average,genres:[],cast:[],poster:img(x.poster_path,'w342'),backdrop:x.backdrop_path?img(x.backdrop_path,'w780'):'',svc:svc||''};S.byId[id]=t;return t}
function loadStreaming(){if(!tmdbKey())return;var owned={};S.titles.forEach(function(t){if(t.meta)owned[(t.meta.type==='movie'?'movie':'tv')+t.meta.id]=1});
 var jobs=SERVICES.map(function(s){return Promise.all(['movie','tv'].map(function(type){return tmdb('discover/'+type,'with_watch_providers='+s[0]+'&watch_region=GB&with_watch_monetization_types=flatrate%7Cfree%7Cads&sort_by=popularity.desc').then(function(j){return (j.results||[]).map(function(x){x.media=type;return x})}).catch(function(){return []})})).then(function(two){var out=[],a=two[0],b=two[1];for(var i=0;i<Math.max(a.length,b.length);i++){if(a[i])out.push(a[i]);if(b[i])out.push(b[i])}
   var items=out.filter(function(x){return x.poster_path&&!owned[x.media+x.id]&&(!prof().kids||x.adult!==true)}).slice(0,24).map(function(x){return streamTitle(x,s[1])});
   return items.length?{title:'Popular on '+s[1],items:items}:null})});
 Promise.all(jobs).then(function(rows){S.stream=rows.filter(Boolean);if(!P.open&&S.page==='home'&&!V.onBack)showRows('home')})}
function streamPage(t,back){var acts={},html='<div class="detail">'+(t.backdrop?'<img class="bg" src="'+esc(t.backdrop)+'" alt="">':'')+'<div class="in"><div class="kind">'+esc(t.svc?'Popular on '+t.svc:t.type==='show'?'TV show':'Film')+'</div><h1>'+esc(t.title)+'</h1><div class="m">'+esc(metaLine(t))+'</div><p class="ov">'+esc(t.overview||'')+'</p>';
 if(PI){html+='<div class="btns"><div class="btn pri" data-r="0" data-c="0" data-a="req">'+ico(I.download)+(t.requested?'Requested ✓':'Request it')+'</div></div>';acts.req=function(){request(t)}}
 html+='<div class="sec">Where to watch</div><div class="wopts" id="wo"><span style="color:var(--tx2);font-size:13px">Checking…</span></div>'+(PI?'':'<p style="margin-top:16px;color:var(--tx2);font-size:14px">To get it in Gflix, use Request on your phone or Fire Stick.</p>')+'</div></div>';
 mount(html,acts,{onBack:function(){go(back)}});if(t.poster)posterGlow(t.poster);whereToWatch(t.media,t.tmdb,false)}
function fitEps(){var i=$('.detail .in'),e=$('.detail .eps');if(i&&e)e.style.top=Math.max(330,i.offsetTop+i.offsetHeight+8)+'px'}
function whereToWatch(type,id,own){tmdb(type+'/'+id+'/watch/providers').then(function(j){var gb=j.results&&j.results.GB||{};var el=$('#wo');if(!el)return;var html=own?'<div class="wopt"><span class="z">G</span><div><b>Gflix</b><small>In your library</small></div></div>':'';var seen={};
 [['flatrate','Included',''],['free','Free',''],['ads','Free with ads',''],['rent','Rent','r'],['buy','Buy','r']].forEach(function(k){(gb[k[0]]||[]).forEach(function(p){var key=p.provider_name+(k[2]?k[0]:'');if(seen[key])return;seen[key]=1;var addon=k[0]==='flatrate'&&/channel/i.test(p.provider_name);html+='<div class="wopt"><img src="'+img(p.logo_path,'w92')+'" alt=""><div><b>'+esc(p.provider_name)+'</b><small class="'+(addon?'a':k[2])+'">'+(addon?'Paid add-on':k[1])+'</small></div></div>'})});
 el.innerHTML=html||'<span style="color:var(--tx2);font-size:13px">Not streaming in the UK right now.</span>';fitEps()}).catch(function(){var el=$('#wo');if(el)el.innerHTML='';fitEps()})}

// ---- requests (Radarr / Sonarr on the laptop, through the Pi) and what's downloading
function request(t){toast('Asking the Pi…');pi('/api/request',{type:t.type==='movie'?'movie':'show',tmdb:t.tmdb}).then(function(j){t.requested=true;toast(j.message||'Requested',5000);loadDl()}).catch(function(e){toast(e.message,6000)})}
function loadDl(){if(!PI)return Promise.resolve();return pi('/api/requests').then(function(j){S.dl=(j.items||[]).map(function(d,i){d.id='dl'+i;return d})}).catch(function(){})}
function reqPage(){var acts={};function draw(){var html=navHtml()+'<div class="main"><div class="page"><h1>Requests</h1><p class="sub">What Radarr and Sonarr on the laptop are downloading for Gflix right now. Films arrive in your Drive once they\'re converted for the TV.</p><div class="pin">';
  if(!S.dl.length)html+='<p>Nothing downloading at the moment. Find something on Search (films and shows you don\'t have yet show a Request button).</p>';
  S.dl.forEach(function(d,i){html+='<div class="req" data-r="'+i+'" data-c="0" data-a="n"><div style="width:56px;height:56px;border-radius:12px 4px 12px 4px;background:linear-gradient(135deg,var(--p),var(--pa));display:grid;place-items:center;color:var(--on);font-size:26px">'+ico(d.kind==='movie'?I.movie:I.tv)+'</div><div><b>'+esc(d.title)+'</b><small>'+esc(d.state)+(d.timeleft?' · '+esc(d.timeleft)+' left':'')+'</small><div class="rbar"><i style="width:'+(d.pct||0)+'%"></i></div></div><div class="state on">'+(d.pct||0)+'%</div></div>'});
  html+='</div></div></div>';mount(html,acts,{onBack:function(){go('home')}})}
 draw();reqPage.iv=setInterval(function(){loadDl().then(function(){if(S.page==='requests'&&!P.open)draw()})},8000)}
reqPage.iv=null;

// ---- on-screen keyboard (the TV has no keyboard); the input also takes the TV's own typing when it has one
var kb={on:false,val:'',cb:null,row:0,col:0,ROWS:['ABCDEFGHIJKLM','NOPQRSTUVWXYZ','1234567890']};
kb.open=function(v,cb){kb.on=true;kb.val=v||'';kb.cb=cb;kb.row=0;kb.col=0;kb.draw()};
kb.draw=function(){var h='<div class="search"><input id="q" value="'+esc(kb.val)+'" readonly><span>Arrows + OK to type · BACK when done</span></div><div class="kbd">';
 kb.ROWS.forEach(function(r,ri){r.split('').forEach(function(ch,ci){h+='<div class="k'+(kb.row===ri&&kb.col===ci?' f':'')+'">'+ch+'</div>'})});
 [['SPACE',2],['DEL',2],['CLEAR',2],['DONE',2]].forEach(function(x,i){h+='<div class="k w'+(kb.row===3&&kb.col===i?' f':'')+'">'+x[0]+'</div>'});h+='</div>';
 var el=$('#kbwrap');if(!el){el=document.createElement('div');el.id='kbwrap';el.style.cssText='position:absolute;left:var(--rail);right:0;top:0;height:300px;z-index:8;background:linear-gradient(var(--bg2),var(--bg));border-bottom:1px solid var(--stroke)';document.body.appendChild(el)}el.innerHTML=h};
kb.close=function(){kb.on=false;var el=$('#kbwrap');if(el)el.remove();if(kb.cb)kb.cb(kb.val)};
kb.key=function(k){if(!kb.on)return false;var cols=kb.row<3?kb.ROWS[kb.row].length:4;
 if(k===KEY.U){kb.row=Math.max(0,kb.row-1);kb.col=Math.min(kb.col,(kb.row<3?kb.ROWS[kb.row].length:4)-1)}else if(k===KEY.D){kb.row=Math.min(3,kb.row+1);kb.col=Math.min(kb.col,(kb.row<3?kb.ROWS[kb.row].length:4)-1)}
 else if(k===KEY.L)kb.col=Math.max(0,kb.col-1);else if(k===KEY.R)kb.col=Math.min(cols-1,kb.col+1);
 else if(k===KEY.OK){if(kb.row<3)kb.val+=kb.ROWS[kb.row][kb.col];else if(kb.col===0)kb.val+=' ';else if(kb.col===1)kb.val=kb.val.slice(0,-1);else if(kb.col===2)kb.val='';else{kb.close();return true}if(kb.live)kb.live(kb.val)}
 else if(inK(k,KEY.BACK)){kb.close();return true}else return false;kb.draw();return true};

// ---- search: your library, the services' titles, and anything else on TMDB (Request it)
function showSearch(q0){var acts={open:function(e){openTitle(e.getAttribute('data-id'))},q:function(){kb.live=function(v){run(v,true)};kb.open(SQ.q||'',function(v){kb.live=null;run(v)})}};
 var res=[];function run(q,live){SQ.q=q;q=(q||'').trim().toLowerCase();res=q.length<2?[]:S.titles.concat(Object.keys(S.byId).map(function(k){return S.byId[k]}).filter(function(t){return t.stream})).filter(function(t){return (t.title+' '+t.year+' '+t.genres.join(' ')+' '+t.cast.map(function(c){return c.name}).join(' ')).toLowerCase().indexOf(q)>=0}).slice(0,36);
  draw(q,live);if(!live&&q.length>=2&&tmdbKey()&&res.length<18){var want=q;tmdb('search/multi','query='+encodeURIComponent(q)+'&include_adult=false').then(function(j){if(SQ.q.trim().toLowerCase()!==want)return;var own={};res.forEach(function(t){own[t.id]=1;if(t.meta)own['s:'+(t.meta.type==='movie'?'movie':'tv')+':'+t.meta.id]=1});
   (j.results||[]).filter(function(x){return ((x.media_type==='movie'||x.media_type==='tv')&&x.poster_path)||(x.media_type==='person'&&x.profile_path&&window.personTitle)}).forEach(function(x){x.media=x.media_type;var t=x.media_type==='person'?personTitle(x):streamTitle(x,'');if(!own[t.id]&&res.length<36){own[t.id]=1;res.push(t)}});draw(q,false)}).catch(function(){})}}
 function draw(q,live){var html=navHtml()+'<div class="main"><div class="search"><input id="q" placeholder="Search films, shows, people, genres" value="'+esc(SQ.q||'')+'" data-r="0" data-c="0" data-a="q" readonly><span id="qn">'+(q.length<2?'':res.length+' results')+'</span></div><div class="grid"><div class="gin">'+res.map(function(t,i){return card(t,1+Math.floor(i/9),i%9,null)}).join('')+'</div></div></div>';
  var keepR=V.r,keepC=V.c[V.r];mount(html,acts,{r:live?0:keepR,c:live?0:keepC,onBack:function(){go('home')}});if(live)kb.draw()}
 SQ.q=q0||'';run(SQ.q);if(!q0)acts.q()}
// ---- settings
function showSettings(r0){var ps=S.sync&&S.sync.profiles||{};var ids=Object.keys(ps).filter(function(k){return !ps[k].deleted});var acts={},r=0;
 var html=navHtml()+'<div class="main"><div class="page"><h1>Settings</h1><p class="sub">Linked to '+esc(S.auth&&S.auth.account||'')+' · library scanned '+(S.lib&&S.lib.at?new Date(S.lib.at).toLocaleString('en-GB'):'—')+' · Gflix '+VERSION+(PI?' on the Pi':' from GitHub')+'</p><div class="pin">';
 html+='<div class="sec">Who\'s watching</div><div class="btns">'+ids.map(function(id,i){acts['p'+i]=function(){S.pid=id;put('pid',id);build();toast('Watching as '+(ps[id].name||''));go('home')};return '<div class="btn'+(id===S.pid?' lit':'')+'" data-r="'+r+'" data-c="'+i+'" data-a="p'+i+'">'+(ps[id].kids?ico(I.child):'')+esc((ps[id].avatar?ps[id].avatar+' ':'')+(ps[id].name||'Profile'))+'</div>'}).join('')+'</div>';r++;
 html+='<div class="sec">Look</div><div class="btns"><div class="btn" data-r="'+r+'" data-c="0" data-a="look">'+ico(I.palette)+esc(LOOKS.filter(function(l){return l[0]===lookName()})[0][1])+'</div><div class="pal"><i style="color:var(--p);background:var(--p)"></i><i style="color:var(--a);background:var(--a)"></i></div></div><p>'+(lookName()==='room'?'The colours follow the bedroom lights, like the Ghost app\'s Room Glow.':lookName()==='poster'?'The colours come from the poster you\'re looking at.':'Ghost\'s own Blue Dream colours.')+'</p>';r++;
 acts.look=function(){var ls=LOOKS.filter(function(l){return PI||l[0]!=='room'});var n=ls[(ls.map(function(l){return l[0]}).indexOf(lookName())+1)%ls.length][0];put('look',n);applyLook();showSettings(r0)};
 var subsOn=!!get('subs'),ambOn=!!get('ambient'),osOK=!!(window.osKey&&(osKey()||S.osPi));
 html+='<div class="sec">Playing</div><div class="btns"><div class="btn'+(subsOn?' lit':'')+'" data-r="'+r+'" data-c="0" data-a="subs">'+ico(I.cc)+'Subtitles: '+(subsOn?'on':'off')+'</div>'+(PI?'<div class="btn'+(ambOn?' lit':'')+'" data-r="'+r+'" data-c="1" data-a="amb">'+ico(I.bulb)+'Ambient lights: '+(ambOn?'on':'off')+'</div>':'')+'<div class="btn" data-r="'+r+'" data-c="2" data-a="speed">'+ico(I.speed)+'Test connection speed</div></div><p>'+(PI?(osOK?'Subtitles come from OpenSubtitles (your key, set in the phone app). ':'Subtitles need an OpenSubtitles key in the phone app\'s settings, then link the TV again. ')+'Ambient lights: the bedroom lights follow the colours of the film, like the phone app does. ':'')+'Playback speed: YELLOW while a film plays.</p>';r++;
 acts.subs=function(){put('subs',!subsOn);showSettings(r0)};acts.amb=function(){put('ambient',!ambOn);if(ambOn&&P.open)ambient.stop();showSettings(r0)};acts.speed=speedTest;
 html+='<div class="sec">Library</div><div class="btns"><div class="btn" data-r="'+r+'" data-c="0" data-a="reload">'+ico(I.refresh)+'Reload library</div><div class="btn" data-r="'+r+'" data-c="1" data-a="folders">'+ico(I.folder)+'Change folders</div><div class="btn" data-r="'+r+'" data-c="2" data-a="unlink">'+ico(I.link)+'Link this TV again</div><div class="btn" data-r="'+r+'" data-c="3" data-a="tour">'+ico(I.ghost)+'Show the tour</div></div><p>This TV finds the films in your Movies and TV folders by itself and checks again every few hours. Reload library looks for new ones now.</p>';r++;
 acts.reload=function(){loadAll(true).then(function(){go('home')}).catch(function(e){toast('Couldn\'t reload: '+e.message,5000);go('home')})};acts.folders=function(){S.auth.folders=null;put('auth',S.auth);folderPicker().then(function(){return loadAll(true)}).then(function(){go('home')})};acts.unlink=function(){S.auth=null;put('auth',null);showLink()};acts.tour=function(){tour.start(true)};
 if(window.settingsExtras){var sx=settingsExtras(r,acts,r0);html+=sx.html;r=sx.r}
 html+='</div></div></div>';mount(html,acts,{r:r0||0,onBack:function(){go('home')}})}
// how fast Drive delivers here: one connection, then four at once (the player's way); on the Pi it's the Pi's own line
function speedTest(){var t=S.titles.filter(function(x){return x.type==='movie'&&x.files.some(tvOK)})[0];if(!t)return toast('No film to test with');var f=t.files.filter(tvOK)[0];toast('Testing… (about 15 seconds)',15000);
 var p=PI?handToken().then(function(){return pi('/api/speed?id='+encodeURIComponent(f.id)+'&s='+SESSION)}).then(function(j){return [j['1'],j['4']]}):(function(){var B=4*1048576,url=API+'files/'+f.id+'?alt=media&supportsAllDrives=true',mid=Math.floor((f.size||B*20)/2);
  function grab(a){return drive(url,{headers:{Range:'bytes='+a+'-'+(a+B-1)}}).then(function(r){return r.arrayBuffer()})}
  var t0=Date.now();return grab(mid).then(function(){return grab(mid+B)}).then(function(){var one=2*B*8/1e6/((Date.now()-t0)/1000);var t1=Date.now();return Promise.all([0,1,2,3].map(function(i){return grab(mid+B*(4+i))})).then(function(){return [one,4*B*8/1e6/((Date.now()-t1)/1000)]})})})();
 p.then(function(r){var one=Math.round(r[0]),four=Math.round(r[1]);toast('Drive → '+(PI?'Pi':'TV')+': '+one+' Mbit/s on one connection, '+four+' Mbit/s on four. '+(four>=25?'Plenty for 1080p.':four>=12?'Fine for 1080p; 4K may buffer.':'Slow tonight: films may buffer.'),12000);report('speed test '+one+'/'+four)}).catch(function(e){toast('Test failed: '+e.message,6000)})}

// ------------------------------------------------------------------ watch state (shared with the other apps)
var saveT=null;
function setProgress(fileId,titleId,pos,dur,done,undo){if(!S.sync)return;var W=S.sync.watch=S.sync.watch||{};var w=W[S.pid]=W[S.pid]||{};var o=w[fileId]||{};o.pos=done||undo?0:Math.round(pos);o.dur=Math.round(dur)||o.dur||0;o.at=Date.now();o.done=!!done;o.title=titleId;w[fileId]=o;saveSync(done||undo)}
function saveSync(now){clearTimeout(saveT);saveT=setTimeout(pushSync,now?500:60000)}
function pushSync(){if(!S.sync)return Promise.resolve();put('sync',S.sync);
 if(!S.syncFile){var b='zflixsync',body='--'+b+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify({name:'zflix-sync.json',parents:['appDataFolder']})+'\r\n--'+b+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(S.sync)+'\r\n--'+b+'--';
  return drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body:body}).then(function(r){return r.json()}).then(function(j){if(j.id)S.syncFile=j.id}).catch(function(e){report('sync create '+e.message)})}
 return readFile(S.syncFile).then(function(remote){['watch','lists'].forEach(function(sec){var rs=remote[sec]=remote[sec]||{};var ls=S.sync[sec]||{};Object.keys(ls).forEach(function(pid){var r=rs[pid]=rs[pid]||{},l=ls[pid];Object.keys(l).forEach(function(k){if(!r[k]||(l[k].at||0)>(r[k].at||0))r[k]=l[k]})})});S.sync=remote;
  return drive(UP+S.syncFile+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(remote)})}).catch(function(e){console.log('sync',e)})}

// ------------------------------------------------------------------ player
var JOKES=['Rolling one up while the film loads… 🌿','Patience, young grasshopper. Good things come to those who toke.','Grinding the herb… and the bytes.','Quick, grab the snacks before it starts! 🍿','It\'s in your hand, bro. The lighter. It\'s in your hand.','Hold it in… hold it in… nearly there…','Puff, puff, pass… the packets.','Couch lock engaged. Film incoming.','Google Drive\'s taking a fat one. Back in a sec.','Remember to hydrate. And snack. Mostly snack.','Ghost is fetching it from the Pi. Chill.'];
var SPEEDS=[1,1.25,1.5,0.75];
var P={open:false,t:null,fileId:'',ctl:true,fi:1,row:'btn',hideT:null,saveTick:null,xray:false,xi:0,next:null,count:-1,countT:null,seekTo:-1,seekT:null,loading:false,jokeT:null,speed:0,ghost:null,intro:null,skipped:false,celeb:false,drop:0};
function findEp(t,fileId){if(!t.flat)return null;for(var i=0;i<t.flat.length;i++)if(t.flat[i].id===fileId)return {ep:t.flat[i],next:t.flat[i+1]||null};return null}
function fileInfo(t,fileId){if(t.type==='movie'){for(var i=0;i<t.files.length;i++)if(t.files[i].id===fileId)return t.files[i];return t.files[0]}var e=findEp(t,fileId);return e?e.ep:{}}
// this TV's player does H.264 in an MP4 container; a file it can't open (MKV, or HEVC/x265) just hangs, so catch it first
// an episode stored twice (the x265 original and its H.264 TV copy): the library index from the phone app lists whichever
// sorted first as the main file and the rest under versions, so always take the copy this TV can play
function bestCopy(e){var vs=[e].concat(e.versions||[]);if(vs.length<2)return e;vs.sort(function(a,b){return tvOK(b)-tvOK(a)||(b.ext==='mp4')-(a.ext==='mp4')||(b.size||0)-(a.size||0)});return vs[0]}
function tvOK(f){return f&&(f.ext==='mp4'||f.ext==='m4v')&&!/HEVC|265/i.test(f.codec||'')?1:0}
function introFor(fileId){var it=S.sync&&S.sync.intros&&S.sync.intros.files&&S.sync.intros.files[fileId];return it&&it.e>it.s?{s:it.s/1000,e:it.e/1000}:null}
function playTitle(t,fileId,fromStart){
 if(P.starting)return;var fi=fileInfo(t,fileId)||{};
 if(fi.ext&&!tvOK(fi)){toast((fi.ext!=='mp4'&&fi.ext!=='m4v')?'No TV copy yet — this '+fi.ext.toUpperCase()+' is being converted for the TV. Try again soon.':'No TV copy yet — this HEVC file is being converted. Try again soon.',6000);return}
 P.starting=true;setTimeout(function(){P.starting=false},2000);report('play '+fileId+(PI?' via pi':' via mse'));token().then(function(tok){P.open=true;P.t=t;P.fileId=fileId;P.xray=false;P.next=null;P.count=-1;clearTimeout(P.countT);P.loading=true;P.skipped=false;P.celeb=false;P.intro=introFor(fileId);P.introSeen=false;P.fi=1;P.row='btn';P.err='';P.drop=0;
  var w=watchMap()[fileId];var start=!fromStart&&w&&!w.done&&w.pos>5000&&(!w.dur||w.pos<w.dur*0.95)?w.pos/1000:0;
  video.style.display='block';pl.style.display='block';backBtn();if(P.mse)P.mse.stop();while(video.firstChild)video.removeChild(video.firstChild);
  video.playbackRate=SPEEDS[P.speed]||1;
  var o={drive:drive,start:start,report:report,session:SESSION,handToken:handToken,onError:function(m){P.err='Can\'t play this file on the TV: '+m+'.'+(P.t.files&&P.t.files.length>1?' Try another version on the title page.':'');P.loading=false;drawP()}};
  P.mse=PI?new GRelay(video,fileId,o):new ZPlayer(video,fileId,o);if(!PI)video.play().catch(function(){});
  clearInterval(P.saveTick);P.saveTick=setInterval(function(){if(!video.paused&&video.duration){setProgress(P.fileId,t.id,video.currentTime*1000,video.duration*1000,false);now('playing')}},15000);
  clearInterval(P.jokeT);P.joke=JOKES[Math.floor(Math.random()*JOKES.length)];P.jokeT=setInterval(function(){P.joke=JOKES[Math.floor(Math.random()*JOKES.length)];if(P.loading)drawP()},5000);
  clearInterval(P.tokT);P.tokT=setInterval(function(){token(true).catch(function(e){report('token refresh: '+e.message)})},40*60000);
  if(get('subs')&&!window.sidecarSubs)subtitles(t,fileId);if(PI&&get('ambient'))ambient.start();
  bump();drawP();now('playing');if(start>0)toast('Resumed from '+fmt(start))}).catch(function(e){report('cant play: '+e.message);toast('Can\'t play: '+e.message,5000)})}
// the bar along the bottom, like any TV player: ◀ ▶ walk along these, OK presses one; ▲ goes up to the time bar (◀ ▶ then skip 10 s)
function pButtons(e){var b=[{k:'rw10',i:I.rw10,l:'10 seconds back'},{k:'pp',i:video.paused?I.play:I.pause,l:video.paused?'Play':'Pause',big:true},{k:'ff10',i:I.ff10,l:'10 seconds on'}];
 if(e&&e.next)b.push({k:'next',i:I.skipnext,l:'Next episode · S'+e.next.s+':E'+e.next.e});
 var tr=video.textTracks&&video.textTracks[0];b.push({k:'subs',i:tr&&tr.mode==='showing'?I.cc:I.cc,l:tr?('Subtitles '+(tr.mode==='showing'?'on':'off')):'No subtitles',dim:!tr});
 b.push({k:'speed',i:I.speed,l:'Speed '+speedTxt()});
 if(inIntro())b.push({k:'skip',i:I.flash,l:'Skip intro'});
 return b}
function hx(b,on){return '<a class="hx'+(on?' on':'')+(b.big?' big lit':'')+(b.dim?' dim':'')+'" data-pb="'+b.k+'"><svg viewBox="0 0 70 80" preserveAspectRatio="none"><path d="'+hexPath(70,80)+'"/></svg>'+ico(b.i)+'</a>'}
P.act=function(k){if(k==='rw10')seekBy(-10);else if(k==='ff10')seekBy(10);else if(k==='pp'){if(video.paused)video.play().catch(function(){});else video.pause();bump()}
 else if(k==='next'){var e=P.t.type==='show'?findEp(P.t,P.fileId):null;if(e&&e.next){setProgress(P.fileId,P.t.id,0,(video.duration||0)*1000,true);playTitle(P.t,e.next.id,true)}}
 else if(k==='subs')toggleSubs();else if(k==='speed')setSpeed(P.speed+1);else if(k==='skip')skipIntro();bump()};
function fmt(s){s=Math.max(0,Math.floor(s));var h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+(m<10?'0':''):'')+m+':'+(x<10?'0':'')+x}
function bump(){P.ctl=true;clearTimeout(P.hideT);P.hideT=setTimeout(function(){if(!video.paused&&!P.xray&&P.count<0){P.ctl=false;drawP()}},3500);drawP()}
function inIntro(){var c=video.currentTime||0;var on=!!(P.intro&&!P.skipped&&c>=P.intro.s-1&&c<P.intro.e-2);if(on&&!P.introSeen){P.introSeen=true;P.row='btn';P.fi=99}return on}
function drawP(){if(!P.open)return;var t=P.t,e=t.type==='show'?findEp(t,P.fileId):null,d=video.duration||0,c=P.seekTo>=0?P.seekTo:video.currentTime||0;
 var buf=0;try{if(video.buffered.length)buf=video.buffered.end(video.buffered.length-1)}catch(x){}
 var h='',ghostNeeded=false;
 if(P.loading&&!P.err){h+='<div class="mid"><canvas id="pghost" width="300" height="300"></canvas><div class="ld">LOADING<b>…</b></div><div class="joke">'+esc(P.joke||'')+'</div></div>';ghostNeeded=true}
 if(P.err)h+='<div class="msg">'+ico(I.alert)+esc(P.err)+'<br><br><span style="color:var(--tx2)">Press BACK to go back.</span>'+(APPMODE?'':'<div class="pbs"><span class="pb" data-pk="27">&#8249; Back</span></div>')+'</div>';
 if(P.celeb)h+='<div class="celeb">That\'s a wrap! 🎬<small>'+esc(t.type==='show'?'You finished '+t.title:'Another one off the list')+'</small></div>';
 var xr=video.paused&&!P.loading&&P.seekTo<0&&P.xray;
 if(P.ctl||video.paused){if(!xr)h+='<div class="top"><b>'+esc(t.title)+'</b><span>'+(e?esc('S'+e.ep.s+':E'+e.ep.e+' · '+e.ep.title):esc(metaLine(t)))+'</span>'+(P.speed?'<span class="spd">'+SPEEDS[P.speed]+'×</span>':'')+'</div>';
  var intro=P.intro&&d?'<span class="intro" style="left:'+(P.intro.s/d*100)+'%;width:'+((P.intro.e-P.intro.s)/d*100)+'%"></span>':'';
  var B=pButtons(e);if(P.fi===99)P.fi=B.length-1;if(P.fi>=B.length)P.fi=1;var f=B[P.fi];
  h+='<div class="bot"><div class="prog'+(P.row==='bar'?' on':'')+'"><div class="bar">'+intro+'<u style="width:'+(d?Math.min(100,buf/d*100):0)+'%"></u><i style="width:'+(d?c/d*100:0)+'%"></i></div>'+
   '<div class="times"><span>'+fmt(c)+'</span><span class="nx">'+(e?esc('S'+e.ep.s+':E'+e.ep.e+' · '+e.ep.title):esc(t.title))+'</span><span>-'+fmt((d-c)/(SPEEDS[P.speed]||1))+'</span></div></div>'+
   '<div class="ctl">'+B.map(function(b,i){return hx(b,P.row==='btn'&&i===P.fi)}).join('')+'</div><div class="lab">'+(P.row==='bar'?'◀ ▶ skip 10 s · OK play/pause':esc(f?f.l:''))+'</div></div>'}
 else if(inIntro())h+='<div class="skipb">SKIP INTRO · OK '+hx({k:'skip',i:I.flash,big:true},true)+'</div>';
 if(xr)h+=xrayHtml();
 if(P.count>=0&&P.next)h+='<div class="next"><span class="k">NEXT EPISODE</span><b>'+esc('S'+P.next.s+':E'+P.next.e+' · '+P.next.title)+'</b>Playing in '+P.count+'…  (OK now, BACK to stop)'+(APPMODE?'':'<div class="pbs"><span class="pb" data-pk="13">Play now</span><span class="pb" data-pk="27">Stop</span></div>')+'</div>';
 pl.innerHTML=h;
 if(ghostNeeded){if(P.ghost)P.ghost.stop();var pc=$('#pghost');P.ghost=new Ghost(pc);P.ghost.mood='wait';P.ghost.start()}else if(P.ghost){P.ghost.stop();P.ghost=null}}
video.addEventListener('playing',function(){if(P.loading)report('playing '+P.fileId+' at '+Math.round(video.currentTime));P.loading=false;P.err='';drawP()});
['loadstart','loadedmetadata','stalled','abort','emptied'].forEach(function(n){video.addEventListener(n,function(){if(P.open)report('video '+n+' '+P.fileId+' ready='+video.readyState+' net='+video.networkState)})});
video.addEventListener('waiting',function(){P.loading=true;drawP()});
setInterval(function(){if(!P.open||video.paused)return;var t=video.currentTime,b=video.buffered,ah=0;for(var i=0;i<b.length;i++)if(b.start(i)<=t+0.5&&b.end(i)>=t)ah=b.end(i)-t;
 var q=video.getVideoPlaybackQuality?video.getVideoPlaybackQuality():null,dr=q?q.droppedVideoFrames:(video.webkitDroppedFrameCount||0),tot=q?q.totalVideoFrames:(video.webkitDecodedFrameCount||0);
 var nd=dr-(P.drop||0);P.drop=dr;if(nd>0||ah<15)report('stutter check '+P.fileId+' at '+Math.round(t)+'s: '+Math.round(ah)+'s ahead, '+nd+' frames dropped this minute ('+dr+'/'+tot+' total)')},60000);
video.addEventListener('pause',function(){if(P.open&&!P.loading){P.xray=true;P.xi=0;drawP();now('paused')}});
video.addEventListener('play',function(){P.xray=false;bump();now('playing')});
video.addEventListener('timeupdate',function(){if(P.ctl||inIntro()||P.intro&&!P.skipped)drawP()});
video.addEventListener('error',function(){if(!P.open)return;var code=video.error?video.error.code:0;report('player error '+code+' file '+P.fileId+' '+(video.error&&video.error.message||''));var info=fileInfo(P.t,P.fileId);
 P.err=code===4?'This TV can\'t play this file'+((info.ext||'')==='mkv'?' (its MKV format isn\'t supported by the TV\'s player)':'')+'. '+(P.t.files&&P.t.files.length>1?'Try one of the other versions on the title page. ':'')+'It plays on the Fire Stick and the phone.':'Playback stopped (error '+code+'). Check the connection and try again.';P.loading=false;drawP()});
video.addEventListener('ended',function(){if(!P.open)return;setProgress(P.fileId,P.t.id,0,(video.duration||0)*1000,true);var e=P.t.type==='show'?findEp(P.t,P.fileId):null;
 if(e&&e.next){P.next=e.next;P.count=8;P.ctl=true;var tick=function(){P.count--;drawP();if(P.count<=0){P.count=-1;playTitle(P.t,P.next.id,true)}else P.countT=setTimeout(tick,1000)};P.countT=setTimeout(tick,1000);drawP()}
 else{P.celeb=true;P.ctl=false;drawP();setTimeout(function(){if(P.open&&P.celeb)closePlayer()},3500)}});
function closePlayer(silent){if(!P.open)return;if(!silent&&video.duration&&!P.celeb)setProgress(P.fileId,P.t.id,video.currentTime*1000,video.duration*1000,false);P.open=false;if(P.mse){P.mse.stop();P.mse=null}clearInterval(P.saveTick);clearInterval(P.jokeT);clearInterval(P.tokT);clearTimeout(P.countT);if(P.ghost){P.ghost.stop();P.ghost=null}ambient.stop();
 video.pause();video.removeAttribute('src');while(video.firstChild)video.removeChild(video.firstChild);try{video.load()}catch(e){}video.style.display='none';pl.style.display='none';pl.innerHTML='';P.err='';P.subs=null;backBtn();saveSync(true);build();now('idle');
 if(!silent){var t=P.t;if(V.onBack&&t&&!t.stream)openTitle(t.id);else go(S.page)}}
function seekBy(s){var d=video.duration||0;if(P.seekTo<0){P.seekTo=video.currentTime;P.seekPaused=video.paused}P.seekTo=Math.max(0,Math.min(d?d-2:1e9,P.seekTo+s));bump();clearTimeout(P.seekT);P.seekT=setTimeout(function(){video.currentTime=P.seekTo;P.seekTo=-1;if(!P.seekPaused)video.play().catch(function(){});drawP()},650);drawP()}
function setSpeed(i){P.speed=i%SPEEDS.length;video.playbackRate=SPEEDS[P.speed];toast('Speed '+speedTxt(),1500);bump()}
function speedTxt(){return SPEEDS[P.speed]+'×'}
function skipIntro(){if(!P.intro)return;P.skipped=true;video.currentTime=P.intro.e;toast('Skipped the intro',1500);bump()}
P.key=function(k){
 if(P.count>=0){if(k===KEY.OK){clearTimeout(P.countT);P.count=-1;playTitle(P.t,P.next.id,true)}else if(inK(k,KEY.BACK)){clearTimeout(P.countT);P.count=-1;closePlayer()}return}
 if(P.err||P.celeb){if(inK(k,KEY.BACK)||k===KEY.OK)closePlayer();return}
 // the remote's own media keys always do their thing
 if(inK(k,KEY.PP)||inK(k,KEY.PLAY)&&video.paused||inK(k,KEY.PAUSE)&&!video.paused)return P.act('pp');
 if(inK(k,KEY.RW))return seekBy(-10);if(inK(k,KEY.FF))return seekBy(10);if(inK(k,KEY.STOP)||inK(k,KEY.BACK))return closePlayer();
 var shown=P.ctl||video.paused;
 if(!shown){ // bar hidden: ◀ ▶ skip 10 s, OK pauses (or skips the intro while it is on), anything else just brings the bar up
  if(k===KEY.L)return seekBy(-10);if(k===KEY.R)return seekBy(10);
  if(k===KEY.OK){if(inIntro())return skipIntro();return P.act('pp')}
  P.row='btn';return bump()}
 var B=pButtons(P.t.type==='show'?findEp(P.t,P.fileId):null);if(P.fi===99)P.fi=B.length-1;if(P.fi>=B.length)P.fi=1;
 if(k===KEY.OK){if(P.row==='bar')return P.act('pp');return P.act(B[P.fi].k)}
 if(k===KEY.L||k===KEY.R){var d=k===KEY.L?-1:1;if(P.row==='bar')return seekBy(10*d);P.fi=Math.max(0,Math.min(B.length-1,P.fi+d));return bump()}
 if(k===KEY.U){P.row='bar';return bump()}if(k===KEY.D){P.row='btn';return bump()}
 bump()};

// ---- subtitles: OpenSubtitles through the Pi (your key and login from the phone app's settings), English, as a <track>
function toggleSubs(){var tr=video.textTracks&&video.textTracks[0];if(!tr)return toast(get('subs')?'No subtitles found for this one':'Subtitles are off in Settings',2500);tr.mode=tr.mode==='showing'?'hidden':'showing';toast('Subtitles '+(tr.mode==='showing'?'on':'off'),1500)}
function subtitles(t,fileId){if(!PI)return;var st=S.auth.settings||{};if(!st.osKey)return;var e=t.type==='show'?findEp(t,fileId):null,q='languages=en&order_by=download_count';
 if(t.meta&&t.meta.id)q+=(t.type==='movie'?'&tmdb_id=':'&parent_tmdb_id=')+t.meta.id+(e?'&season_number='+e.ep.s+'&episode_number='+e.ep.e:'');else q+='&query='+encodeURIComponent(t.title+(e?' S'+e.ep.s+'E'+e.ep.e:''));
 var H={'Api-Key':st.osKey,'Content-Type':'application/json','Accept':'application/json'};
 fetch('/os/subtitles?'+q,{headers:H}).then(function(r){return r.json()}).then(function(j){var d=((j.data||[])[0]||{}).attributes,f=d&&d.files&&d.files[0];if(!f)throw new Error('none');
  var login=subtitles.tok?Promise.resolve(subtitles.tok):fetch('/os/login',{method:'POST',headers:H,body:JSON.stringify({username:st.osUser||'',password:st.osPass||''})}).then(function(r){return r.json()}).then(function(l){if(!l.token)throw new Error('login');subtitles.tok=l.token;return l.token});
  return login.then(function(tok){var h2={};for(var k in H)h2[k]=H[k];h2.Authorization='Bearer '+tok;return fetch('/os/download',{method:'POST',headers:h2,body:JSON.stringify({file_id:f.file_id,sub_format:'srt'})}).then(function(r){return r.json()})}).then(function(dl){if(!dl.link)throw new Error('download');
   var tr=document.createElement('track');tr.kind='subtitles';tr.label='English';tr.srclang='en';tr.src='/vtt?u='+encodeURIComponent(dl.link);tr.default=true;video.appendChild(tr);P.subs=true;setTimeout(function(){if(video.textTracks[0])video.textTracks[0].mode='showing'},500);toast('Subtitles on (BLUE to hide)',2500)})}).catch(function(e){report('subs: '+e.message)})}

// ---- ambient lights (Pi only): the bedroom lights follow the picture, sampled from the film itself a couple of times a second
var ambient={t:null,c:null,on:false,
 start:function(){if(ambient.on)return;ambient.on=true;ambient.c=ambient.c||document.createElement('canvas');ambient.c.width=16;ambient.c.height=9;var g=ambient.c.getContext('2d',{willReadFrequently:true});
  ambient.t=setInterval(function(){if(!P.open||video.paused||video.readyState<2)return;try{g.drawImage(video,0,0,16,9);var d=g.getImageData(0,0,16,9).data,r=0,gg=0,b=0,n=0;for(var i=0;i<d.length;i+=4){r+=d[i];gg+=d[i+1];b+=d[i+2];n++}r/=n;gg/=n;b/=n;var mx=Math.max(r,gg,b,1),bri=Math.round(Math.min(255,mx*1.1));
   var k=255/mx;fetch('/api/lights',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rgb:[Math.round(r*k),Math.round(gg*k),Math.round(b*k)],bri:bri})}).catch(function(){})}catch(e){report('ambient: '+e.message);ambient.stop()}},500)},
 stop:function(){if(!ambient.on)return;ambient.on=false;clearInterval(ambient.t);fetch('/api/lights/off',{method:'POST'}).catch(function(){})}};

// ---- X-Ray (pause): who's in it, and what else they're known for
var people={};
function xrayList(){return (P.t&&P.t.cast||[]).slice(0,14)}
function xrayHtml(){var t=P.t,L=xrayList(),d=video.duration||0,left=Math.max(0,d-(video.currentTime||0))/(SPEEDS[P.speed]||1),end=new Date(Date.now()+left*1000);
 var h='<div class="xray"><h3>X-RAY</h3><div class="t">'+esc(t.title)+'</div><div class="ends">Ends at '+('0'+end.getHours()).slice(-2)+':'+('0'+end.getMinutes()).slice(-2)+' · '+Math.round(left/60)+' min left'+(t.rating?' · ★ '+(+t.rating).toFixed(1):'')+'</div><div class="sec">Cast</div>';
 var sel=L[P.xi];L.forEach(function(c,i){h+='<div class="p">'+(c.photo?'<img src="'+img(c.photo,'w185')+'" alt="">':'<img alt="">')+'<div><b>'+esc(c.name)+'</b><small>'+esc(c.role?'as '+c.role:'')+'</small></div></div>'});
 if(sel&&people[sel.name])h+='<div class="sec" style="margin-top:12px">'+esc(sel.name)+' is also in</div><div class="also">'+esc(people[sel.name])+'</div>';
 else if(sel&&tmdbKey())loadPerson(sel.name);
 if(!L.length)h+='<div style="color:var(--tx2);font-size:14px">No cast details for this one.</div>';
 return h+'</div>'}
function loadPerson(name){if(people[name]!==undefined)return;people[name]='';tmdb('search/person','query='+encodeURIComponent(name)).then(function(j){var p=(j.results||[])[0];if(!p)return;return tmdb('person/'+p.id+'/combined_credits').then(function(c){var seen={};var list=(c.cast||[]).filter(function(x){var k=x.title||x.name;if(!k||seen[k])return false;seen[k]=1;return x.vote_count>200}).sort(function(a,b){return b.vote_count-a.vote_count}).slice(0,8).map(function(x){return (x.title||x.name)+' ('+(x.release_date||x.first_air_date||'').slice(0,4)+')'});people[name]=list.join(' · ');drawP()})}).catch(function(){})}

// ------------------------------------------------------------------ Ghost and Home Assistant (Pi only)
// What's on -> sensor.gflix in Home Assistant; commands from HA scripts (which Ghost runs) arrive by long-poll.
function now(state){if(!PI)return;var t=P.t,e=t&&t.type==='show'?findEp(t,P.fileId):null;
 fetch('/api/now',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:P.open?state:'idle',title:P.open&&t?t.title:'',episode:e?'S'+e.ep.s+':E'+e.ep.e+' '+e.ep.title:'',pos:P.open?video.currentTime:0,dur:P.open?video.duration||0:0,file:P.open?P.fileId:'',page:S.page})}).catch(function(){})}
function findTitle(q){q=(q||'').trim();if(!q)return null;var best=null,bs=0;S.titles.forEach(function(t){var s=ZS.names.similarity(q,t.title);if(t.year&&new RegExp('\\b'+t.year+'\\b').test(q))s+=0.2;if(s>bs){bs=s;best=t}});return bs>=0.5?best:null}
// "Harley Quinn S1E1", "S01E01", "S1:E1", "series 1 episode 1", "season 1 ep 1", "1x01": which episode, and the title without it
function epSpec(q){var m=/(?:\bs(?:eason|eries)?\s*:?\s*(\d{1,2})\s*[:x\-,. ]*\s*e(?:p(?:isode)?)?\s*:?\s*(\d{1,3})|\b(\d{1,2})x(\d{1,3}))\b/i.exec(q||'');if(!m)return null;
 return {s:+(m[1]||m[3]),e:+(m[2]||m[4]),rest:(q.slice(0,m.index)+' '+q.slice(m.index+m[0].length)).replace(/\s+/g,' ').trim()}}
function command(c){var cmd=c.cmd||'',arg=c.arg||'';report('cmd '+cmd+' '+arg);
 if(cmd==='play'||cmd==='open'||cmd==='episode'){var sp=epSpec(arg),t=findTitle(sp?sp.rest:arg);if(!t){ghostSay('I can\'t find “'+arg+'” in your library',6000);return}
  var ep=null;if(sp&&t.type==='show'){ep=(t.flat||[]).filter(function(x){return x.s===sp.s&&x.e===sp.e})[0];if(!ep){ghostSay(t.title+' has no series '+sp.s+' episode '+sp.e+' in your Drive',6000);return}}
  if(cmd==='open'&&!ep){ghostSay(t.title);if(P.open)closePlayer(true);openTitle(t.id);return}
  ghostSay((ep?'Playing ':t.started?'Resuming ':'Playing ')+t.title+(ep?' · S'+ep.s+':E'+ep.e:''));if(P.open)closePlayer(true);openTitle(t.id);playTitle(t,ep?ep.id:t.play);return}
 if(cmd==='reload'){location.reload();return}
 if(cmd==='surprise'){if(P.open)closePlayer(true);surprise();return}
 if(cmd==='home'||cmd==='search'||cmd==='settings'||cmd==='movies'||cmd==='tv'||cmd==='requests'){if(P.open)closePlayer(true);if(cmd==='search')showSearch(arg);else go(cmd);return}
 if(!P.open){if(cmd==='resume'||cmd==='toggle'){var c0=S.titles.filter(function(t){return t.started&&!t.done}).sort(by('lastAt',-1))[0];if(c0){ghostSay('Resuming '+c0.title);openTitle(c0.id);playTitle(c0,c0.play)}}return}
 if(cmd==='pause')video.pause();else if(cmd==='resume')video.play().catch(function(){});else if(cmd==='toggle'){if(video.paused)video.play().catch(function(){});else video.pause()}
 else if(cmd==='stop')closePlayer();else if(cmd==='next')P.act('next');else if(cmd==='seek')seekBy(+arg||0);else if(cmd==='restart')video.currentTime=0;
 else if(cmd==='speed'){var sv=parseFloat(arg);if(sv>0&&window.setRate)setRate(Math.min(2,Math.max(0.5,sv)));else setSpeed(P.speed+1)}else if(cmd==='subs')toggleSubs();else if(cmd==='skip')skipIntro();else if(cmd==='xray'){video.pause()}
 bump()}
function listen(){if(!PI)return;fetch('/api/cmd/wait').then(function(r){return r.json()}).then(function(j){(j.cmds||[]).forEach(function(c){try{command(c)}catch(e){report('cmd failed: '+e.message)}});setTimeout(listen,50)}).catch(function(){setTimeout(listen,3000)})}
// opened with ?play=<title> (Home Assistant launching the app to play something): go straight to it once the library is in
function fromUrl(){var m=/[?&](play|open|search)=([^&]*)/.exec(location.search);if(!m||fromUrl.done)return;fromUrl.done=true;command({cmd:m[1],arg:decodeURIComponent(m[2].replace(/\+/g,' '))})}

// ------------------------------------------------------------------ the tour (first time, and from Settings)
var tour={on:false,i:0,pages:[['Hey, I\'m Ghost. Welcome to Gflix.','Your films and shows from Google Drive, with my colours. The rail down the left is HOME, FILMS, SHOWS, SEARCH, SURPRISE'+(PI?', REQUESTS':'')+' and SETTINGS: press LEFT from the first card of any row to get to it.'],
 ['The remote.','OK opens a title or plays it. While a film plays: ◀ ▶ skip 10 s, OK pauses and shows X-Ray (who\'s in it). Press any button for the bar: ◀ ▶ move along it, OK presses a button, ▲ goes up to the time bar. BACK leaves.'],
 ['Feeling lucky?','SURPRISE on the rail (or YELLOW on any page) and I\'ll pick something you haven\'t seen. Rows like Top 10, Because you watched and 4K & HDR come from what\'s in your Drive.'],
 [PI?'Just ask me.':'Settings.',PI?'Say “play Inception on Gflix” to Ghost, or pause, skip, next episode: Home Assistant drives this TV. Search finds anything on TMDB too, and Request sends it to the laptop to download.':'Pick who\'s watching, change the look (the colours follow the poster, or Blue Dream), subtitles, and test the connection.']]};
tour.start=function(force){if(!force&&get('tour'))return;tour.on=true;tour.i=0;tour.draw()};
tour.draw=function(){var p=tour.pages[tour.i];var el=$('#tour');if(!el){el=document.createElement('div');el.id='tour';el.className='tour';document.body.appendChild(el)}
 el.innerHTML='<div class="box"><canvas id="tghost" width="240" height="240"></canvas><h2>'+esc(p[0])+'</h2><p>'+esc(p[1])+'</p><div class="dots">'+tour.pages.map(function(_,i){return '<i class="'+(i===tour.i?'on':'')+'"></i>'}).join('')+'</div><div class="btn pri" style="display:inline-flex">'+(tour.i<tour.pages.length-1?'OK · next':'OK · let\'s go')+'</div></div>';
 if(tour.g)tour.g.stop();tour.g=startGhost('tghost','idle')};
tour.key=function(k){if(k===KEY.OK||k===KEY.R){tour.i++;if(tour.i>=tour.pages.length)return tour.end();tour.draw()}else if(k===KEY.L&&tour.i>0){tour.i--;tour.draw()}else if(inK(k,KEY.BACK))tour.end()};
tour.end=function(){tour.on=false;put('tour',1);if(tour.g)tour.g.stop();var el=$('#tour');if(el)el.remove()};

// ------------------------------------------------------------------ start-up
var SCANV=20;
function loadAll(rescan){
 return Promise.all([appFile('zflix-library.json'),appFile('zflix-sync.json')]).then(function(f){S.libFile=f[0]&&f[0].id;S.syncFile=f[1]&&f[1].id;
  var upgrade=get('scanV')!==SCANV,preferOwn=rescan||upgrade||get('preferOwn');
  var lib=preferOwn?ownLibrary(rescan||upgrade):(S.libFile?readFile(S.libFile):ownLibrary(false));
  return Promise.all([lib,S.syncFile?readFile(S.syncFile):Promise.resolve(get('sync')||{}),loadDl()])}).then(function(d){
  S.lib=d[0];S.sync=d[1]||{};if(d[0]&&d[0].own){put('preferOwn',1);put('scanV',SCANV)}put('lib',S.lib);put('sync',S.sync);var ps=S.sync.profiles||{};if(!S.pid||!ps[S.pid]||ps[S.pid].deleted){S.pid=Object.keys(ps).filter(function(k){return !ps[k].deleted})[0]||'';put('pid',S.pid)}build()})}
function busy(title,msg){if(P.open)return;stopGhosts();app.innerHTML='<div class="link">'+ghostCanvas('bg2')+wordmark()+'<h2>'+esc(title)+'</h2><div class="pct"><i></i></div><p id="busy">'+esc(msg||'')+'</p></div>';V={rows:[],r:0,c:[],acts:{},rail:[]};startGhost('bg2','wait')}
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
function pickFolders(show){
 if(S.auth.folders&&(S.auth.folders.movies||S.auth.folders.tv))return Promise.resolve(S.auth.folders);
 if(show)busy('Looking for your Movies and TV folders…','');
 return token().then(function(t){return fetch('https://oauth2.googleapis.com/tokeninfo?access_token='+encodeURIComponent(t)).then(function(r){return r.json()})}).then(function(ti){
  if(ti.scope&&ti.scope.indexOf('auth/drive.readonly')<0&&ti.scope.indexOf('auth/drive ')<0&&!/auth\/drive$/.test(ti.scope))throw new Error('noscope')}).then(function(){
  return findByWalking()}).then(function(fs){
  function find(re){return fs.filter(function(f){return re.test(f.name.trim())})[0]||null}
  var mv=find(/^(movies?|films?)$/i),tv=find(/^(tv|tv shows?|shows|tv series|series)$/i);
  if(mv||tv){S.auth.folders={movies:mv?mv.id:'',tv:tv?tv.id:'',moviesName:mv?mv.name:'',tvName:tv?tv.name:''};put('auth',S.auth);return S.auth.folders}
  return folderPicker()}).catch(function(e){if(e.message==='noscope')return relinkNeeded('Your Google sign-in didn\'t give Gflix access to Google Drive. Link the TV again, and on Google\'s screen tick every box (or press Allow / Select all).');return relinkNeeded('Couldn\'t look at Google Drive: '+e.message)})}
var FQ="mimeType = 'application/vnd.google-apps.folder' and trashed = false";
function findByWalking(){var found=[];
 return Promise.all([allFolders(FQ+' and sharedWithMe = true'),allFolders(FQ+" and 'root' in parents")]).then(function(r){var level=r[0].concat(r[1]);found=found.concat(level);
  function down(lv,depth){if(!lv.length||depth>2)return Promise.resolve(found);var groups=[];for(var i=0;i<lv.length&&i<90;i+=30)groups.push(lv.slice(i,i+30));
   return Promise.all(groups.map(function(g){return allFolders(FQ+' and ('+g.map(function(f){return "'"+f.id+"' in parents"}).join(' or ')+')')})).then(function(rs){var next=[].concat.apply([],rs);found=found.concat(next);
    if(found.some(function(f){return /^(movies?|films?)$/i.test(f.name.trim())})&&found.some(function(f){return /^(tv|tv shows?|shows|tv series|series)$/i.test(f.name.trim())}))return found;return down(next,depth+1)})}
  return down(level,1)})}
function allFolders(q){var out=[];function page(tok){return drive('files?pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives&fields=nextPageToken,files(id,name,sharedWithMeTime,parents)&q='+encodeURIComponent(q)+(tok?'&pageToken='+encodeURIComponent(tok):'')).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||('Drive '+r.status));return j})}).then(function(j){out=out.concat(j.files||[]);return j.nextPageToken&&out.length<3000?page(j.nextPageToken):out})}return page('')}
function relinkNeeded(msg){return new Promise(function(){mount('<div class="link">'+ghostCanvas('rg')+wordmark()+'<h2>'+esc(msg)+'</h2><div class="btns" style="justify-content:center"><div class="btn pri" data-r="0" data-c="0" data-a="again">'+ico(I.link)+'Link the TV again</div><div class="btn" data-r="0" data-c="1" data-a="retry">'+ico(I.refresh)+'Try again</div></div></div>',{again:function(){S.auth=null;put('auth',null);showLink()},retry:function(){start()}},{onBack:function(){}});startGhost('rg','idle')})}
function folderPicker(){return findByWalking().then(function(all){
 var ids={};all.forEach(function(f){ids[f.id]=1});var top=all.filter(function(f){return f.sharedWithMeTime||!(f.parents||[]).some(function(p){return ids[p]})});
 var fs=top.concat(all.filter(function(f){return top.indexOf(f)<0})).slice(0,120);
 if(!fs.length)return relinkNeeded('This Google account can\'t see any folders. Check the Movies and TV folders are shared with '+(S.auth.account||'this account')+', then Try again.');
 return new Promise(function(done){var picked={movies:'',tv:''};
  function step(kind){var acts={},html='<div class="page"><h1>Which folder has your '+(kind==='movies'?'films':'TV shows')+'?</h1><p class="sub">Pick it with the arrows and OK.</p><div class="pin">';
   fs.forEach(function(f,i){acts['f'+i]=function(){picked[kind]=f.id;picked[kind+'Name']=f.name;next(kind)};html+=(i%4===0?'<div class="btns">':'')+'<div class="btn" data-r="'+Math.floor(i/4)+'" data-c="'+(i%4)+'" data-a="f'+i+'">'+ico(I.folder)+esc(f.name)+'</div>'+(i%4===3||i===fs.length-1?'</div>':'')});
   var nr=Math.ceil(fs.length/4);acts.none=function(){next(kind)};html+='<div class="btns"><div class="btn" data-r="'+nr+'" data-c="0" data-a="none">I don\'t have one</div></div></div></div>';mount(html,acts,{onBack:function(){}})}
  function next(kind){if(kind==='movies')return step('tv');S.auth.folders=picked;put('auth',S.auth);done(picked)}
  step('movies')})})}
function start(){
 if(!S.auth){showLink();return}
 if(S.auth.folders&&!S.auth.folders.movies&&!S.auth.folders.tv){S.auth.folders=null;put('auth',S.auth)}
 if(!S.auth.account)drive('about?fields=user(emailAddress)').then(function(r){return r.json()}).then(function(j){if(j.user&&S.auth){S.auth.account=j.user.emailAddress;put('auth',S.auth)}}).catch(function(){});
 if(PI)handToken().catch(function(e){report('hand token: '+e.message)});
 var cached=get('lib');if(cached&&cached.own&&!(cached.folders&&(cached.folders.movies||cached.folders.tv)))cached=null;if(cached){S.lib=cached;S.sync=get('sync')||{};build();go('home');fromUrl()}else busy('Loading your library…','');
 loadAll().then(function(){if(!V.onBack&&!P.open)go(S.page);loadStreaming();fromUrl();tour.start()}).catch(function(e){
  report('load '+e.message);if(!cached){busy('Couldn\'t load your library',e.message+'. Trying again in 30 seconds…');setTimeout(start,30000)}});
 clearInterval(start.iv);start.iv=setInterval(function(){if(!P.open)loadAll().then(function(){if(!V.onBack&&S.page!=='search'&&!kb.on)go(S.page)}).catch(function(){})},5*60000);
 if(!start.listening){start.listening=true;listen();setInterval(function(){now(P.open?(video.paused?'paused':'playing'):'idle')},60000)}
}
try{navigator.serviceWorker&&navigator.serviceWorker.getRegistrations&&navigator.serviceWorker.getRegistrations().then(function(rs){rs.forEach(function(r){r.unregister()})}).catch(function(){})}catch(e){}
function boot(){applyLook();if(!needFull())return start();boot.on=true;
 app.innerHTML='<div class="link">'+ghostCanvas('bg1')+wordmark()+'<div class="fsgo">Press OK to start</div><p>Gflix will fill the whole screen.</p></div>';var h=$('#fshint');if(h)h.style.display='none';var g=startGhost('bg1','idle');
 function go(){if(go.done)return;go.done=1;boot.on=false;if(g)g.stop();document.removeEventListener('keydown',key,true);document.removeEventListener('click',click,true);clearTimeout(t);start()}
 function key(ev){var k=ev.keyCode;if(inK(k,KEY.BACK))return;ev.preventDefault();ev.stopPropagation();goFull();lockPtr();clearTimeout(t);t=setTimeout(go,1500)}
 function click(ev){ev.preventDefault();ev.stopPropagation();goFull();lockPtr();trapBack();clearTimeout(t);t=setTimeout(go,1500)}
 var t=null;document.addEventListener('keydown',key,true);document.addEventListener('click',click,true);
 ['fullscreenchange','webkitfullscreenchange'].forEach(function(n){document.addEventListener(n,function once(){document.removeEventListener(n,once);if(isFull())go()})})}
boot();
