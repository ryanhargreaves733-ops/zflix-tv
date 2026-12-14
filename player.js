/*
 * Zflix TV player: plays a Google Drive MP4 in the TV's own video player with no server and no service worker.
 * Google won't accept a sign-in inside a video address, so the app downloads the file itself in pieces (with the
 * sign-in header), mp4box.js re-packages those pieces into streaming segments, and Media Source Extensions hand them
 * to the <video> element. Like the phone app, the film downloads over 4 connections at once (4 MB pieces, put back
 * in order). Only ~2 minutes ahead are kept, because the TV has little memory; already-watched video is dropped.
 * Until there are 8 seconds ready (the start, after a seek, after running dry) the pieces are 1 MB, so the picture
 * starts as soon as the first second arrives instead of waiting for four whole 4 MB pieces.
 */
'use strict';
function ZPlayer(video,fileId,opts){
 var self=this,CHUNK=4*1048576,SMALL=1048576,CONN=4,AHEAD=120,BEHIND=30,API='https://www.googleapis.com/drive/v3/files/'+fileId+'?alt=media&supportsAllDrives=true';
 var ms=new MediaSource(),mp4=MP4Box.createFile(),size=0,next=0,stopped=false,ready=false,done=false,sbs=[],url=URL.createObjectURL(ms);
 var gen=0,q=0,fl={},nfl=0,got={},jumpTo=null,skipSeek=false;
 function abortAll(){for(var k in fl){try{fl[k].abort()}catch(e){}}fl={};nfl=0}
 self.stop=function(){stopped=true;abortAll();try{mp4.stop()}catch(e){}video.removeEventListener('seeking',onSeek);video.removeEventListener('timeupdate',pump);try{URL.revokeObjectURL(url)}catch(e){}};
 function fail(msg){if(stopped)return;opts.report('player: '+msg);self.stop();opts.onError(msg)}
 // ---- download: up to 4 pieces at once, handed to mp4box strictly in file order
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
   if(jumpTo!=null){var j=jumpTo;jumpTo=null;if(j<from||j>n){reset(j);break}}   // start of the film isn't where we are reading
   if(n!==exp){reset(n);break}                                                  // mp4box wants another part of the file (e.g. the index at the end)
   next=n}
  if(size&&next>=size){if(!done){done=true;try{mp4.flush()}catch(e){}}return}
  while(nfl<CONN&&(!size||q<size)&&q-next<CONN*CHUNK&&!(ready&&ahead()>AHEAD)){var c=ahead()<8?SMALL:CHUNK,a=q,b=size?Math.min(size,a+c)-1:a+c-1;q=b+1;piece(a,b,gen,0)}}
 // ---- segments into the video's buffers
 function feed(sb){if(sb.updating||!sb.queue.length||ms.readyState!=='open')return;
  var t=video.currentTime;if(sb.buffered.length&&sb.buffered.start(0)<t-BEHIND-10){try{sb.remove(0,t-BEHIND);return}catch(e){}}
  var seg=sb.queue.shift();try{sb.appendBuffer(seg.buf)}catch(e){if(e.name==='QuotaExceededError'){sb.queue.unshift(seg);try{sb.remove(0,Math.max(0,t-5))}catch(x){}}else fail('append: '+e.message)}}
 function allDone(){if(done&&ms.readyState==='open'&&sbs.every(function(sb){return sb.last&&!sb.queue.length&&!sb.updating}))try{ms.endOfStream()}catch(e){}}
 mp4.onError=function(e){fail('not an MP4 this TV can play ('+e+')')};
 mp4.onReady=function(info){
  var tracks=[];info.tracks.forEach(function(tr){var kind=tr.video?'video':tr.audio?'audio':'';if(!kind||tracks.some(function(x){return x.kind===kind}))return;tracks.push({kind:kind,tr:tr})});
  if(!tracks.some(function(x){return x.kind==='video'}))return fail('no video track');
  ms.duration=info.duration/info.timescale;
  for(var i=0;i<tracks.length;i++){var mime=tracks[i].kind+'/mp4; codecs="'+tracks[i].tr.codec+'"';
   if(!MediaSource.isTypeSupported(mime)){if(tracks[i].kind==='audio'){opts.report('audio not supported: '+mime+' (playing without sound)');tracks.splice(i--,1);continue}return fail('this TV can\'t decode '+mime)}
   var sb=ms.addSourceBuffer(mime);sb.queue=[];sb.last=false;sb.addEventListener('updateend',(function(s){return function(){feed(s);allDone()}})(sb));sbs.push(sb);
   mp4.setSegmentOptions(tracks[i].tr.id,sb,{nbSamples:tracks[i].kind==='video'?120:300})}
  mp4.initializeSegmentation().forEach(function(seg){seg.user.queue.push({buf:seg.buffer});feed(seg.user)});
  ready=true;opts.report('mp4 ready '+fileId+' '+tracks.map(function(x){return x.tr.codec}).join(',')+' '+Math.round(ms.duration)+'s');
  // always read from where the film (or the resume point) really starts: files with their index at the end leave us there
  var st=opts.start>0?opts.start:0,sk=mp4.seek(st,true);jumpTo=sk.offset;mp4.start();
  if(st>0){skipSeek=true;video.currentTime=st}};
 mp4.onSegment=function(id,sb,buf,sampleNum,last){sb.queue.push({buf:buf});if(last)sb.last=true;try{mp4.releaseUsedSamples(id,sampleNum)}catch(e){}feed(sb)};
 // ---- seeking: jump the download to the right place in the file
 function onSeek(){if(!ready||stopped)return;if(skipSeek){skipSeek=false;return}var t=video.currentTime,b=video.buffered;for(var i=0;i<b.length;i++)if(b.start(i)<=t&&b.end(i)>t+2)return;
  var s=mp4.seek(t,true);sbs.forEach(function(sb){sb.queue=[]});reset(s.offset);mp4.start();pump()}
 video.addEventListener('seeking',onSeek);video.addEventListener('timeupdate',pump);
 ms.addEventListener('sourceopen',function(){
  (function meta(tries){opts.drive('https://www.googleapis.com/drive/v3/files/'+fileId+'?fields=size,mimeType&supportsAllDrives=true').then(function(r){return r.json()}).then(function(j){
   if(j.error){if((j.error.code===403||j.error.code===429)&&/rate|quota/i.test(j.error.message||'')&&tries<6)return setTimeout(function(){meta(tries+1)},3000*(tries+1));throw new Error(j.error.message||'Drive error')}
   size=+j.size||0;pump()}).catch(function(e){fail(e.message)})})(0)});
 video.src=url;
}
