/*
 * Zflix tile installer for Hisense VIDAA TVs.
 * The TV keeps its list of web apps in websdk/Appinfo.json and lets pages read/write it through HiUtils_createRequest
 * (the method used by the community installers stremio-vidaa-tv, VidaaInstall and vidaa-edge). Adding Zflix to that
 * list gives a real home-screen app that opens full screen with normal remote controls (after the TV restarts).
 * Safety: never writes a list it couldn't read, keeps a copy of the list from before the first change (on the TV and
 * in the error-report channel), only ever adds/replaces/removes the Zflix entry, and reads the list back afterwards.
 */
'use strict';
var ZT=(function(){
 var PATH='websdk/Appinfo.json',MODE=6,ID='zflixtv',NAME='Zflix',BASE='https://ryanhargreaves733-ops.github.io/zflix-tv/';
 function api(){return typeof window.HiUtils_createRequest==='function'}
 function readRaw(){var r=window.HiUtils_createRequest('fileRead',{path:PATH,mode:MODE});if(!r||!r.ret)throw new Error('the TV wouldn\'t show its app list ('+(r&&r.msg||'no answer')+')');return r.msg}
 function parse(raw){var d=JSON.parse(raw);if(!d||!Array.isArray(d.AppInfo))throw new Error('the TV\'s app list looks different from expected');return d}
 function writeRaw(text){var r=window.HiUtils_createRequest('fileWrite',{path:PATH,mode:MODE,writedata:text});if(!r||!r.ret)throw new Error('the TV refused to add the app ('+(r&&r.msg||'no answer')+')')}
 function today(){var d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()}
 function backup(raw){try{if(!localStorage.getItem('zf_appinfo_backup'))localStorage.setItem('zf_appinfo_backup',raw)}catch(e){}
  try{if(window.ZF&&ZF.logTopic)fetch('https://ntfy.sh/'+ZF.logTopic,{method:'POST',body:'appinfo backup '+raw})}catch(e){}}
 function refresh(){var msg={type:'APPMessage',MsgType:'appControl',action:'updateAppState',source:'browser',startAppType:2,param:{event:'AllAppsUpdate',SubModuleName:'AllApps',startFrom:'',appInfo:ID}};
  try{var o=window.omi_platform||window.opera_omi;if(o&&typeof o.sendPlatformMessage==='function'){o.sendPlatformMessage(JSON.stringify(msg));return true}}catch(e){}return false}
 function entry(){return {Id:ID,AppName:NAME,Title:NAME,URL:BASE,StartCommand:BASE,IconURL:BASE+'icon.png',Icon_96:BASE+'icon.png',Image:BASE+'tile.png',Thumb:BASE+'tile.png',
  Type:'Browser',InstallTime:today(),RunTimes:0,StoreType:'custom',PreInstall:false,configUrl:'',configUrlDownload:0,mediaId:0,initialFrom:'',appInfo:{url:BASE,name:NAME}}}
 return {
  available:function(){if(!api())return false;try{parse(readRaw());return true}catch(e){return false}},
  installed:function(){try{return parse(readRaw()).AppInfo.some(function(a){return a&&a.Id===ID})}catch(e){return false}},
  install:function(){var raw=readRaw(),d=parse(raw);backup(raw);var i=-1;d.AppInfo.forEach(function(a,k){if(a&&a.Id===ID)i=k});
   if(i>=0)d.AppInfo[i]=entry();else d.AppInfo.push(entry());writeRaw(JSON.stringify(d));
   var ok=parse(readRaw()).AppInfo.some(function(a){return a&&a.Id===ID});if(!ok)throw new Error('the TV accepted it but the app isn\'t in its list');
   return {apps:d.AppInfo.length,refreshed:refresh()}},
  uninstall:function(){var raw=readRaw(),d=parse(raw);var n=d.AppInfo.length;d.AppInfo=d.AppInfo.filter(function(a){return !(a&&a.Id===ID)});if(d.AppInfo.length===n)return false;writeRaw(JSON.stringify(d));refresh();return true}
 }})();
