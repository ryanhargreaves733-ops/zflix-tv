/*
 * Zflix TV player: plays a Google Drive MP4 in the TV's own video player with no server and no service worker.
 * Google won't accept a sign-in inside a video address, so the app downloads the file itself in pieces (with the
 * sign-in header), mp4box.js re-packages those pieces into streaming segments, and Media Source Extensions hand them
 * to the <video> element. Only ~2 minutes ahead are fetched; already-watched video is dropped to save the TV's memory.
 */
'use strict';
function ZPlayer(video,fileId,opts){
 var self=this,CHUNK=4*1048576,AHEAD=120,BEHIND=30;
 var ms=new MediaSource(),mp4=MP4Box.createFile(),size=0,next=0,ctl=null,busy=false,stopped=false,ready=false,done=false,sbs=[],url=URL.createObjectURL(ms);
 self.stop=function(){stopped=true;try{if(ctl)ctl.abort()}catch(e){}try{mp4.stop()}catch(e){}video.removeEventListener('seeking',onSeek);video.removeEventListener('timeupdate',pump);try{URL.revokeObjectURL(url)}catch(e){}};
 function fail(msg){if(stopped)return;opts.report('player: '+msg);self.stop();opts.onError(msg)}
 // ---- download, one piece at a time, only as far ahead as needed
 function ahead(){if(!ready)return 0;var t=video.currentTime,b=video.buffered;for(var i=0;i<b.length;i++)if(b.start(i)<=t+0.5&&b.end(i)>=t)return b.end(i)-t;return 0}
 function pump(){
  if(stopped||busy||done)return;if(size&&next>=size){done=true;mp4.flush();return}
  if(ready&&ahead()>AHEAD)return;
  var from=next,to=Math.min(size?size-1:from+CHUNK-1,from+CHUNK-1);busy=true;ctl=new AbortController();
  opts.drive('https://www.googleapis.com/drive/v3/files/'+fileId+'?alt=media&supportsAllDrives=true',{headers:{Range:'bytes='+from+'-'+to},signal:ctl.signal}).then(function(r){
   if(r.status===403||r.status===429){var e=new Error('Drive busy '+r.status);e.retry=true;throw e}if(r.status!==206&&r.status!==200)throw new Error('Drive said '+r.status);return r.arrayBuffer()}).then(function(buf){
   busy=false;if(stopped||from!==next)return pump();      // a seek moved us on while this piece was downloading
   buf.fileStart=from;next=mp4.appendBuffer(buf);if(next==null||next<=from)next=from+buf.byteLength;pump()}).catch(function(e){busy=false;if(stopped||e.name==='AbortError')return pump();
   opts.report('fetch '+from+': '+e.message);setTimeout(pump,3000)})}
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
  if(opts.start>0){video.currentTime=opts.start}else mp4.start();
  pump()};
 mp4.onSegment=function(id,sb,buf,sampleNum,last){sb.queue.push({buf:buf});if(last)sb.last=true;try{mp4.releaseUsedSamples(id,sampleNum)}catch(e){}feed(sb)};
 // ---- seeking: jump the download to the right place in the file
 function onSeek(){if(!ready||stopped)return;var t=video.currentTime,b=video.buffered;for(var i=0;i<b.length;i++)if(b.start(i)<=t&&b.end(i)>t+2)return;
  var s=mp4.seek(t,true);sbs.forEach(function(sb){sb.queue=[]});done=false;next=s.offset;try{if(ctl)ctl.abort()}catch(e){}mp4.start();pump()}
 video.addEventListener('seeking',onSeek);video.addEventListener('timeupdate',pump);
 ms.addEventListener('sourceopen',function(){
  (function meta(tries){opts.drive('https://www.googleapis.com/drive/v3/files/'+fileId+'?fields=size,mimeType&supportsAllDrives=true').then(function(r){return r.json()}).then(function(j){
   if(j.error){if((j.error.code===403||j.error.code===429)&&/rate|quota/i.test(j.error.message||'')&&tries<6)return setTimeout(function(){meta(tries+1)},3000*(tries+1));throw new Error(j.error.message||'Drive error')}
   size=+j.size||0;pump()}).catch(function(e){fail(e.message)})})(0)});
 video.src=url;
}
