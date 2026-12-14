/*
 * Gflix players. Two ways to get a Google Drive film into the TV's <video>:
 *
 *  1. GRelay (when Gflix is served from the Pi): the TV's own player gets a plain address on the Pi,
 *     /drive/<fileId>?s=<session>, and the Pi fetches the film from Drive with the TV's sign-in (handed over with
 *     POST /api/token), over 4 connections with 4 MB blocks and a big read-ahead cache. The TV just plays an MP4 the
 *     normal way: no re-packaging, no Media Source buffers, the least memory and work for the TV. Seeking is a Range
 *     request. Only the sign-in is renewed here (and handed over again) before Google's hour is up.
 *
 *  2. ZPlayer (no server, e.g. GitHub Pages): Google refuses a sign-in inside a video address, so the app downloads the
 *     file itself in pieces, mp4box.js re-packages them into streaming segments and Media Source Extensions hand them
 *     to the <video>. 6 connections, up to 10 x 4 MB pieces requested ahead, in file order; 1 MB pieces until 8 s are
 *     ready so the picture starts fast. Up to 4 minutes ahead is kept (Ryan, 2026-12-14: TV-only playback has to
 *     hold up without the Pi); if the TV says its buffer is full, it keeps a little under that from then on.
 *     Watched video is dropped, because the TV has little memory.
 */
'use strict';
function GRelay(video,fileId,opts){
 var self=this,stopped=false,base=opts.base||'';
 self.stop=function(){stopped=true;clearInterval(tok)};
 self.kind='relay';
 var url=base+'/drive/'+encodeURIComponent(fileId)+'?s='+encodeURIComponent(opts.session);
 // hand the current sign-in to the Pi first, then point the player at it
 opts.handToken().then(function(){if(stopped)return;video.src=url;if(opts.start>0){var once=function(){video.removeEventListener('loadedmetadata',once);try{video.currentTime=opts.start}catch(e){}};video.addEventListener('loadedmetadata',once)}
  video.load();video.play().catch(function(){})}).catch(function(e){if(!stopped)opts.onError(e.message)});
 var tok=setInterval(function(){if(!stopped)opts.handToken().catch(function(e){opts.report('token hand-over: '+e.message)})},20*60000);
}
function ZPlayer(video,fileId,opts){
 var self=this,CHUNK=4*1048576,SMALL=1048576,CONN=6,WINDOW=10,AHEAD=240,BEHIND=20,API='https://www.googleapis.com/drive/v3/files/'+fileId+'?alt=media&supportsAllDrives=true';
 var ms=new MediaSource(),mp4=MP4Box.createFile(),size=0,next=0,stopped=false,ready=false,done=false,sbs=[],url=URL.createObjectURL(ms);
 var gen=0,q=0,fl={},nfl=0,got={},jumpTo=null,skipSeek=false;
 self.kind='mse';
 function abortAll(){for(var k in fl){try{fl[k].abort()}catch(e){}}fl={};nfl=0}
 self.stop=function(){stopped=true;abortAll();try{mp4.stop()}catch(e){}video.removeEventListener('seeking',onSeek);video.removeEventListener('timeupdate',pump);try{URL.revokeObjectURL(url)}catch(e){}};
 function fail(msg){if(stopped)return;opts.report('player: '+msg);self.stop();opts.onError(msg)}
 function ahead(){if(!ready)return 0;var t=video.currentTime,b=video.buffered;for(var i=0;i<b.length;i++)if(b.start(i)<=t+0.5&&b.end(i)>=t)return b.end(i)-t;return 0}
 function reset(pos){gen++;abortAll();got={};next=q=pos;done=false}
 function piece(from,to,g,tries){var ctl=new AbortController();fl[from]=ctl;nfl++;
  opts.drive(API,{headers:{Range:'bytes='+from+'-'+to},signal:ctl.signal}).then(function(r){
   if(r.status===403||r.status===429||r.status>=500)throw new Error('Drive busy '+r.status);if(r.status!==206&&r.status!==200)throw new Error('Drive said '+r.status);return r.arrayBuffer()}).then(function(buf){
   if(g!==gen||stopped)return;delete fl[from];nfl--;got[from]=buf;pump()}).catch(function(e){
   if(g!==gen||stopped||e.name==='AbortError')return;delete fl[from];nfl--;opts.report('fetch '+from+' try '+(tries+1)+': '+e.message);
   if(tries>=12)return fail('Drive stopped sending the film ('+e.message+')');
   setTimeout(function(){if(g===gen&&!stopped){piece(from,to,g,tries+1)}},Math.min(8000,700*(tries+1)))})}
 function pump(){
  if(stopped)return;
  while(got[next]){var from=next,buf=got[next];delete got[next];buf.fileStart=from;var exp=from+buf.byteLength,n=mp4.appendBuffer(buf);if(stopped)return;
   if(n==null||n<=from)n=exp;
   if(jumpTo!=null){var j=jumpTo;jumpTo=null;if(j<from||j>n){reset(j);break}}
   if(n!==exp){reset(n);break}
   next=n}
  if(size&&next>=size){if(!done){done=true;try{mp4.flush()}catch(e){}}return}
  while(nfl<CONN&&(!size||q<size)&&q-next<WINDOW*CHUNK&&!(ready&&ahead()>AHEAD)){var c=ahead()<8?SMALL:CHUNK,a=q,b=size?Math.min(size,a+c)-1:a+c-1;q=b+1;piece(a,b,gen,0)}}
 function feed(sb){if(sb.updating||!sb.queue.length||ms.readyState!=='open')return;
  var t=video.currentTime;if(sb.buffered.length&&sb.buffered.start(0)<t-BEHIND-10){try{sb.remove(0,t-BEHIND);return}catch(e){}}
  var seg=sb.queue.shift();try{sb.appendBuffer(seg.buf)}catch(e){if(e.name==='QuotaExceededError'){sb.queue.unshift(seg);var held=ahead();if(held>30&&held-10<AHEAD){AHEAD=Math.round(held-10);opts.report('TV buffer full at '+Math.round(held)+'s ahead: keeping '+AHEAD+'s')}try{sb.remove(0,Math.max(0,t-5))}catch(x){}}else fail('append: '+e.message)}}
 function allDone(){if(done&&ms.readyState==='open'&&sbs.every(function(sb){return sb.last&&!sb.queue.length&&!sb.updating}))try{ms.endOfStream()}catch(e){}}
 mp4.onError=function(e){fail('not an MP4 this TV can play ('+e+')')};
 mp4.onReady=function(info){
  var tracks=[];info.tracks.forEach(function(tr){var kind=tr.video?'video':tr.audio?'audio':'';if(!kind||tracks.some(function(x){return x.kind===kind}))return;tracks.push({kind:kind,tr:tr})});
  if(!tracks.some(function(x){return x.kind==='video'}))return fail('no video track');
  ms.duration=info.duration/info.timescale;
  for(var i=0;i<tracks.length;i++){var mime=tracks[i].kind+'/mp4; codecs="'+tracks[i].tr.codec+'"';
   if(!MediaSource.isTypeSupported(mime)){if(tracks[i].kind==='audio'){opts.report('audio not supported: '+mime+' (playing without sound)');tracks.splice(i--,1);continue}return fail('this TV can\'t decode '+mime)}
   var sb=ms.addSourceBuffer(mime);sb.queue=[];sb.last=false;sb.addEventListener('updateend',(function(s){return function(){feed(s);allDone()}})(sb));sbs.push(sb);
   mp4.setSegmentOptions(tracks[i].tr.id,sb,{nbSamples:tracks[i].kind==='video'?96:240})}
  mp4.initializeSegmentation().forEach(function(seg){seg.user.queue.push({buf:seg.buffer});feed(seg.user)});
  ready=true;opts.report('mp4 ready '+fileId+' '+tracks.map(function(x){return x.tr.codec}).join(',')+' '+Math.round(ms.duration)+'s');
  var st=opts.start>0?opts.start:0,sk=mp4.seek(st,true);jumpTo=sk.offset;mp4.start();
  if(st>0){skipSeek=true;video.currentTime=st}};
 mp4.onSegment=function(id,sb,buf,sampleNum,last){sb.queue.push({buf:buf});if(last)sb.last=true;try{mp4.releaseUsedSamples(id,sampleNum)}catch(e){}feed(sb)};
 function onSeek(){if(!ready||stopped)return;if(skipSeek){skipSeek=false;return}var t=video.currentTime,b=video.buffered;for(var i=0;i<b.length;i++)if(b.start(i)<=t&&b.end(i)>t+2)return;
  var s=mp4.seek(t,true);sbs.forEach(function(sb){sb.queue=[]});reset(s.offset);mp4.start();pump()}
 video.addEventListener('seeking',onSeek);video.addEventListener('timeupdate',pump);
 ms.addEventListener('sourceopen',function(){
  (function meta(tries){opts.drive('https://www.googleapis.com/drive/v3/files/'+fileId+'?fields=size,mimeType&supportsAllDrives=true').then(function(r){return r.json()}).then(function(j){
   if(j.error){if((j.error.code===403||j.error.code===429)&&/rate|quota/i.test(j.error.message||'')&&tries<6)return setTimeout(function(){meta(tries+1)},3000*(tries+1));throw new Error(j.error.message||'Drive error')}
   size=+j.size||0;pump()}).catch(function(e){fail(e.message)})})(0)});
 video.src=url;
}
