/*
 * Zflix TV service worker: lets the TV's own video player stream a Google Drive file.
 * Google refuses a sign-in inside a video address, and a <video> element can't add a sign-in header itself.
 * So the player asks for v/<fileId>; this worker fetches that file from Drive with the Authorization header,
 * passing the player's Range through so seeking works. Drive hides its Content-Range header from web pages,
 * so the worker rebuilds it from the requested range and the file's size. Nothing passes through any server.
 */
'use strict';
var API='https://www.googleapis.com/drive/v3/files/',TOK=null,INFO={};
self.addEventListener('install',function(){self.skipWaiting()});
self.addEventListener('activate',function(e){e.waitUntil(self.clients.claim())});
self.addEventListener('message',function(e){if(e.data&&e.data.t)TOK=e.data.t});

// ask the page for a (fresh) Google access token
function askToken(cid,force){
 if(TOK&&!force)return Promise.resolve(TOK);
 return (cid?self.clients.get(cid):Promise.resolve(null)).then(function(c){return c||self.clients.matchAll({type:'window'}).then(function(l){return l[0]})}).then(function(c){
  if(!c)throw new Error('Zflix is not open');
  return new Promise(function(res,rej){var ch=new MessageChannel(),to=setTimeout(function(){rej(new Error('No sign-in from the app'))},20000);
   ch.port1.onmessage=function(e){clearTimeout(to);if(e.data&&e.data.t){TOK=e.data.t;res(TOK)}else rej(new Error(e.data&&e.data.err||'No sign-in'))};
   c.postMessage({type:'zf-token',force:!!force},[ch.port2])})})}

function authed(url,cid,headers){
 function go(t){var h={Authorization:'Bearer '+t};for(var k in headers)h[k]=headers[k];return fetch(url,{headers:h})}
 return askToken(cid,false).then(go).then(function(r){if(r.status!==401)return r;return askToken(cid,true).then(go)})}

function info(id,cid){
 if(INFO[id])return Promise.resolve(INFO[id]);
 return authed(API+id+'?fields=size,mimeType&supportsAllDrives=true',cid,{}).then(function(r){if(!r.ok)return {err:r.status};return r.json().then(function(j){INFO[id]={size:+j.size||0,mime:j.mimeType||'video/mp4'};return INFO[id]})})}

function small(status,text,extra){var h={'Content-Type':'text/plain'};for(var k in extra||{})h[k]=extra[k];return new Response(text,{status:status,headers:h})}

function log(cid,msg){(cid?self.clients.get(cid):Promise.resolve(null)).then(function(c){return c||self.clients.matchAll({type:'window'}).then(function(l){return l[0]})}).then(function(c){if(c)c.postMessage({type:'zf-log',msg:msg})}).catch(function(){})}
function stream(id,req,cid){log(cid,'fetch '+id+' range='+(req.headers.get('range')||'none'));
 var range=req.headers.get('range'),m=range&&/bytes=(\d+)-(\d*)/.exec(range),start=m?+m[1]:0,end=m&&m[2]?+m[2]:-1;
 return info(id,cid).then(function(fi){
  if(fi.err){log(cid,'info error '+fi.err+' for '+id);return small(fi.err,'Drive said '+fi.err)}
  var size=fi.size;if(m&&size&&start>=size)return small(416,'',{'Content-Range':'bytes */'+size});
  var last=size?(end>=0?Math.min(end,size-1):size-1):-1;
  return authed(API+id+'?alt=media&supportsAllDrives=true',cid,m?{Range:'bytes='+start+'-'+(end>=0?end:'')}:{}).then(function(r){
   log(cid,'drive '+r.status+' for '+id+' size='+fi.size+' mime='+fi.mime);if(r.status!==200&&r.status!==206)return small(r.status,'Drive said '+r.status);
   var h={'Content-Type':fi.mime,'Accept-Ranges':'bytes','Cache-Control':'no-store'};
   if(r.status===206&&size){h['Content-Range']='bytes '+start+'-'+last+'/'+size;h['Content-Length']=String(last-start+1);return new Response(r.body,{status:206,headers:h})}
   if(size)h['Content-Length']=String(size);
   return new Response(r.body,{status:200,headers:h})})
 }).catch(function(e){log(cid,'sw error '+e.message);return small(502,'Zflix: '+e.message)})}

self.addEventListener('fetch',function(e){
 var u=new URL(e.request.url);if(u.origin!==self.location.origin)return;
 var m=/\/v\/([A-Za-z0-9_-]{10,200})$/.exec(u.pathname);if(!m)return;
 e.respondWith(stream(m[1],e.request,e.clientId||e.resultingClientId))});
