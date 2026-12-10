/*
 * Gflix: the bigger pieces added on 2026-12-10/11 (X-Ray, people, discovery, subtitles, player settings, clock).
 * Loaded after app.js; a function declared here with the same name as one in app.js replaces it.
 */
'use strict';

// ---- TMDB with a small cache (memory + localStorage, a day), so pausing a film twice doesn't ask twice
var TMC={};
function tmdbc(path,q,ttl){var k=path+'?'+(q||'');ttl=ttl||86400000;var now=Date.now();
 if(TMC[k]&&TMC[k].at>now-ttl)return Promise.resolve(TMC[k].v);
 try{var c=JSON.parse(localStorage.getItem('gf_tm:'+k)||'null');if(c&&c.at>now-ttl){TMC[k]=c;return Promise.resolve(c.v)}}catch(e){}
 return tmdb(path,q).then(function(v){if(!v||v.success===false)return v;var e={at:now,v:v};TMC[k]=e;try{localStorage.setItem('gf_tm:'+k,JSON.stringify(e))}catch(x){tmTrim()}return v})}
function tmTrim(){try{var ks=[];for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf('gf_tm:')===0)ks.push(k)}ks.slice(0,Math.ceil(ks.length/2)).forEach(function(k){localStorage.removeItem(k)})}catch(e){}}

// ---- the clock (top right of every page, and in the player's top bar while the bar is up)
function clockTxt(){var d=new Date();return ('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2)}
function tickClock(){var els=document.querySelectorAll('.clock');for(var i=0;i<els.length;i++)els[i].textContent=clockTxt()}
setInterval(tickClock,5000);

// =====================================================================================================================
// PLAYER: a proper options menu, subtitles for everyone, audio tracks, sleep timer, still watching, up-next card, clock
// =====================================================================================================================
var SPEEDS2=[0.75,1,1.25,1.5,2];
function pref(k,d){var v=get(k);return v==null?d:v}
function autoplayOn(){return pref('autoplay',true)!==false}
function skipStep(){return +pref('skip',10)||10}

// ---- a list menu inside the player (options, subtitles, audio, episodes...): ▲ ▼ pick, OK chooses, BACK closes
P.menu=null;
function openMenu(title,items,i){P.menu={title:title,items:items,i:Math.max(0,Math.min(items.length-1,i||0))};P.ctl=true;clearTimeout(P.hideT);drawP()}
function closeMenu(){P.menu=null;bump()}
function menuHtml(){var m=P.menu;if(!m)return '';var top=Math.max(0,Math.min(m.i-4,m.items.length-9));
 return '<div class="pmenu"><h3>'+esc(m.title)+'</h3>'+m.items.slice(top,top+9).map(function(it,j){var i=j+top;return '<div class="mi'+(i===m.i?' on':'')+(it.sel?' sel':'')+(it.dim?' dim':'')+'">'+(it.icon?ico(it.icon):'')+'<span>'+esc(it.l)+'</span>'+(it.v?'<em>'+esc(it.v)+'</em>':'')+'</div>'}).join('')+(m.items.length>9?'<div class="more">'+(top+9<m.items.length?'▼':'')+'</div>':'')+'</div>'}
function menuKey(k){var m=P.menu;if(!m)return false;
 if(k===KEY.U){m.i=(m.i+m.items.length-1)%m.items.length;drawP();return true}
 if(k===KEY.D){m.i=(m.i+1)%m.items.length;drawP();return true}
 if(k===KEY.OK){var it=m.items[m.i];if(it&&it.on){var keep=it.on();if(!keep)closeMenu();else drawP()}return true}
 if(inK(k,KEY.BACK)||k===KEY.L){closeMenu();return true}
 return true}

// ---- the options menu (the cog): what the Roku's Options menu has, and more
function optionsMenu(){var t=P.t,e=t.type==='show'?findEp(t,P.fileId):null,items=[];
 items.push({l:'Audio',v:audioLabel(),icon:I.audio,on:function(){audioMenu();return true}});
 items.push({l:'Subtitles',v:subsLabel(),icon:I.cc,on:function(){subsMenu();return true}});
 if(e&&e.next)items.push({l:'Next episode',v:'S'+e.next.s+':E'+e.next.e,icon:I.skipnext,on:function(){P.act('next')}});
 if(e)items.push({l:'Episodes',v:'Season '+e.ep.s,icon:I.list,on:function(){episodesMenu();return true}});
 items.push({l:'Start from the beginning',icon:I.restart,on:function(){video.currentTime=0;if(video.paused)video.play().catch(function(){})}});
 items.push({l:'Speed',v:speedTxt(),icon:I.speed,on:function(){speedMenu();return true}});
 items.push({l:'Picture',v:fitName(),icon:I.aspect,on:function(){fitMenu();return true}});
 items.push({l:'Sleep timer',v:sleepLabel(),icon:I.sleep,on:function(){sleepMenu();return true}});
 items.push({l:'Autoplay next episode',v:autoplayOn()?'On':'Off',icon:I.play,on:function(){put('autoplay',!autoplayOn());optionsMenu();return true}});
 items.push({l:'Skip step',v:skipStep()+' s',icon:I.ff10,on:function(){var s=[5,10,15,30];put('skip',s[(s.indexOf(skipStep())+1)%s.length]);optionsMenu();return true}});
 if(PI)items.push({l:'Ambient lights',v:get('ambient')?'On':'Off',icon:I.bulb,on:function(){var on=!get('ambient');put('ambient',on);if(on)ambient.start();else ambient.stop();optionsMenu();return true}});
 items.push({l:'Playback info',v:P.stats?'Shown':'Hidden',icon:I.info,on:function(){P.stats=!P.stats;optionsMenu();return true}});
 items.push({l:'Mark as watched and exit',icon:I.eye,on:function(){setProgress(P.fileId,t.id,0,(video.duration||0)*1000,true);closePlayer(true);go(S.page)}});
 var keep=P.menu&&P.menu.title==='Options'?P.menu.i:0;openMenu('Options',items,keep)}
function speedMenu(){openMenu('Speed',SPEEDS2.map(function(s){return {l:s===1?'Normal':s+'×',sel:video.playbackRate===s,on:function(){setRate(s)}}}),SPEEDS2.indexOf(video.playbackRate))}
function setRate(s){video.playbackRate=s;P.rate=s;put('rate',s);toast('Speed '+(s===1?'normal':s+'×'),1500);bump()}
function speedTxt(){var s=video.playbackRate||1;return s===1?'Normal':s+'×'}
function setSpeed(i){var cur=SPEEDS2.indexOf(video.playbackRate||1);setRate(SPEEDS2[(cur+1)%SPEEDS2.length])}
// picture: fit (black bars), fill (crop to the screen), zoom (a little bigger)
var FITS=[['contain','Fit'],['cover','Fill the screen'],['zoom','Zoom']];
function fitName(){var f=pref('fit','contain');return (FITS.filter(function(x){return x[0]===f})[0]||FITS[0])[1]}
function applyFit(){var f=pref('fit','contain');video.style.objectFit=f==='zoom'?'contain':f;video.style.transform=f==='zoom'?'scale(1.15)':''}
function fitMenu(){openMenu('Picture',FITS.map(function(x){return {l:x[1],sel:pref('fit','contain')===x[0],on:function(){put('fit',x[0]);applyFit()}}}))}
// sleep timer: pauses and leaves the player, and asks the Pi to turn the bedroom lights off (what the Roku app does)
var SLEEPS=[[0,'Off'],[15,'15 minutes'],[30,'30 minutes'],[45,'45 minutes'],[60,'1 hour'],[90,'1½ hours'],[-1,'End of this video']];
function sleepLabel(){if(!P.sleepAt&&!P.sleepEnd)return 'Off';if(P.sleepEnd)return 'End of video';var m=Math.max(0,Math.round((P.sleepAt-Date.now())/60000));return m+' min left'}
function sleepMenu(){openMenu('Sleep timer',SLEEPS.map(function(x){return {l:x[1],sel:x[0]===0?!P.sleepAt&&!P.sleepEnd:x[0]===-1?!!P.sleepEnd:false,on:function(){P.sleepAt=x[0]>0?Date.now()+x[0]*60000:0;P.sleepEnd=x[0]===-1;toast(x[0]===0?'Sleep timer off':'Sleep timer: '+x[1],2000)}}}))}
function sleepNow(){P.sleepAt=0;P.sleepEnd=false;if(video.duration)setProgress(P.fileId,P.t.id,video.currentTime*1000,video.duration*1000,false);ghostSay('Sleep well 🌙',4000);if(PI)fetch('/api/sleep',{method:'POST'}).catch(function(){});closePlayer(true);go('home')}
// still watching? after 90 minutes without a key press (Roku and Netflix do this)
function stillWatching(){P.still=true;P.stillAt=Date.now();video.pause();openMenu('Still watching?',[{l:'Yes, keep going',on:function(){P.still=false;P.lastKey=Date.now();video.play().catch(function(){})}},{l:'No, I\'m done',on:function(){P.still=false;closePlayer()}},{l:'Don\'t ask again tonight',on:function(){P.still=false;P.noStill=true;video.play().catch(function(){})}}])}

// ---- audio tracks (when the TV's player exposes them)
function audioTracks(){var a=video.audioTracks;if(!a||!a.length)return [];var out=[];for(var i=0;i<a.length;i++)out.push(a[i]);return out}
function audioLabel(){var a=audioTracks();if(a.length<2)return a.length?'1 track':'—';for(var i=0;i<a.length;i++)if(a[i].enabled)return (a[i].language||a[i].label||'Track '+(i+1)).toUpperCase();return a.length+' tracks'}
function audioMenu(){var a=audioTracks();if(a.length<2)return toast(a.length?'This file has one audio track':'This TV doesn\'t list audio tracks for this file',2500);
 openMenu('Audio',a.map(function(tr,i){return {l:(tr.label||tr.language||'Track '+(i+1))+(tr.kind?' · '+tr.kind:''),sel:tr.enabled,on:function(){for(var j=0;j<a.length;j++)a[j].enabled=(j===i);toast('Audio: '+(tr.label||tr.language||'track '+(i+1)),1500)}}}))}

// ---- episodes of this season, from inside the player
function episodesMenu(){var t=P.t,e=findEp(t,P.fileId);if(!e)return;var se=t.seasons.filter(function(s){return s.n===e.ep.s})[0];if(!se)return;var w=watchMap();
 openMenu('Season '+se.n,se.eps.map(function(x){var p=w[x.id];return {l:x.e+'.  '+x.title,v:p&&p.done?'✓':x.id===P.fileId?'▶':'',sel:x.id===P.fileId,on:function(){if(x.id!==P.fileId){setProgress(P.fileId,t.id,video.currentTime*1000,(video.duration||0)*1000,false);playTitle(t,x.id)}}}}),se.eps.map(function(x){return x.id}).indexOf(P.fileId))}

// ---- subtitles: from the file's own tracks, from .srt files beside it in Drive, and from OpenSubtitles through the Pi
//      (the Pi's key, or yours from the phone app's settings, which the sync file carries). Picked like the phone app:
//      the release name closest to the file name wins, non-hearing-impaired and trusted uploads ahead, machine translations behind.
var SUBLANGS=[['en','English'],['es','Spanish'],['fr','French'],['de','German'],['it','Italian'],['pt-br','Portuguese'],['pl','Polish'],['nl','Dutch'],['tr','Turkish'],['ar','Arabic'],['hi','Hindi'],['ur','Urdu']];
function subLang(){return pref('subLang','en')}
function osKey(){var a=S.auth&&S.auth.settings||{},b=S.sync&&S.sync.arr||{};return a.osKey||b.osKey||''}
function osCreds(){var a=S.auth&&S.auth.settings||{},b=S.sync&&S.sync.arr||{};return {u:a.osUser||b.osUser||'',p:a.osPass||b.osPass||''}}
function osHeaders(){var h={'Content-Type':'application/json','Accept':'application/json'};var k=osKey();if(k)h['Api-Key']=k;return h}
function subsPossible(){return PI&&(!!osKey()||!!S.osPi)}
function subsLabel(){var tr=curTrack();if(tr&&tr.mode==='showing')return tr.label||'On';return 'Off'}
function curTrack(){var T=video.textTracks;if(!T)return null;for(var i=0;i<T.length;i++)if(T[i].mode==='showing')return T[i];return null}
function trackList(){var T=video.textTracks,out=[];if(T)for(var i=0;i<T.length;i++)if(T[i].kind==='subtitles'||T[i].kind==='captions')out.push(T[i]);return out}
function subsOff(){trackList().forEach(function(tr){tr.mode='hidden'});P.subsOn=false}
function showTrack(tr){trackList().forEach(function(x){x.mode=x===tr?'showing':'hidden'});P.subsOn=true;applySubStyle();applySubDelay()}
function subsSearch(t,fileId,lang){var e=t.type==='show'?findEp(t,fileId):null,q='languages='+encodeURIComponent(lang||subLang())+'&order_by=download_count';
 if(t.meta&&t.meta.id)q+=(t.type==='movie'?'&tmdb_id=':'&parent_tmdb_id=')+t.meta.id+(e?'&season_number='+e.ep.s+'&episode_number='+e.ep.e:'');else q+='&query='+encodeURIComponent(t.title+(e?' S'+e.ep.s+'E'+e.ep.e:''));
 var fname=(fileInfo(t,fileId)||{}).name||'';
 return fetch('/os/subtitles?'+q,{headers:osHeaders()}).then(function(r){if(r.status===401||r.status===403)throw new Error('OpenSubtitles refused the key');if(!r.ok)throw new Error('OpenSubtitles '+r.status);return r.json()}).then(function(j){
  return (j.data||[]).map(function(d){var a=d.attributes||{},f=a.files&&a.files[0];if(!f)return null;var rel=a.release||'';
   var sc=(fname?ZS.names.similarity(fname,rel):0)*10+(a.hearing_impaired?0:1.5)+(a.from_trusted?1:0)+Math.log10(1+(a.download_count||0))*0.6-((a.machine_translated||a.ai_translated)?4:0);
   return {file_id:f.file_id,rel:rel,lang:a.language,dl:a.download_count||0,hi:!!a.hearing_impaired,fps:a.fps,score:sc}}).filter(Boolean).sort(function(a,b){return b.score-a.score})})}
function subsLogin(){var c=osCreds();if(subsLogin.tok)return Promise.resolve(subsLogin.tok);if(!c.u&&!S.osAccount)return Promise.resolve('');
 return fetch('/os/login',{method:'POST',headers:osHeaders(),body:JSON.stringify({username:c.u,password:c.p})}).then(function(r){return r.json()}).then(function(l){subsLogin.tok=l.token||'';return subsLogin.tok}).catch(function(){return ''})}
function subsLoad(item,label){return subsLogin().then(function(tok){var h=osHeaders();if(tok)h.Authorization='Bearer '+tok;
 return fetch('/os/download',{method:'POST',headers:h,body:JSON.stringify({file_id:item.file_id,sub_format:'srt'})}).then(function(r){if(r.status===406)throw new Error('OpenSubtitles\' daily download limit is used up for today');return r.json()})}).then(function(dl){if(!dl.link)throw new Error(dl.message||'no download link');
  trackList().forEach(function(x){if(x.gfOnline){x.mode='disabled'}});var old=video.querySelectorAll('track[data-online]');for(var i=0;i<old.length;i++)old[i].remove();
  var tr=document.createElement('track');tr.kind='subtitles';tr.label=label||'Online';tr.srclang=(item.lang||'en').slice(0,2);tr.setAttribute('data-online','1');tr.src='/vtt?u='+encodeURIComponent(dl.link);video.appendChild(tr);
  setTimeout(function(){var T=trackList();var t2=T[T.length-1];if(t2){t2.gfOnline=true;showTrack(t2)}},400);if(dl.remaining!=null&&dl.remaining<5)toast(dl.remaining+' subtitle downloads left today',3000);return true})}
function subtitles(t,fileId){if(!pref('subs',false)&&!prof().subsOn)return;if(trackList().length)return;if(!subsPossible())return;if(P.subsBusy===fileId)return;P.subsBusy=fileId;
 subsSearch(t,fileId).then(function(list){if(!list.length){report('subs: none online');return}P.subsFound=list;return subsLoad(list[0],langName(list[0].lang)).then(function(){toast('Subtitles on',1500)})}).catch(function(e){report('subs: '+e.message)})}
function langName(c){var x=SUBLANGS.filter(function(l){return l[0]===(c||'').toLowerCase()})[0];return x?x[1]:(c||'').toUpperCase()}
function toggleSubs(){var tr=curTrack();if(tr){subsOff();toast('Subtitles off',1200);return}var T=trackList();if(T.length){showTrack(T[0]);toast('Subtitles: '+(T[0].label||'on'),1200);return}
 if(!subsPossible())return toast('No subtitles with this file. Online subtitles need an OpenSubtitles key (phone app → Settings).',4000);
 toast('Finding subtitles…',2500);subsSearch(P.t,P.fileId).then(function(list){if(!list.length)throw new Error('none found for this one');P.subsFound=list;return subsLoad(list[0],langName(list[0].lang))}).then(function(){toast('Subtitles on',1500)}).catch(function(e){toast('Subtitles: '+e.message,3500)})}
function subsMenu(){var items=[{l:'Off',sel:!curTrack(),on:function(){subsOff()}}];
 trackList().forEach(function(tr){items.push({l:(tr.label||tr.language||'Subtitles')+(tr.gfOnline?' · online':''),sel:tr.mode==='showing',on:function(){showTrack(tr)}})});
 if(subsPossible()){items.push({l:'Find online…',v:langName(subLang()),icon:I.search,on:function(){onlineSubsMenu();return true}});
  items.push({l:'Language for online subtitles',v:langName(subLang()),on:function(){langMenu();return true}})}
 items.push({l:'Size',v:['Small','Normal','Large','Huge'][pref('subSize',1)],on:function(){put('subSize',(pref('subSize',1)+1)%4);applySubStyle();subsMenu();return true}});
 items.push({l:'Timing',v:(P.subDelay||0)>0?'+'+(P.subDelay/1000).toFixed(1)+' s':(P.subDelay||0)<0?(P.subDelay/1000).toFixed(1)+' s':'In sync',on:function(){delayMenu();return true}});
 openMenu('Subtitles',items)}
function langMenu(){openMenu('Subtitle language',SUBLANGS.map(function(l){return {l:l[1],sel:subLang()===l[0],on:function(){put('subLang',l[0]);onlineSubsMenu();return true}}}))}
function onlineSubsMenu(){openMenu('Finding subtitles…',[{l:'Searching OpenSubtitles for '+langName(subLang())+'…',dim:true}]);
 subsSearch(P.t,P.fileId).then(function(list){if(!P.menu)return;if(!list.length)return openMenu('Subtitles online',[{l:'Nothing found in '+langName(subLang()),dim:true},{l:'Try another language',on:function(){langMenu();return true}}]);
  openMenu('Subtitles online · '+langName(subLang()),list.slice(0,12).map(function(it){return {l:(it.rel||'untitled').slice(0,60),v:(it.hi?'HI · ':'')+it.dl+' ↓',on:function(){toast('Loading subtitles…',2000);subsLoad(it,langName(it.lang)+' · '+(it.rel||'').slice(0,20)).then(function(){toast('Subtitles on',1200)}).catch(function(e){toast('Subtitles: '+e.message,3500)})}}}))}).catch(function(e){if(P.menu)openMenu('Subtitles online',[{l:e.message,dim:true}])})}
function delayMenu(){var d=P.subDelay||0;openMenu('Subtitle timing',[{l:'Later by 0.5 s',on:function(){P.subDelay=d+500;applySubDelay();delayMenu();return true}},{l:'Earlier by 0.5 s',on:function(){P.subDelay=d-500;applySubDelay();delayMenu();return true}},{l:'Back in sync',sel:!d,on:function(){P.subDelay=0;applySubDelay()}}],d>0?0:d<0?1:2)}
function applySubDelay(){var tr=curTrack();if(!tr||!tr.cues)return;var d=(P.subDelay||0)/1000;for(var i=0;i<tr.cues.length;i++){var c=tr.cues[i];if(c.gfS==null){c.gfS=c.startTime;c.gfE=c.endTime}try{c.startTime=Math.max(0,c.gfS+d);c.endTime=Math.max(0.1,c.gfE+d)}catch(e){}}}
function applySubStyle(){var st=$('#substyle');if(!st){st=document.createElement('style');st.id='substyle';document.head.appendChild(st)}var px=[22,30,38,48][pref('subSize',1)];st.textContent='video::cue{font-family:Inter,sans-serif;font-size:'+px+'px;background:rgba(0,0,0,.55);color:#fff;text-shadow:0 2px 4px #000}'}
applySubStyle();

// ---- the bar's buttons (adds Episodes, Audio when there is a choice, and the cog) and what they do
function pButtons(e){var b=[{k:'rw10',i:I.rw10,l:skipStep()+' seconds back'},{k:'pp',i:video.paused?I.play:I.pause,l:video.paused?'Play':'Pause',big:true},{k:'ff10',i:I.ff10,l:skipStep()+' seconds on'}];
 if(e&&e.next)b.push({k:'next',i:I.skipnext,l:'Next episode · S'+e.next.s+':E'+e.next.e});
 if(e)b.push({k:'eps',i:I.list,l:'Episodes'});
 b.push({k:'subs',i:I.cc,l:'Subtitles · '+subsLabel(),dim:!trackList().length&&!subsPossible()});
 if(audioTracks().length>1)b.push({k:'audio',i:I.audio,l:'Audio · '+audioLabel()});
 b.push({k:'opts',i:I.cog,l:'Options'});
 if(inIntro())b.push({k:'skip',i:I.flash,l:'Skip intro'});
 return b}
var actBase=P.act;
P.act=function(k){P.lastKey=Date.now();
 if(k==='rw10')return seekBy(-skipStep());if(k==='ff10')return seekBy(skipStep());
 if(k==='eps')return episodesMenu();if(k==='audio')return audioMenu();if(k==='opts')return optionsMenu();if(k==='subs')return subsMenu();
 return actBase(k)};

// ---- keys: the menu first, then the up-next card, then the normal bar
var keyBase=P.key;
P.key=function(k){P.lastKey=Date.now();
 if(P.menu&&menuKey(k))return;
 if(P.upNext){if(k===KEY.OK){P.upNext=false;playTitle(P.t,P.next.id,true);return}if(inK(k,KEY.BACK)){P.upNext=false;closePlayer();return}return}
 if(P.err||P.celeb||P.count>=0)return keyBase(k);
 if(k===KEY.D&&!(P.ctl||video.paused)){optionsMenu();return}   // ▼ with the bar hidden opens Options, as on the Roku
 return keyBase(k)};

// ---- drawing: menu, clock + "ends at", playback info, up-next card, the hidden-bar intro button
var drawBase=drawP;
drawP=function(){drawBase();if(!P.open)return;var h='';var d=video.duration||0,c=video.currentTime||0;
 if(P.ctl||video.paused){var left=Math.max(0,d-c)/(video.playbackRate||1),end=new Date(Date.now()+left*1000);
  h+='<div class="pclock"><span class="clock">'+clockTxt()+'</span><small>'+(d?'Ends at '+('0'+end.getHours()).slice(-2)+':'+('0'+end.getMinutes()).slice(-2):'')+(P.sleepAt||P.sleepEnd?' · 🌙 '+sleepLabel():'')+'</small></div>'}
 if(P.stats){var fi=fileInfo(P.t,P.fileId)||{},b=video.buffered,ah=0;for(var i=0;i<b.length;i++)if(b.start(i)<=c+0.5&&b.end(i)>=c)ah=b.end(i)-c;var q=video.getVideoPlaybackQuality?video.getVideoPlaybackQuality():null;
  h+='<div class="stat">'+esc((fi.name||'').slice(0,70))+'<br>'+video.videoWidth+'×'+video.videoHeight+(fi.codec?' · '+fi.codec:'')+(fi.size?' · '+(fi.size/1073741824).toFixed(1)+' GB':'')+(fi.size&&d?' · '+Math.round(fi.size*8/d/1000)+' kb/s':'')+'<br>'+Math.round(ah)+' s buffered · '+(q?q.droppedVideoFrames+' dropped of '+q.totalVideoFrames:'')+' · '+(video.playbackRate||1)+'× · '+(PI?'via the Pi':'direct')+'</div>'}
 if(P.upNext&&P.next)h+='<div class="next"><span class="k">UP NEXT</span><b>'+esc('S'+P.next.s+':E'+P.next.e+' · '+P.next.title)+'</b>Autoplay is off · OK plays it, BACK leaves</div>';
 if(P.menu)h+=menuHtml();
 if(h)pl.insertAdjacentHTML('beforeend',h)};

// ---- timers: sleep, still watching, the 45-second next-episode card, autoplay off
video.addEventListener('timeupdate',function(){if(!P.open||video.paused)return;var d=video.duration||0,c=video.currentTime||0;
 if(P.sleepAt&&Date.now()>=P.sleepAt)return sleepNow();
 if(!P.still&&!P.noStill&&pref('still',true)&&Date.now()-(P.lastKey||P.openedAt||Date.now())>90*60000&&d-c>120)stillWatching();
 if(d&&d-c<45&&d-c>1&&!P.nextShown&&P.t.type==='show'){var e=findEp(P.t,P.fileId);if(e&&e.next){P.nextShown=true;P.next=e.next;ghostSay('Next: S'+e.next.s+':E'+e.next.e+' · '+e.next.title+(autoplayOn()?' · plays by itself':''),6000)}}});
video.addEventListener('ended',function(){if(!P.open)return;if(P.sleepEnd)return sleepNow();if(P.next&&P.count>=0&&!autoplayOn()){clearTimeout(P.countT);P.count=-1;P.upNext=true;P.ctl=true;drawP()}});
var playBase=playTitle;
playTitle=function(t,fileId,fromStart){playBase(t,fileId,fromStart);if(P.open&&P.fileId===fileId){P.openedAt=Date.now();P.lastKey=Date.now();P.nextShown=false;P.upNext=false;P.menu=null;P.subDelay=0;subsLogin.tok=subsLogin.tok||'';var r=+pref('rate',1)||1;video.playbackRate=r;applyFit()}};
var closeBase=closePlayer;
closePlayer=function(silent){P.menu=null;P.upNext=false;P.sleepAt=0;P.sleepEnd=false;P.still=false;closeBase(silent)};

// icons more.js adds (MDI codepoints)
I.audio='F057E';I.list='F0279';I.aspect='F0A24';I.sleep='F04B2';I.people='F0849';I.person='F0004';I.clock='F0150';I.trend='F0535';I.collection='F0770';I.subs='F0A4D';

// =====================================================================================================================
// X-RAY v2: live cast from TMDB (guest stars too), who's in this scene from the subtitles, actor pages with bios and
// filmographies, more like this, facts and crew: with Request straight to Radarr/Sonarr for anything you don't have
// =====================================================================================================================
var COMMON_WORDS={the:1,and:1,you:1,man:1,boy:1,girl:1,guy:1,mom:1,dad:1,mother:1,father:1,doctor:1,mr:1,mrs:1,miss:1,sir:1,king:1,queen:1,lord:1,lady:1,self:1,himself:1,herself:1,young:1,old:1,voice:1,uncredited:1,narrator:1,officer:1,agent:1,captain:1,detective:1,nurse:1,waiter:1,cop:1,one:1,two:1,little:1,big:1};
function tmdbTypeOf(t){return t.type==='movie'?'movie':'tv'}
function ownByTmdb(type,id){for(var i=0;i<S.titles.length;i++){var t=S.titles[i];if(t.meta&&t.meta.id===id&&tmdbTypeOf(t)===type)return t}return null}
function yearOf2(x){return (x.release_date||x.first_air_date||'').slice(0,4)}
function nameOf(x){return x.title||x.name||''}
function mediaOf(x,fallback){return x.media_type||x.media||fallback||'movie'}
function xrayPrep(t,fileId){P.x={cast:null,crew:[],facts:[],rec:[],tag:'',loading:true};P.xv=null;P.xi=0;P.xj=0;P.xrow=0;if(!t.meta||!t.meta.id||!tmdbKey()){P.x.cast=(t.cast||[]).slice();P.x.loading=false;return}
 var type=tmdbTypeOf(t),id=t.meta.id,e=t.type==='show'?findEp(t,fileId):null,jobs=[];
 var credP=type==='movie'?tmdbc('movie/'+id+'/credits'):(e?tmdbc('tv/'+id+'/season/'+e.ep.s+'/episode/'+e.ep.e+'/credits').catch(function(){return null}):Promise.resolve(null));
 jobs.push(credP.then(function(c){if(!c||c.success===false)return tmdbc('tv/'+id+'/aggregate_credits').then(function(a){return {cast:(a.cast||[]).map(function(p){p.character=(p.roles||[])[0]&&p.roles[0].character||'';return p}),crew:(a.crew||[]).map(function(p){p.job=(p.jobs||[])[0]&&p.jobs[0].job||'';return p})}});return c}).then(function(c){
  var cast=(c.cast||[]).map(function(p){return {id:p.id,name:p.name,role:p.character||'',photo:p.profile_path||''}}),guests=(c.guest_stars||[]).map(function(p){return {id:p.id,name:p.name,role:p.character||'',photo:p.profile_path||'',guest:true}});
  P.x.cast=cast.concat(guests).slice(0,40);if(!P.x.cast.length)P.x.cast=(t.cast||[]).slice();
  var want={Director:1,Screenplay:1,Writer:1,'Original Music Composer':1,'Director of Photography':1,Producer:1,'Executive Producer':1},seen={};
  (c.crew||[]).forEach(function(p){if(want[p.job]&&!seen[p.job+p.name]){seen[p.job+p.name]=1;P.x.crew.push(p.job+': '+p.name)}});P.x.crew=P.x.crew.slice(0,6)}).catch(function(){P.x.cast=(t.cast||[]).slice()}));
 jobs.push(tmdbc(type+'/'+id).then(function(d){var f=[];if(d.tagline)P.x.tag=d.tagline;if(d.release_date||d.first_air_date)f.push('Released '+new Date(d.release_date||d.first_air_date).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}));
  var co=(d.production_companies||[])[0],nw=(d.networks||[])[0];if(nw)f.push(nw.name);else if(co)f.push(co.name);if(d.budget)f.push('Budget $'+Math.round(d.budget/1e6)+'m');if(d.revenue)f.push('Box office $'+Math.round(d.revenue/1e6)+'m');if(d.number_of_episodes)f.push(d.number_of_seasons+' seasons · '+d.number_of_episodes+' episodes');if(d.status&&d.status!=='Released')f.push(d.status);P.x.facts=f}).catch(function(){}));
 jobs.push(tmdbc(type+'/'+id+'/recommendations').then(function(j){var r=(j.results||[]);if(r.length<4)return tmdbc(type+'/'+id+'/similar').then(function(s){return r.concat(s.results||[])});return r}).then(function(r){var seen={};P.x.rec=r.filter(function(x){if(!x.poster_path||seen[x.id])return false;seen[x.id]=1;x.media_type=x.media_type||type;return true}).slice(0,12)}).catch(function(){}));
 Promise.all(jobs).then(function(){P.x.loading=false;if(P.open&&video.paused)drawP()})}
function xrayList(){return P.x&&P.x.cast||(P.t&&P.t.cast||[])}
function xrVisible(){return !!(P.open&&video.paused&&!P.loading&&P.seekTo<0&&P.xray&&!P.menu)}
// who's talking: character names from the subtitles over the last two and a half minutes
function inScene(){var L=xrayList();if(!L.length)return [];var T=trackList(),cues=[],c=video.currentTime||0;T.forEach(function(tr){if(!tr.cues)return;for(var i=0;i<tr.cues.length;i++){var q=tr.cues[i];if(q.endTime>=c-150&&q.startTime<=c+8)cues.push(q.text||'')}});
 if(!cues.length)return [];var txt=cues.join(' ').toLowerCase();var out=[];L.forEach(function(p){if(out.length>=8)return;var words=(p.role||'').split(/[\s\/\(\)",.-]+/).filter(function(w){return w.length>=3&&!COMMON_WORDS[w.toLowerCase()]});for(var i=0;i<words.length;i++){if(new RegExp('\\b'+words[i].toLowerCase().replace(/[^a-z0-9']/g,'')+'\\b').test(txt)){out.push(p);break}}});return out}
function personCard(p,on,small){return '<div class="xp'+(on?' f':'')+(small?' sm':'')+'">'+(p.photo?'<img src="'+img(p.photo,'w185')+'" alt="">':'<i>'+esc((p.name||'?')[0])+'</i>')+'<b>'+esc(p.name)+'</b><small>'+esc(p.guest?'guest · ':'')+esc(p.role?p.role:'')+'</small></div>'}
function miniCard(x,on,badge){var own=ownByTmdb(mediaOf(x),x.id);return '<div class="xc'+(on?' f':'')+'">'+(x.poster_path?'<img src="'+img(x.poster_path,'w185')+'" alt="">':'<span class="nm">'+esc(nameOf(x))+'</span>')+(own?'<em>IN GFLIX</em>':badge?'<em class="o">'+esc(badge)+'</em>':'')+'</div>'}
function strip(items,i,fn){var vis=items.slice(Math.max(0,Math.min(i-2,items.length-6)),Math.max(0,Math.min(i-2,items.length-6))+6);var start=Math.max(0,Math.min(i-2,items.length-6));return '<div class="xs">'+vis.map(function(x,j){return fn(x,start+j===i)}).join('')+'</div>'}
function xrayHtml(){var t=P.t,x=P.x||{cast:xrayList(),rec:[],crew:[],facts:[]},d=video.duration||0,left=Math.max(0,d-(video.currentTime||0))/(video.playbackRate||1),end=new Date(Date.now()+left*1000),e=t.type==='show'?findEp(t,P.fileId):null,on=P.row==='xray';
 var h='<div class="xray'+(on?' on':'')+'"><h3>X-RAY'+(on?'':'<small>▲ from the bar to browse</small>')+'</h3>';
 if(P.xv)return h+xrayView()+'</div>';
 h+='<div class="t">'+esc(t.title)+(e?' <small>S'+e.ep.s+':E'+e.ep.e+' · '+esc(e.ep.title)+'</small>':'')+'</div><div class="ends">Ends at '+('0'+end.getHours()).slice(-2)+':'+('0'+end.getMinutes()).slice(-2)+' · '+Math.round(left/60)+' min left'+(t.rating?' · ★ '+(+t.rating).toFixed(1):'')+'</div>';
 var sc=inScene();if(sc.length)h+='<div class="sec">In this scene</div><div class="scene">'+sc.map(function(p){return esc(p.name)}).join(' · ')+'</div>';
 var L=xrayList();h+='<div class="sec'+(on&&P.xrow===0?' lit':'')+'">Cast'+(x.loading?' · loading…':'')+(on&&P.xrow===0?' · OK for their films':'')+'</div>';
 h+=L.length?strip(L,on&&P.xrow===0?P.xi:-1,function(p,f){return personCard(p,f)}):'<div class="dim">No cast details for this one.</div>';
 if(x.rec&&x.rec.length){h+='<div class="sec'+(on&&P.xrow===1?' lit':'')+'">More like this'+(on&&P.xrow===1?' · OK to open':'')+'</div>'+strip(x.rec,on&&P.xrow===1?P.xj:-1,function(r,f){return miniCard(r,f)})}
 var about=[].concat(x.facts||[],x.crew||[]);if(x.tag)h+='<div class="tag">'+esc(x.tag)+'</div>';if(about.length)h+='<div class="about">'+about.map(esc).join('<br>')+'</div>';
 if(e&&e.ep.ov)h+='<div class="about ov">'+esc(e.ep.ov)+'</div>';
 return h+'</div>'}
function xrayView(){var v=P.xv;
 if(v.kind==='actor'){var p=v.p,h='<div class="actor">'+(p.profile_path?'<img src="'+img(p.profile_path,'w342')+'" alt="">':'')+'<div><div class="t">'+esc(p.name)+'</div><div class="ends">'+esc([v.role?'as '+v.role:'',ageTxt(p),p.place_of_birth||''].filter(Boolean).join(' · '))+'</div><div class="bio">'+esc((p.biography||'').slice(0,420))+((p.biography||'').length>420?'…':'')+'</div></div></div>';
  h+='<div class="sec lit">Films & shows'+(v.credits.length?' · OK to open':'')+'</div>';
  h+=v.credits.length?strip(v.credits,v.k,function(c,f){return miniCard(c,f,yearOf2(c))}):'<div class="dim">'+(v.loading?'Loading…':'Nothing else well known.')+'</div>';
  if(v.credits[v.k])h+='<div class="about">'+esc(nameOf(v.credits[v.k])+(yearOf2(v.credits[v.k])?' ('+yearOf2(v.credits[v.k])+')':'')+(v.credits[v.k].character?' · as '+v.credits[v.k].character:''))+'</div>';
  return h+'<div class="hint">BACK returns to the cast</div>'}
 if(v.kind==='credit'){var x=v.x,own=v.own,b=v.buttons,h2='<div class="credit">'+(x.poster_path?'<img src="'+img(x.poster_path,'w342')+'" alt="">':'')+'<div><div class="kind">'+esc((mediaOf(x)==='movie'?'Film':'TV show')+(yearOf2(x)?' · '+yearOf2(x):'')+(x.vote_average?' · ★ '+(+x.vote_average).toFixed(1):''))+'</div><div class="t">'+esc(nameOf(x))+'</div>'+(x.character?'<div class="ends">'+esc(v.who?v.who+' as '+x.character:'as '+x.character)+'</div>':'')+'<div class="bio">'+esc((x.overview||'').slice(0,330))+'</div></div></div>';
  h2+='<div class="xbtns">'+b.map(function(bt,i){return '<div class="btn'+(i===v.b?' f':'')+(bt.pri?' pri':'')+'" >'+ico(bt.icon)+esc(bt.l)+'</div>'}).join('')+'</div>';
  h2+='<div class="about">'+(own?'In your Gflix library ✓':v.wo===undefined?'Checking where it streams…':v.wo||'Not streaming in the UK right now.')+'</div>';
  return h2+'<div class="hint">BACK goes back</div>'}
 return ''}
function ageTxt(p){if(!p.birthday)return '';var b=new Date(p.birthday),d=p.deathday?new Date(p.deathday):new Date();var a=d.getFullYear()-b.getFullYear()-((d.getMonth()<b.getMonth()||(d.getMonth()===b.getMonth()&&d.getDate()<b.getDate()))?1:0);return p.deathday?b.getFullYear()+'–'+d.getFullYear()+' (died at '+a+')':a+' years old'}
function openActor(c){if(!tmdbKey())return toast('No TMDB key for actor pages',2500);P.xv={kind:'actor',p:{name:c.name,profile_path:c.photo},role:c.role,credits:[],k:0,loading:true};drawP();
 var idP=c.id?Promise.resolve(c.id):tmdbc('search/person','query='+encodeURIComponent(c.name)).then(function(j){var p=(j.results||[])[0];if(!p)throw new Error('not found');return p.id});
 idP.then(function(id){return tmdbc('person/'+id,'append_to_response=combined_credits')}).then(function(p){if(!P.xv||P.xv.kind!=='actor')return;var seen={};
  var cr=(p.combined_credits&&p.combined_credits.cast||[]).filter(function(x){if(!x.poster_path||seen[x.id])return false;seen[x.id]=1;if(x.media_type==='tv'&&(x.episode_count||0)<2&&(x.vote_count||0)<500)return false;return true}).sort(function(a,b){return (b.vote_count||0)*(b.popularity||1)-(a.vote_count||0)*(a.popularity||1)}).slice(0,15);
  P.xv.p=p;P.xv.credits=cr;P.xv.loading=false;drawP()}).catch(function(e){if(P.xv){P.xv.loading=false;drawP()}})}
function openCredit(x,who,parent){var type=mediaOf(x),own=ownByTmdb(type,x.id),b=[];
 if(own)b.push({l:own.type==='show'&&own.label?own.label:own.started?'Resume':'Play',icon:I.play,pri:true,on:function(){closePlayer(true);openTitle(own.id);playTitle(own,own.play)}});
 if(own)b.push({l:'Open in Gflix',icon:I.info,on:function(){closePlayer(true);openTitle(own.id)}});
 if(!own&&PI){var st=streamTitle({media:type,id:x.id,title:x.title,name:x.name,release_date:x.release_date,first_air_date:x.first_air_date,overview:x.overview,vote_average:x.vote_average,poster_path:x.poster_path,backdrop_path:x.backdrop_path},'');
  b.push({l:st.requested?'Requested ✓':'Request in '+(type==='movie'?'Radarr':'Sonarr'),icon:I.download,pri:true,on:function(){if(st.requested)return toast('Already requested',1500);request(st);P.xv.buttons[0].l='Requested ✓';drawP()}})}
 if(!own)b.push({l:'Where to watch',icon:I.tv,on:function(){toast(P.xv.wo||'Not streaming in the UK right now.',4000)}});
 P.xv={kind:'credit',x:x,own:own,who:who||'',buttons:b,b:0,parent:parent||null};drawP();
 tmdbc(type+'/'+x.id+'/watch/providers').then(function(j){var gb=(j.results||{}).GB||{},out=[];[['flatrate','Included with'],['free','Free on'],['ads','Free with ads on'],['rent','Rent on'],['buy','Buy on']].forEach(function(k){var l=(gb[k[0]]||[]).map(function(p){return p.provider_name}).slice(0,4);if(l.length)out.push(k[1]+' '+l.join(', '))});if(P.xv&&P.xv.x===x){P.xv.wo=out.join(' · ');drawP()}}).catch(function(){if(P.xv&&P.xv.x===x){P.xv.wo='';drawP()}})}
function xrayKey(k){var v=P.xv,x=P.x||{cast:xrayList(),rec:[]},L=xrayList();
 if(v){if(inK(k,KEY.BACK)){P.xv=v.parent||null;drawP();return true}
  if(v.kind==='actor'){var n=v.credits.length;if(k===KEY.L&&n){v.k=(v.k+n-1)%n}else if(k===KEY.R&&n){v.k=(v.k+1)%n}else if(k===KEY.OK&&n){openCredit(v.credits[v.k],v.p.name,v);return true}drawP();return true}
  if(v.kind==='credit'){var m=v.buttons.length;if(k===KEY.L&&m)v.b=(v.b+m-1)%m;else if(k===KEY.R&&m)v.b=(v.b+1)%m;else if(k===KEY.OK&&m)return v.buttons[v.b].on(),true;drawP();return true}
  return true}
 if(inK(k,KEY.BACK)){P.row='bar';drawP();return true}
 if(P.xrow===0){var n0=L.length;if(k===KEY.L&&n0)P.xi=(P.xi+n0-1)%n0;else if(k===KEY.R&&n0)P.xi=(P.xi+1)%n0;else if(k===KEY.OK&&n0){openActor(L[P.xi]);return true}else if(k===KEY.D){if(x.rec&&x.rec.length)P.xrow=1;else P.row='bar'}else if(k===KEY.U){}drawP();return true}
 if(P.xrow===1){var n1=x.rec.length;if(k===KEY.L&&n1)P.xj=(P.xj+n1-1)%n1;else if(k===KEY.R&&n1)P.xj=(P.xj+1)%n1;else if(k===KEY.OK&&n1){openCredit(x.rec[P.xj],'',null);return true}else if(k===KEY.U)P.xrow=0;else if(k===KEY.D)P.row='bar';drawP();return true}
 return true}
var keyBase2=P.key;
P.key=function(k){if(xrVisible()){if(P.row==='xray')return xrayKey(k);if(P.row==='bar'&&k===KEY.U){P.row='xray';P.xrow=0;drawP();return}}
 else if(P.row==='xray')P.row='bar';
 return keyBase2(k)};
video.addEventListener('play',function(){if(P.row==='xray')P.row='btn';P.xv=null});

// ---- per-play set-up (playTitle itself is asynchronous, so this runs once the TV has the file's metadata)
video.addEventListener('loadedmetadata',function(){if(!P.open||!P.t)return;var t=P.t,fileId=P.fileId;
 P.openedAt=Date.now();P.lastKey=Date.now();P.nextShown=false;P.upNext=false;P.menu=null;P.subDelay=0;P.row=P.row==='xray'?'btn':P.row;
 var r=+pref('rate',1)||1;if(r!==1){video.playbackRate=r;P.rate=r}applyFit();
 xrayPrep(t,fileId);sidecarSubs(t,fileId);
 setTimeout(function(){if(P.open&&P.fileId===fileId)subtitles(t,fileId)},1200)});
// subtitle files sitting next to the video in your Drive (the phone app's scan lists them): offered as tracks via the Pi
function sidecarSubs(t,fileId){if(!PI)return;var raw=t.raw||{},list=[];function add(a){(a||[]).forEach(function(s){if(s&&s.id&&list.map(function(x){return x.id}).indexOf(s.id)<0)list.push(s)})}
 add(raw.subs);(raw.files||[]).forEach(function(f){if(f.id===fileId)add(f.subs)});
 (raw.seasons||[]).forEach(function(se){(se.episodes||[]).forEach(function(e){if(e.id===fileId||(e.versions||[]).some(function(v){return v.id===fileId})){add(e.subs);(e.versions||[]).forEach(function(v){if(v.id===fileId)add(v.subs)})}})});
 list.slice(0,8).forEach(function(s){var tr=document.createElement('track');tr.kind='subtitles';tr.label=(langName(s.lang||'en'))+(s.label?' · '+s.label:'')+(s.forced?' (forced)':'')+' · Drive';tr.srclang=(s.lang||'en').slice(0,2);tr.src='/srt/'+encodeURIComponent(s.id)+'?s='+encodeURIComponent(SESSION);video.appendChild(tr)});
 if(list.length){setTimeout(function(){var want=(pref('subs',false)||prof().subsOn),T=trackList();T.forEach(function(x){x.mode='hidden'});if(want){var pick=T.filter(function(x){return x.srclang===subLang().slice(0,2)&&!/forced/.test(x.label)})[0]||T[0];if(pick){showTrack(pick);toast('Subtitles: '+pick.label,1500)}}},500)}}
if(PI)fetch('/api/subs/ready').then(function(r){return r.json()}).then(function(j){S.osPi=!!j.key;S.osAccount=!!j.account}).catch(function(){});

// =====================================================================================================================
// TITLE PAGE: cast row (OK → actor page), more like this, more in the collection, the title's logo artwork
// =====================================================================================================================
function rowHtml(title,icon,items,r){return '<div class="row"><h2>'+ico(icon)+esc(title)+'</h2><div class="track">'+items.map(function(o,j){return card(o,r,j,null)}).join('')+'</div></div>'}
function recTitle(x){return ownByTmdb(mediaOf(x),x.id)||streamTitle({media:mediaOf(x),id:x.id,title:x.title,name:x.name,release_date:x.release_date,first_air_date:x.first_air_date,overview:x.overview,vote_average:x.vote_average,poster_path:x.poster_path,backdrop_path:x.backdrop_path},'')}
function filmography(p){var seen={};return (p.combined_credits&&p.combined_credits.cast||[]).filter(function(x){if(!x.poster_path||seen[x.id])return false;seen[x.id]=1;if(x.media_type==='tv'&&(x.episode_count||0)<2&&(x.vote_count||0)<500)return false;return true}).sort(function(a,b){return (b.vote_count||0)*(b.popularity||1)-(a.vote_count||0)*(a.popularity||1)}).slice(0,15)}
function titleExtras(t,r,acts){var h='';acts.open=acts.open||function(e){openTitle(e.getAttribute('data-id'))};
 if(t.cast&&t.cast.length){acts.person=function(e){showPerson(t.cast[+e.getAttribute('data-pi')],t.id)};
  h+='<div class="row"><h2>'+ico(I.people)+'Cast</h2><div class="track">'+t.cast.slice(0,12).map(function(c,i){return '<div class="card pc" data-r="'+r+'" data-c="'+i+'" data-a="person" data-pi="'+i+'">'+(c.photo?'<img src="'+img(c.photo,'w185')+'" alt="">':'<i>'+esc((c.name||'?')[0])+'</i>')+'<b>'+esc(c.name)+'</b><small>'+esc(c.role||'')+'</small></div>'}).join('')+'</div></div>';r++}
 var x=t._x||{};if(x.rec&&x.rec.length){h+=rowHtml('More like this',I.ghost,x.rec.map(recTitle),r);r++}
 if(t.collection){var coll=S.titles.filter(function(o){return o.collection===t.collection&&o.id!==t.id}).sort(by('year',1));if(coll.length){h+=rowHtml('More in '+t.collection,I.collection,coll,r);r++}}
 return h}
var openBase=openTitle;
openTitle=function(id){var t=S.byId[id];S.curTitle=t;if(!t||t.stream||!t.meta||!t.meta.id||!tmdbKey()||t._x!==undefined)return openBase(id);
 t._x=null;var done=false;function fin(){if(done)return;done=true;openBase(id)}
 var type=tmdbTypeOf(t),tid=t.meta.id;
 Promise.all([tmdbc(type+'/'+tid+'/recommendations').then(function(j){var r=j.results||[];if(r.length<4)return tmdbc(type+'/'+tid+'/similar').then(function(s){return r.concat(s.results||[])});return r}).catch(function(){return []}),
  tmdbc(type+'/'+tid+'/images','include_image_language=en,null').then(function(j){var l=(j.logos||[]).filter(function(x){return x.iso_639_1==='en'})[0]||(j.logos||[])[0];return l?l.file_path:''}).catch(function(){return ''})])
 .then(function(a){var seen={};t._x={rec:a[0].filter(function(x){if(!x.poster_path||seen[x.id])return false;seen[x.id]=1;x.media_type=x.media_type||type;return true}).slice(0,15),logo:a[1]};
  if(done){if(S.curTitle===t&&$('.detail h1')&&!$('.detail.person')){if(V.r===0&&!V.inRail)openBase(id);else fitEps()}return}fin()});
 setTimeout(fin,1200)};
var fitBase=fitEps;
fitEps=function(){var t=S.curTitle,h1=$('.detail h1');if(t&&t._x&&t._x.logo&&h1&&!h1.querySelector('img')&&!$('.detail.person')){var im=document.createElement('img');im.className='logo';im.alt=t.title;im.onload=fitBase;im.src=img(t._x.logo,'w500');h1.innerHTML='';h1.appendChild(im)}fitBase()};
// an actor's own page: photo, life, biography, and everything they are known for (yours play, the rest open where-to-watch + Request)
function showPerson(c,backId){var acts={open:function(e){openTitle(e.getAttribute('data-id'))}};S.page='person';var alive=true;
 function draw(p,credits){if(!alive)return;var h=navHtml()+'<div class="main"><div class="detail person">'+(p.profile_path?'<img class="pic" src="'+img(p.profile_path,'w342')+'" alt="">':'')+'<div class="in"><div class="kind">'+esc(p.known_for_department==='Acting'||!p.known_for_department?'Actor':p.known_for_department)+'</div><h1>'+esc(p.name)+'</h1><div class="m">'+esc([c.role?'as '+c.role:'',ageTxt(p),p.place_of_birth?'born in '+p.place_of_birth:''].filter(Boolean).join(' · '))+'</div><p class="ov">'+esc(p.biography||(p._loading?'Loading…':'No biography on TMDB.'))+'</p></div>';
  h+='<div class="eps"><div class="epsin">'+(credits.length?rowHtml('Films & shows',I.movie,credits.map(recTitle),0):'<div style="color:var(--tx2);font-size:14px">'+(p._loading?'Finding their films…':'Nothing else well known.')+'</div>')+'</div></div></div></div>';
  var keep=V.r,kc=V.c[V.r];mount(h,acts,{onBack:function(){alive=false;if(backId)openTitle(backId);else go('home')},r:credits.length?0:0,c:credits.length?Math.min(kc||0,credits.length-1):0});fitBase()}
 draw({name:c.name,profile_path:c.photo,_loading:true},[]);
 (c.id?Promise.resolve(c.id):tmdbc('search/person','query='+encodeURIComponent(c.name)).then(function(j){var p=(j.results||[])[0];if(!p)throw new Error('not found');return p.id})).then(function(id){return tmdbc('person/'+id,'append_to_response=combined_credits')}).then(function(p){if(S.page!=='person')return;draw(p,filmography(p))}).catch(function(){if(S.page==='person')draw({name:c.name,profile_path:c.photo},[])})}

// =====================================================================================================================
// HOME: Top 10 on each service today (numbered), Trending this week, Popular-on rows on the Films/Shows pages, a clock
// =====================================================================================================================
var rowsBase=rowsFor;
rowsFor=function(page){var rows=rowsBase(page);
 if(page==='home'){var out=[],ins=false;rows.forEach(function(r){if(S.stream.indexOf(r)>=0){if(!ins){ins=true;S.stream.forEach(function(s){out.push({title:'Top 10 on '+s.title.replace(/^Popular on /,'')+' today',icon:I.crown,items:s.items.slice(0,10),kind:'top'})});if(S.trending&&S.trending.length)out.push({title:'Trending this week',icon:I.trend,items:S.trending})}}else out.push(r)});rows=out;
  if(!S.trending&&tmdbKey()&&!S.trendingBusy){S.trendingBusy=true;tmdbc('trending/all/week').then(function(j){S.trending=(j.results||[]).filter(function(x){return x.poster_path&&(x.media_type==='movie'||x.media_type==='tv')}).slice(0,20).map(function(x){x.media=x.media_type;return ownByTmdb(x.media_type,x.id)||streamTitle(x,'Trending')});if(S.page==='home'&&!P.open&&V.r===0&&!V.inRail)showRows('home')}).catch(function(){})}}
 if(page==='movies'||page==='tv'){var want=page==='movies'?'movie':'show';S.stream.forEach(function(s){var it=s.items.filter(function(t){return t.type===want});if(it.length>=4)rows.push({title:s.title,items:it})})}
 return rows};
var navBase=navHtml;
navHtml=function(){return navBase()+'<div class="clock top">'+clockTxt()+'</div>'};

// =====================================================================================================================
// SETTINGS: a Player section and a Subtitles section
// =====================================================================================================================
function settingsExtras(r,acts,r0){var h='<div class="sec">Player</div><div class="btns">',c=0;function b(a,label,icon,on,fn){acts[a]=function(){fn();showSettings(r0)};h+='<div class="btn'+(on?' lit':'')+'" data-r="'+r+'" data-c="'+(c++)+'" data-a="'+a+'">'+ico(icon)+esc(label)+'</div>'}
 b('x_auto','Autoplay next: '+(autoplayOn()?'on':'off'),I.play,autoplayOn(),function(){put('autoplay',!autoplayOn())});
 b('x_skip','Skip step: '+skipStep()+' s',I.ff10,false,function(){var s=[5,10,15,30];put('skip',s[(s.indexOf(skipStep())+1)%s.length])});
 b('x_rate','Default speed: '+(+pref('rate',1)===1?'normal':pref('rate',1)+'×'),I.speed,false,function(){var i=SPEEDS2.indexOf(+pref('rate',1));put('rate',SPEEDS2[(i+1)%SPEEDS2.length])});
 b('x_fit','Picture: '+fitName(),I.aspect,false,function(){var i=FITS.map(function(x){return x[0]}).indexOf(pref('fit','contain'));put('fit',FITS[(i+1)%FITS.length][0])});
 b('x_who','Ask who\'s watching: '+(pref('askWho',true)?'on':'off'),I.child,!!pref('askWho',true),function(){put('askWho',!pref('askWho',true))});
 b('x_still','Still watching? check: '+(pref('still',true)?'on':'off'),I.eye,!!pref('still',true),function(){put('still',!pref('still',true))});
 h+='</div><p>Autoplay plays the next episode by itself when one ends; off shows an Up Next card instead. Skip step is how far ◀ ▶ jump; keep pressing and the jumps grow to 30 s, 1 min, 2 min. Everything here is in the player too: Options (the cog) or ▼ with the bar hidden.</p>';r++;
 h+='<div class="sec">Subtitles</div><div class="btns">';c=0;
 b('x_lang','Language: '+langName(subLang()),I.subs,false,function(){var i=SUBLANGS.map(function(l){return l[0]}).indexOf(subLang());put('subLang',SUBLANGS[(i+1)%SUBLANGS.length][0])});
 b('x_size','Size: '+['Small','Normal','Large','Huge'][pref('subSize',1)],I.cc,false,function(){put('subSize',(pref('subSize',1)+1)%4);applySubStyle()});
 h+='</div><p>'+(subsPossible()?'Online subtitles come from OpenSubtitles'+(osKey()?' with your key':' with the Pi\'s key')+', picked for this file\'s release like the phone app does. ':'Online subtitles need an OpenSubtitles key: in the phone app\'s Settings (it syncs here), or on the Pi. ')+'Subtitle files next to a video in your Drive are offered too. In the player, the Subtitles button has Find online for other releases and languages, plus size and timing.</p>';r++;
 return {html:h,r:r}}

// =====================================================================================================================
// CONTROLS: ◀ ▶ jumps grow while you keep pressing (5 presses → 30 s, 12 → 1 min, 24 → 2 min), like the Fire Stick app
// =====================================================================================================================
var seekBase=seekBy;
seekBy=function(s){var now=Date.now();P.seekN=(now-(P.seekLast||0)<900)?(P.seekN||0)+1:1;P.seekLast=now;var a=Math.abs(s),step=a===10?skipStep():a;if(a===10){if(P.seekN>24)step=120;else if(P.seekN>12)step=60;else if(P.seekN>5)step=30}return seekBase(s<0?-step:step)};

// =====================================================================================================================
// GHOST / HA COMMANDS the new features add (the rest fall through to the original list)
// =====================================================================================================================
var cmdBase=command;
command=function(c){var cmd=(c.cmd||'').toLowerCase().trim(),arg=(c.arg||'').trim(),low=arg.toLowerCase();
 if(cmd==='collections'||cmd==='sets'){if(P.open)closePlayer(true);go('collections');return}
 if(cmd==='actor'||cmd==='person'||cmd==='who'){if(!arg){if(P.open){video.pause();P.row='xray';P.xrow=0;drawP()}return}
  if(P.open){video.pause();var L=xrayList(),best=null,bs=0;L.forEach(function(p){var sc=ZS.names.similarity(arg,p.name);if(sc>bs){bs=sc;best=p}});P.row='xray';openActor(best&&bs>=0.5?best:{name:arg});return}
  showPerson({name:arg},null);return}
 if(cmd==='request'){if(!arg||!tmdbKey())return;ghostSay('Looking up '+arg+'…');tmdb('search/multi','query='+encodeURIComponent(arg)).then(function(j){var x=(j.results||[]).filter(function(y){return y.media_type==='movie'||y.media_type==='tv'})[0];if(!x){ghostSay('TMDB doesn\'t know “'+arg+'”',5000);return}x.media=x.media_type;var st=streamTitle(x,'');if(ownByTmdb(x.media_type,x.id)){ghostSay(st.title+' is already in your library',5000);return}request(st);ghostSay('Requested '+st.title+(st.year?' ('+st.year+')':''),5000)}).catch(function(e){ghostSay('Request failed: '+e.message,5000)});return}
 if(cmd==='trending'||cmd==='top10'||cmd==='top'){if(P.open)closePlayer(true);go('home');return}
 if(!P.open){if(cmd==='autoplay'){put('autoplay',low!=='off');toast('Autoplay '+(autoplayOn()?'on':'off'),1500)}return cmdBase(c)}
 if(cmd==='audio')return audioMenu();
 if(cmd==='episodes')return episodesMenu();
 if(cmd==='options'||cmd==='menu')return optionsMenu();
 if(cmd==='info'||cmd==='stats'){P.stats=!P.stats;return bump()}
 if(cmd==='xray'){video.pause();P.row='xray';P.xrow=0;drawP();return}
 if(cmd==='similar'||cmd==='morelikethis'){video.pause();P.row='xray';P.xrow=(P.x&&P.x.rec&&P.x.rec.length)?1:0;drawP();return}
 if(cmd==='sleep'){if(!arg||low==='off'){P.sleepAt=0;P.sleepEnd=false;toast('Sleep timer off',1500)}else if(/end/.test(low)){P.sleepEnd=true;P.sleepAt=0;toast('Sleep timer: end of this video',2000)}else{var mins=parseInt(low,10)||30;if(/hour/.test(low))mins=(parseFloat(low)||1)*60;P.sleepAt=Date.now()+mins*60000;P.sleepEnd=false;toast('Sleep timer: '+mins+' minutes',2000)}return bump()}
 if(cmd==='aspect'||cmd==='picture'||cmd==='zoom'||cmd==='fit'){var f=/fill|crop/.test(low)?'cover':/zoom/.test(low)?'zoom':/fit|normal|off/.test(low)?'contain':null;if(!f){var i=FITS.map(function(x){return x[0]}).indexOf(pref('fit','contain'));f=FITS[(i+1)%FITS.length][0]}put('fit',f);applyFit();toast('Picture: '+fitName(),1500);return}
 if(cmd==='autoplay'){put('autoplay',low!=='off');toast('Autoplay '+(autoplayOn()?'on':'off'),1500);return}
 if(cmd==='subs'||cmd==='subtitles'){if(low==='off'){subsOff();toast('Subtitles off',1200);return bump()}if(low==='on'||!low)return toggleSubs(),bump();
  var lang=SUBLANGS.filter(function(l){return l[1].toLowerCase()===low||l[0]===low})[0];if(lang){put('subLang',lang[0]);toast('Finding '+lang[1]+' subtitles…',2500);subsSearch(P.t,P.fileId,lang[0]).then(function(list){if(!list.length)throw new Error('none found');return subsLoad(list[0],lang[1])}).then(function(){toast(lang[1]+' subtitles on',1500)}).catch(function(e){toast('Subtitles: '+e.message,3500)});return}
  if(/bigger|larger|big/.test(low)){put('subSize',Math.min(3,pref('subSize',1)+1));applySubStyle();return toast('Subtitles '+['small','normal','large','huge'][pref('subSize',1)],1500)}if(/smaller|small/.test(low)){put('subSize',Math.max(0,pref('subSize',1)-1));applySubStyle();return toast('Subtitles '+['small','normal','large','huge'][pref('subSize',1)],1500)}
  if(/later|earlier|delay/.test(low)){var ms=(parseFloat(low)||0.5)*1000*(/earlier|-/.test(low)?-1:1);P.subDelay=(P.subDelay||0)+ms;applySubDelay();return toast('Subtitles '+(P.subDelay>0?'+':'')+(P.subDelay/1000).toFixed(1)+' s',1500)}
  return toggleSubs(),bump()}
 return cmdBase(c)};

// =====================================================================================================================
// SECOND PASS: the bits the other Zflix apps have that were still missing
// =====================================================================================================================
// -- Who's watching? at start when there is more than one profile (Roku, phone, laptop all ask); a launch straight into a film skips it
function showWho(){var ps=S.sync&&S.sync.profiles||{},ids=Object.keys(ps).filter(function(k){return !ps[k].deleted});if(ids.length<2)return false;S.page='who';var acts={};
 var html='<div class="main"><div class="page who"><h1>Who\'s watching?</h1><div class="btns">'+ids.map(function(id,i){acts['w'+i]=function(){S.pid=id;put('pid',id);build();toast('Watching as '+(ps[id].name||''));go('home')};return '<div class="btn big'+(id===S.pid?' lit':'')+'" data-r="0" data-c="'+i+'" data-a="w'+i+'">'+(ps[id].kids?ico(I.child):'')+esc((ps[id].avatar?ps[id].avatar+' ':'')+(ps[id].name||'Profile'))+'</div>'}).join('')+'</div><p class="sub">Profiles come from the phone app. Settings → "Ask who\'s watching" turns this off.</p></div></div>';
 mount(html,acts,{r:0,c:Math.max(0,ids.indexOf(S.pid)),onBack:function(){go('home')}});return true}
var showRowsBase=showRows;
showRows=function(page){if(page==='home'&&!S.whoAsked){S.whoAsked=true;if(pref('askWho',true)&&!/[?&](play|open|search)=/.test(location.search)&&!P.open&&showWho())return}return showRowsBase(page)};
// -- quality: switch to another copy of the film from inside the player, keeping the place
function qualityMenu(){var t=P.t,fs=(t.files||[]).filter(tvOK);openMenu('Quality',fs.map(function(f){return {l:(f.quality||'Video')+(f.hdr?' HDR':'')+' · '+((f.size||0)/1073741824).toFixed(1)+' GB',v:f.codec||'',sel:f.id===P.fileId,on:function(){if(f.id===P.fileId)return;var pos=video.currentTime*1000,dur=(video.duration||0)*1000;setProgress(P.fileId,t.id,pos,dur,false);setProgress(f.id,t.id,pos,dur,false);toast('Switching to the '+(f.quality||'other')+' copy…',2500);playTitle(t,f.id)}}}),fs.map(function(f){return f.id}).indexOf(P.fileId))}
var optionsBase=optionsMenu;
optionsMenu=function(){optionsBase();var m=P.menu,t=P.t;if(!m)return;var extra=[];
 if(t.type==='movie'&&(t.files||[]).filter(tvOK).length>1)extra.push({l:'Quality',v:(fileInfo(t,P.fileId)||{}).quality||'',icon:I.uhd,on:function(){qualityMenu();return true}});
 if(t.type==='show'&&!inIntro()&&(video.currentTime||0)<420)extra.push({l:'Skip intro (+85 s)',icon:I.flash,on:function(){seekBase(85)}});
 if(extra.length)m.items.splice(2,0,extra[0],extra[1]||null);m.items=m.items.filter(Boolean);drawP()};
// -- loading: facts about the film in with the jokes (the phone and laptop apps do this)
function factsFor(t){var f=[],e=t.type==='show'?findEp(t,P.fileId):null;if(t.year)f.push((t.type==='show'?'First aired ':'Released ')+t.year+(t.year<new Date().getFullYear()-20?'. Older than it looks.':''));if(t.runtime&&t.type==='movie')f.push(Math.round(t.runtime)+' minutes: about '+Math.max(1,Math.round(t.runtime/25))+' cups of tea.');if(t.director)f.push((t.type==='show'?'Created by ':'Directed by ')+t.director+'.');if(t.cast&&t.cast[0])f.push(t.cast[0].name+(t.cast[0].role?' plays '+t.cast[0].role:' is in this')+'.');if(t.cast&&t.cast[1]&&t.cast[1].role)f.push(t.cast[1].name+' is '+t.cast[1].role+'.');if(t.rating)f.push('TMDB gives it '+(+t.rating).toFixed(1)+' out of 10.');if(e&&e.ep.ov)f.push(e.ep.ov.slice(0,140));if(P.x&&P.x.tag)f.push('“'+P.x.tag+'”');return f}
setInterval(function(){if(!P.open||!P.loading||!P.t||Math.random()<0.5)return;var f=factsFor(P.t);if(f.length){P.joke=f[Math.floor(Math.random()*f.length)];drawP()}},5000);
// -- finished at 92 % like the phone app, so the credits don't keep a film in Continue watching
video.addEventListener('timeupdate',function(){if(!P.open||!video.duration||P.doneMarked)return;var d=video.duration,c=video.currentTime;if(c/d>=0.92&&d>600){P.doneMarked=true;setProgress(P.fileId,P.t.id,c*1000,d*1000,true)}});
video.addEventListener('loadedmetadata',function(){P.doneMarked=false;P.nextCard=false});
// -- the up-next card before the end: OK plays it now (bar hidden), BACK hides the card
video.addEventListener('timeupdate',function(){if(!P.open||video.paused||P.nextCard===false&&P.nextDismissed)return;var d=video.duration||0,c=video.currentTime||0;if(d&&d-c<45&&d-c>1&&P.t.type==='show'&&!P.nextDismissed&&!P.nextCard){var e=findEp(P.t,P.fileId);if(e&&e.next){P.nextCard=true;P.next=e.next;drawP()}}});
var drawBase2=drawP;
drawP=function(){drawBase2();if(!P.open||!P.nextCard||P.upNext||P.menu)return;pl.insertAdjacentHTML('beforeend','<div class="next"><span class="k">UP NEXT'+(autoplayOn()?' · PLAYS BY ITSELF':'')+'</span><b>'+esc('S'+P.next.s+':E'+P.next.e+' · '+P.next.title)+'</b>'+(P.ctl||video.paused?'BACK hides this':'OK plays it now · BACK hides this')+'</div>')};
var keyBase3=P.key;
P.key=function(k){
 if(P.nextCard&&!P.upNext&&!P.menu){if(k===KEY.OK&&!P.ctl&&!video.paused){P.nextCard=false;P.nextDismissed=true;playTitle(P.t,P.next.id,true);return}if(inK(k,KEY.BACK)){P.nextCard=false;P.nextDismissed=true;drawP();return}}
 if(!P.menu&&!P.xv&&P.row!=='xray'){
  if(k>=48&&k<=57&&video.duration){video.currentTime=video.duration*(k-48)/10;toast(((k-48)*10)+'%',900);return bump()}       // 0–9 jump to 0–90 %
  if(k===KEY.INFO){P.stats=!P.stats;return bump()}
  if(k===KEY.RED)return seekBase(-60);if(k===KEY.GREEN)return seekBase(60);
 }
 return keyBase3(k)};
video.addEventListener('loadedmetadata',function(){P.nextDismissed=false});
// -- what's new, once per version
setTimeout(function(){if(get('seenVer')!==VERSION&&S.titles&&S.titles.length){put('seenVer',VERSION);ghostSay('Gflix '+VERSION+': pause for the new X-Ray (actors, their films, more like this), Top 10 rows, a cog in the player with subtitles, audio, sleep timer and more. SETS on the rail.',9000)}},6000);
// -- people in search results open their page
var openBase2=openTitle;
openTitle=function(id){var t=S.byId[id];if(t&&t.person)return showPerson({id:t.tmdb,name:t.title,photo:t.photo},null);return openBase2(id)};
function personTitle(x){var id='p:'+x.id;return S.byId[id]||(S.byId[id]={id:id,person:true,type:'person',tmdb:x.id,title:x.name,photo:x.profile_path||'',poster:img(x.profile_path,'w342'),year:'',overview:'',genres:[],cast:[],svc:'Actor'})}
