/*
 * Zflix TV library scanner: the TV builds its own library from the Movies and TV folders it can see in Google Drive
 * (your own or shared with you), so it works with no phone or Fire Stick. A JavaScript port of the phone app's
 * Names.java (file-name parsing), Scanner.java (folders -> movies/shows) and Tmdb.java (matching + details).
 * Result has the same shape as the library the phone app saves: {library:{movies,shows}, matches, meta}.
 */
'use strict';
var ZS=(function(){
// ------------------------------------------------------------------ Names (port of Names.java)
var VIDEO_EXT=['mp4','mkv','m4v','mov','avi','webm','ts','m2ts','mts','mpg','mpeg','wmv','flv','ogv','ogm','3gp','vob','divx','asf','rm','rmvb','f4v'];
var SUB_EXT=['srt','ass','ssa','vtt','sub','ttml','dfxp','smi'],IMAGE_EXT=['jpg','jpeg','png','webp'];
var TAGS_SRC="(?<![A-Za-z0-9])(2160p|4k|uhd|1440p|1080p|1080i|720p|576p|480p|hdr10\\+?|hdr|dv|dovi|dolby[ .]?vision|hevc|x265|h[ .]?265|x264|h[ .]?264|av1|xvid|divx|web[ .-]?dl|web[ .-]?rip|webrip|bluray|blu[ .-]?ray|bdrip|brrip|bd|remux|hdtv|pdtv|dvdrip|dvdscr|dvd|r5|cam|ts|telesync|hdcam|hdrip|proper|repack|rerip|internal|limited|multi|dual[ .]?audio|dubbed|subbed|aac(?:[ .]?\\d(?:\\.\\d)?)?|ac3|eac3|e-ac-3|dd[p+]?[ .]?\\d(?:\\.\\d)?|dts(?:[ .-]?hd)?(?:[ .-]?ma)?|truehd|atmos|flac|opus|mp3|10[ .-]?bit|8[ .-]?bit|hi10p|yify|yts(?:[ .]?[a-z]{2,3})?|rarbg|amzn|nf|dsnp|hmax|atvp|pcok|hulu|max|ita|eng|french|german|spanish|hindi|nordic|cz|sk|pl|ru|jpn|kor|1cd|2cd|3d|hsbs|sbs|imax|criterion|open[ .]?matte)(?![A-Za-z0-9])";
var EDITION_SRC="(?<![A-Za-z0-9])(extended(?:[ .]?(?:cut|edition))?|unrated|uncut|director'?s?[ .]?cut|final[ .]?cut|theatrical(?:[ .]?cut)?|ultimate[ .]?(?:cut|edition)|special[ .]?edition|remastered|imax(?:[ .]?enhanced)?|redux|anniversary[ .]?edition|collector'?s?[ .]?edition|criterion|restored|despecialized)(?![A-Za-z0-9])";
var TAGS=new RegExp(TAGS_SRC,'i'),TAGS0=new RegExp('^'+TAGS_SRC,'i'),EDITION=new RegExp(EDITION_SRC,'i'),EDITION0=new RegExp('^'+EDITION_SRC,'i');
var GROUP_SUFFIX=/-[A-Za-z0-9]{2,20}$/,BRACKETS=/\[[^\]]*\]|\{[^}]*\}/g;
var SEASON_FOLDER=/^(?:season|series|staffel|saison|temporada|stagione|s)[ ._-]*(\d{1,3})(?:[ ._-]+.*)?$/i,SPECIALS_FOLDER=/^(specials?|extras?|bonus|season[ ._-]*0+)$/i;
var EXTRAS_FOLDER=/^(behind[ ._-]?the[ ._-]?scenes|deleted[ ._-]?scenes|featurettes?|interviews?|scenes|shorts|trailers?|others?|extras?|bonus|samples?|subs?|subtitles|proof|screens?|screenshots|artwork|fanart|covers?|nfo|metadata|featurette|promos?|bts|outtakes|making[ ._-]?of|clips?)$/i;
var SXXEYY=/(?<![A-Za-z0-9])S(\d{1,2})[ ._-]*E(\d{1,3})((?:[ ._-]*(?:E|-E?)\d{1,3})*)(?![0-9])/i;
var NXNN=/(?<![\dA-Za-z])(\d{1,2})x(\d{2,3})(?:[ ._-]*(?:x|-)(\d{2,3}))?(?![0-9])/;
var WORDY=/(?:season|series)[ ._]*(\d{1,2})[ ._-]*(?:episode|ep)[ ._]*(\d{1,3})/i;
var EP_ONLY=/(?<![A-Za-z0-9])(?:episode|ep?)[ ._]*(\d{1,4})(?![0-9])/i;
var DASH_NUM=/^(?:.*?)[ ._]-[ ._]*(\d{1,3})(?:v\d)?(?:[ ._]-[ ._]*|[ ._]*\(|[ ._]*\[|[ ._]|$)/;
var DATED=/(?<!\d)((?:19|20)\d{2})[ ._-](\d{2})[ ._-](\d{2})(?!\d)/;
var PART=/(?<![A-Za-z0-9])(?:cd|disc|disk|part|pt)[ ._-]?(\d{1,2})(?![0-9])/i;
var EXTRA_WORDS='sample samples screens screenshots screenshot proof proofs subs subtitles extras extra bonus featurettes featurette trailers trailer artwork covers cover nfo other others bts promo promos clips deleted scenes interviews interview shorts outtakes making of behind the and'.split(' ');
function dots(s){return (s.match(/\./g)||[]).length}
function ext(n){var i=n.lastIndexOf('.');return i<0||i===n.length-1?'':n.slice(i+1).toLowerCase()}
function stem(n){var i=n.lastIndexOf('.');return i<=0?n:n.slice(0,i)}
function isVideo(n,mime){var e=ext(n);if(VIDEO_EXT.indexOf(e)>=0)return true;return !!mime&&mime.indexOf('video/')===0&&SUB_EXT.indexOf(e)<0&&IMAGE_EXT.indexOf(e)<0&&e!=='nfo'&&e!=='txt'}
function isSample(n,size){return /(^|[^a-z])sample([^a-z]|$)/.test(n.toLowerCase())&&size<400*1048576}
function isExtrasFolder(f){f=f.trim();if(EXTRAS_FOLDER.test(f))return true;var t=f.toLowerCase().split(/[^a-z]+/).filter(Boolean);if(!t.length)return false;for(var i=0;i<t.length;i++)if(EXTRA_WORDS.indexOf(t[i])<0)return false;return true}
function seasonFolder(f){f=f.trim();if(SPECIALS_FOLDER.test(f))return 0;var m=SEASON_FOLDER.exec(f);return m?+m[1]:-1}
function words(s){s=s.replace(/[\[({]((?:19|20)\d{2})[\])}]/g,' ($1) ');return s.replace(BRACKETS,' ').replace(/[._]/g,' ').replace(/\s+/g,' ').trim()}
function titleCase(s){var b='',up=true;for(var i=0;i<s.length;i++){var c=s[i];b+=up?c.toUpperCase():c;up=c===' '||c==='-'||c==='('}return b}
function tidy(s){s=s.replace(/^[\s\-–—:]+|[\s\-–—:(\[,]+$/g,'').replace(/\s+/g,' ').trim();if(s.length>1&&s===s.toLowerCase())s=titleCase(s);return s}
function normalize(s){var n=s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();n=n.replace(/&/g,' and ').replace(/'/g,'').replace(/[^a-z0-9]+/g,' ').trim();if(n.indexOf('the ')===0)n=n.slice(4);if(n.indexOf('a ')===0)n=n.slice(2);if(n.indexOf('an ')===0)n=n.slice(3);return n.replace(/\s+/g,' ').trim()}
function similarity(a,b){var x=normalize(a),y=normalize(b);if(x===y)return 1;if(!x||!y)return 0;var sa={},sb={},na=0,nb=0,inter=0;x.split(' ').forEach(function(t){if(!sa[t]){sa[t]=1;na++}});y.split(' ').forEach(function(t){if(!sb[t]){sb[t]=1;nb++}});for(var t in sa)if(sb[t])inter++;var j=inter/(na+nb-inter);if(x.indexOf(y)===0||y.indexOf(x)===0)j=Math.max(j,0.85);return j}
function quality(w){var l=w.toLowerCase();if(/(?<![a-z0-9])(2160p|4k|uhd)(?![a-z0-9])/.test(l))return '4K';if(/(?<![a-z0-9])(1440p)(?![a-z0-9])/.test(l))return '1440p';if(/(?<![a-z0-9])(1080[pi])(?![a-z0-9])/.test(l))return '1080p';if(/(?<![a-z0-9])(720p)(?![a-z0-9])/.test(l))return '720p';if(/(?<![a-z0-9])(576p|480p|dvdrip|dvd)(?![a-z0-9])/.test(l))return 'SD';return ''}
function qualityFromSize(w,h){if(w>=3000||h>=1600)return '4K';if(w>=2400||h>=1300)return '1440p';if(w>=1700||h>=1000)return '1080p';if(w>=1200||h>=700)return '720p';if(w>0)return 'SD';return ''}
function key(title,year){return normalize(title)+'|'+(year>0?year:'')}
function movie(raw){
 var m={title:'',year:0,edition:'',quality:'',hdr:false,codec:'',source:'',part:0};
 var s=stem(raw),rawWords=s.replace(/[._]/g,' '),release=TAGS.test(rawWords)||dots(s)>=3,w=words(s);if(release)w=w.trim().replace(GROUP_SUFFIX,'').trim();
 var pm=PART.exec(w);if(pm)m.part=+pm[1];
 var em=EDITION.exec(w);if(em)m.edition=tidy(em[1].replace(/\./g,' '));
 m.quality=quality(rawWords);m.hdr=/(?<![a-z0-9])(hdr10\+?|hdr|dv|dovi|dolby[ .]?vision)(?![a-z0-9])/i.test(rawWords);
 var cm=/(?<![a-z0-9])(hevc|x265|h[ .]?265|x264|h[ .]?264|av1|xvid)(?![a-z0-9])/i.exec(rawWords);if(cm)m.codec=cm[1].toUpperCase().replace(/[ .]/g,'');
 var sm=/(?<![a-z0-9])(remux|bluray|blu[ .-]?ray|bdrip|brrip|web[ .-]?dl|webrip|web[ .-]?rip|hdtv|dvdrip|dvd|cam|telesync|hdcam)(?![a-z0-9])/i.exec(rawWords);if(sm)m.source=sm[1].toUpperCase().replace(/[ .-]/g,'');
 var cut=-1,years=[],re=/(?<![\dA-Za-z])((?:19|20)\d{2})(?![\dA-Za-z])/g,ym;while((ym=re.exec(w)))years.push([ym.index,ym.index+ym[0].length,+ym[1]]);
 for(var i=years.length-1;i>=0;i--){var y=years[i];if(y[0]===0&&years.length>1)continue;var after=w.slice(y[1]).trim();
  var ok=!after||after[0]===')'||after[0]===']'||TAGS0.test(after)||EDITION0.test(after)||after[0]==='-'||after[0]==='('||y[0]>0&&w[y[0]-1]==='(';
  if(ok||i===years.length-1&&y[0]>0){m.year=y[2];cut=y[0];break}}
 var title=cut>=0?w.slice(0,cut):w,tm=TAGS.exec(title);if(tm)title=title.slice(0,tm.index);
 var tem=EDITION.exec(title);if(tem&&tem.index>0)title=title.slice(0,tem.index);
 var tpm=PART.exec(title);if(tpm&&tpm.index>0)title=title.slice(0,tpm.index);
 title=title.replace(/\([^)]*$/,'').replace(/\(\s*\)/g,'');m.title=tidy(title);if(!m.title)m.title=tidy(w);return m}
function stripTags(w){var tm=TAGS.exec(w);if(tm)w=w.slice(0,tm.index);w=w.replace(/\([^)]*\)/g,' ');return w.replace(/\s+/g,' ').trim()}
function split(e,w,start,end){var before=w.slice(0,start),after=w.slice(end);var sm=movie(before?before+'.mkv':'');e.show=tidy(stripTags(before));if(!e.show&&sm.title)e.show=sm.title;
 var rest=stripTags(after).replace(/^[ ._-]+/,'');rest=rest.trim().replace(GROUP_SUFFIX,'');e.title=tidy(rest);if(/^(episode|ep)\s*\d*$/i.test(e.title))e.title=''}
function episode(raw){
 var e={season:-1,episode:-1,episodeEnd:-1,show:'',title:'',date:''},w=words(stem(raw)),m;
 if((m=SXXEYY.exec(w))){e.season=+m[1];e.episode=+m[2];var more=m[3];if(more){var nums=more.match(/\d{1,3}/g)||[],last=nums.length?+nums[nums.length-1]:-1;if(last>e.episode)e.episodeEnd=last}split(e,w,m.index,m.index+m[0].length);return e}
 if((m=NXNN.exec(w))){e.season=+m[1];e.episode=+m[2];if(m[3]&&+m[3]>e.episode)e.episodeEnd=+m[3];split(e,w,m.index,m.index+m[0].length);return e}
 if((m=WORDY.exec(w))){e.season=+m[1];e.episode=+m[2];split(e,w,m.index,m.index+m[0].length);return e}
 if((m=DATED.exec(w))){e.date=m[1]+'-'+m[2]+'-'+m[3];e.season=+m[1];e.episode=+(m[2]+m[3]);split(e,w,m.index,m.index+m[0].length);return e}
 if((m=EP_ONLY.exec(w))){e.episode=+m[1];split(e,w,m.index,m.index+m[0].length);return e}
 if((m=DASH_NUM.exec(w))){e.episode=+m[1];var st=w.lastIndexOf(m[1],m.index+m[0].length);var d=w.lastIndexOf(' -',st);split(e,w,d>=0?d:st,st+m[1].length);return e}
 var t=/(?<![\d])(\d{1,3})(?![\d])/.exec(w);if(t&&t.index>0){var n=+t[1];if(n>0&&n<400){e.episode=n;split(e,w,t.index,t.index+t[0].length);return e}}
 e.title=tidy(stripTags(w));return e}
function externalIds(text){var tmdb='',tvdb='',imdb='',m;text=text||'';
 if((m=/<uniqueid[^>]*type="tmdb"[^>]*>\s*(\d+)/i.exec(text)))tmdb=m[1];if(!tmdb&&(m=/<tmdbid>\s*(\d+)/i.exec(text)))tmdb=m[1];if(!tmdb&&(m=/^\s*tmdbid\s*:\s*(\d+)/im.exec(text)))tmdb=m[1];if(!tmdb&&(m=/themoviedb\.org\/(?:movie|tv)\/(\d+)/i.exec(text)))tmdb=m[1];
 if((m=/<uniqueid[^>]*type="tvdb"[^>]*>\s*(\d+)/i.exec(text)))tvdb=m[1];if(!tvdb&&(m=/<tvdbid>\s*(\d+)/i.exec(text)))tvdb=m[1];if(!tvdb&&(m=/^\s*tvdbid\s*:\s*(\d+)/im.exec(text)))tvdb=m[1];
 if((m=/(tt\d{6,9})/i.exec(text)))imdb=m[1];return [tmdb,tvdb,imdb]}

// ------------------------------------------------------------------ Scanner (port of Scanner.java, without subtitles/artwork the TV doesn't use)
var FOLDER='application/vnd.google-apps.folder',SHORTCUT='application/vnd.google-apps.shortcut';
var FIELDS='nextPageToken,files(id,name,mimeType,size,parents,modifiedTime,createdTime,videoMediaMetadata(width,height,durationMillis),shortcutDetails(targetId,targetMimeType))';
function Node(id,name,parent,depth){this.id=id;this.name=name;this.parent=parent;this.depth=depth;this.folders=[];this.files=[]}
Node.prototype.path=function(){return !this.parent||this.parent.depth===0?this.name:this.parent.path()+'/'+this.name};
function list(drive,q){var out=[];function page(tok,tries){tries=tries||0;return drive('files?pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&fields='+encodeURIComponent(FIELDS)+'&q='+encodeURIComponent(q)+(tok?'&pageToken='+encodeURIComponent(tok):'')).then(function(r){if((r.status===403||r.status===429||r.status>=500)&&tries<5)return new Promise(function(res){setTimeout(res,2000*(tries+1)*(tries+1))}).then(function(){return page(tok,tries+1)});if(!r.ok)throw new Error('Drive '+r.status);return r.json()}).then(function(j){if(Array.isArray(j))return j;out=out.concat(j.files||[]);return j.nextPageToken?page(j.nextPageToken):out})}return page('')}
function rank(q){return {'4K':4,'1440p':3,'1080p':3,'720p':2,'SD':1}[q]||0}
function time(iso){var t=Date.parse(iso||'');return isNaN(t)?0:t}

function scan(drive,roots,say){
 var videoCount=0,all=[],byId={};
 // breadth-first walk of each root, one batched Drive query per 30 folders per level
 function walk(rootId,label){var root=new Node(rootId,label,null,0);byId[rootId]=root;all.push(root);var level=[root],seen={};seen[rootId]=1;
  function step(){if(!level.length)return Promise.resolve(root);var batches=[];for(var i=0;i<level.length;i+=30)batches.push(level.slice(i,i+30));var next=[];
   return batches.reduce(function(p,b){return p.then(function(){var q='('+b.map(function(n){return "'"+n.id+"' in parents"}).join(' or ')+') and trashed = false';
    return list(drive,q).then(function(items){var shortcuts=[];items.forEach(function(f){var parent=null;(f.parents||[]).forEach(function(pid){if(!parent&&byId[pid])parent=byId[pid]});if(!parent)return;
     if(f.mimeType===FOLDER){if(seen[f.id])return;seen[f.id]=1;var c=new Node(f.id,f.name,parent,parent.depth+1);byId[f.id]=c;parent.folders.push(c);all.push(c);next.push(c)}
     else if(f.mimeType===SHORTCUT){var sd=f.shortcutDetails||{};if(sd.targetMimeType===FOLDER){if(seen[sd.targetId])return;seen[sd.targetId]=1;var c2=new Node(sd.targetId,f.name,parent,parent.depth+1);byId[sd.targetId]=c2;parent.folders.push(c2);all.push(c2);next.push(c2)}else shortcuts.push([f,parent])}
     else parent.files.push(f)});
     return Promise.all(shortcuts.map(function(sp){return drive('files/'+sp[0].shortcutDetails.targetId+'?supportsAllDrives=true&fields='+encodeURIComponent(FIELDS.replace(/^nextPageToken,files\(|\)$/g,''))).then(function(r){return r.ok?r.json():null}).then(function(t){if(t){t.name=sp[0].name;sp[1].files.push(t)}}).catch(function(){})}))})})},Promise.resolve()).then(function(){
    say('Reading your folders… '+all.length+' so far');level=next;level.forEach(function(n){n.folders.sort(function(a,b){return a.name.toLowerCase()<b.name.toLowerCase()?-1:1})});return step()})}
  return step()}
 function videos(files){var out=[];files.forEach(function(f){var n=f.name||'';if(!isVideo(n,f.mimeType))return;var size=+f.size||0;if(isSample(n,size))return;if(size>0&&size<2*1048576)return;videoCount++;out.push(f)});return out}
 function videosDeep(n){var out=videos(n.files);n.folders.forEach(function(c){out=out.concat(videosDeep(c))});return out}
 function fileEntry(v,path){var name=v.name,pm=movie(name),vm=v.videoMediaMetadata||{},w=+vm.width||0,h=+vm.height||0;
  return {id:v.id,name:name,size:+v.size||0,ext:ext(name),quality:pm.quality||qualityFromSize(w,h),hdr:pm.hdr,codec:pm.codec,source:pm.source,edition:pm.edition,part:pm.part,duration:+vm.durationMillis||0,width:w,height:h,added:time(v.createdTime),modified:time(v.modifiedTime),path:path}}
 function nfo(files,vids){var any='',plex='',named='',stems={};vids.forEach(function(v){stems[stem(v.name).toLowerCase()]=1});
  for(var i=0;i<files.length;i++){var f=files[i],l=(f.name||'').toLowerCase();if((+f.size||0)>300000)continue;if(/\.?plexmatch$/.test(l)){plex=f.id;continue}if(!/\.nfo$/.test(l))continue;var st=stem(f.name).toLowerCase();if(stems[st])return f.id;if(st==='movie'||st==='tvshow')named=f.id;else if(!any)any=f.id}
  return named||plex||any}
 // ---- movies
 function collectionFor(folder,colls){var c=colls[folder.id];if(!c){c={id:folder.id,name:tidy(words(folder.name)),movieIds:[]};colls[folder.id]=c}return c}
 function groupByTitle(vids){var groups=[],parsed=[];vids.forEach(function(v){var pm=movie(v.name),placed=false;for(var i=0;i<groups.length;i++){var g=parsed[i],sameYear=!g.year||!pm.year||g.year===pm.year;if(sameYear&&similarity(g.title,pm.title)>=0.75){groups[i].push(v);placed=true;break}}if(!placed){groups.push([v]);parsed.push(pm)}});return groups}
 function makeMovie(vids,folder,coll,id,loose){vids.sort(function(a,b){return (+b.size||0)-(+a.size||0)});var fromFile=movie(vids[0].name),fromFolder=folder&&!loose?movie(folder.name):null,title,year;
  if(fromFolder&&fromFolder.title&&(fromFolder.year>0||!fromFile.year||similarity(fromFolder.title,fromFile.title)>=0.5)){title=fromFolder.title;year=fromFolder.year||fromFile.year}else{title=fromFile.title;year=fromFile.year}
  return {id:id,type:'movie',title:title,year:year,key:key(title,year),path:folder?folder.path():'',folder:folder?folder.id:'',collection:coll?{id:coll.id,name:coll.name}:null,
   files:vids.map(function(v){return fileEntry(v,folder?folder.path():'')}),nfo:folder&&!loose?nfo(folder.files,vids):nfo(vids,vids)}}
 function finishMovie(m){var added=0,modified=0,size=0,q='',hdr=false,dur=0;m.files.forEach(function(f){added=Math.max(added,f.added);modified=Math.max(modified,f.modified);size=Math.max(size,f.size);if(rank(f.quality)>rank(q))q=f.quality;hdr=hdr||f.hdr;if(!dur)dur=f.duration});
  m.added=added;m.modified=modified;m.size=size;m.quality=q;m.hdr=hdr;m.duration=dur;m.files.sort(function(a,b){return rank(b.quality)-rank(a.quality)||b.size-a.size})}
 function movieFolder(f,coll,out,colls){
  if(isExtrasFolder(f.name))return;var vids=videos(f.files),subs=f.folders.filter(function(c){return !isExtrasFolder(c.name)});
  if(vids.length){var groups=groupByTitle(vids);
   if(groups.length>=2&&f.depth===1){var c=collectionFor(f,colls);groups.forEach(function(g){var m=makeMovie(g,f,c,g[0].id,true);finishMovie(m);out.push(m);c.movieIds.push(m.id)});subs.forEach(function(s){movieFolder(s,c,out,colls)});return}
   var m=makeMovie(vids,f,coll,f.id,false);
   subs.forEach(function(s){var sv=videosDeep(s);if(!sv.length)return;var pm=movie(s.name),same=similarity(pm.title,m.title)>=0.6||!pm.year&&pm.title.length<4;
    if(!same){var n=0;sv.forEach(function(v){var vm=movie(v.name);if(similarity(vm.title,m.title)>=0.6&&(!vm.year||vm.year===m.year))n++});same=n===sv.length}
    if(same)sv.forEach(function(v){m.files.push(fileEntry(v,s.path()))});else movieFolder(s,coll||collectionFor(f,colls),out,colls)});
   finishMovie(m);out.push(m);if(coll)coll.movieIds.push(m.id);return}
  if(!subs.length)return;var c2=coll||(f.depth===1?collectionFor(f,colls):null);subs.forEach(function(s){movieFolder(s,c2,out,colls)})}
 function movies(root){var out=[],colls={};groupByTitle(videos(root.files)).forEach(function(g){var m=makeMovie(g,null,null,g[0].id,true);m.path=root.path();finishMovie(m);out.push(m)});
  root.folders.forEach(function(f){movieFolder(f,null,out,colls)});
  // the same film stored twice becomes one title with several versions
  var byKey={},merged=[];out.forEach(function(m){var first=m.year>0?byKey[m.key]:null;if(!first){if(m.year>0)byKey[m.key]=m;merged.push(m);return}first.files=first.files.concat(m.files);if(!first.collection&&m.collection)first.collection=m.collection;finishMovie(first)});
  // collections with only one film in them aren't collections
  var count={};merged.forEach(function(m){if(m.collection)count[m.collection.id]=(count[m.collection.id]||0)+1});merged.forEach(function(m){if(m.collection&&count[m.collection.id]<2)m.collection=null});
  return merged.sort(function(a,b){return a.title.toLowerCase()<b.title.toLowerCase()?-1:1})}
 // ---- TV
 function newShow(id,title,year,path){return {id:id,type:'show',title:title,year:year,key:key(title,year),path:path,seasons:[]}}
 function season(show,n){for(var i=0;i<show.seasons.length;i++)if(show.seasons[i].n===n)return show.seasons[i];var s={n:n,name:n===0?'Specials':'Season '+n,episodes:[]};show.seasons.push(s);return s}
 function addEpisode(show,v,e,sn,path){var ep=fileEntry(v,path);ep.s=sn;ep.e=e.episode;ep.eEnd=e.episodeEnd;ep.title=e.title;ep.date=e.date;ep.guessed=e.episode<0;season(show,sn).episodes.push(ep)}
 function addSeasonVideos(show,folder,sn){videos(folder.files).forEach(function(v){var e=episode(v.name),s=sn>=0?(e.season>=0&&e.season!==sn&&e.episode>=0&&!e.date?e.season:sn):(e.season>=0?e.season:0);if(sn===-2&&e.season<0)s=0;addEpisode(show,v,e,s,folder.path())});
  folder.folders.forEach(function(c){if(isExtrasFolder(c.name))return;var inner=seasonFolder(c.name);addSeasonVideos(show,c,inner>=0?inner:sn)})}
 function showFolder(f,out){if(isExtrasFolder(f.name))return;var seasons=[],others=[];f.folders.forEach(function(c){if(isExtrasFolder(c.name))return;(seasonFolder(c.name)>=0?seasons:others).push(c)});
  var direct=videos(f.files),epLike=others.some(function(o){return videos(o.files).some(function(v){var e=episode(v.name);return e.season>=0&&e.episode>=0})});
  if(!seasons.length&&!direct.length&&others.length&&!epLike){others.forEach(function(o){showFolder(o,out)});return}
  if(!seasons.length&&!direct.length&&!others.length)return;
  var pm=movie(f.name),show=newShow(f.id,pm.title||tidy(words(f.name)),pm.year,f.path());show.nfo=nfo(f.files,[]);
  direct.forEach(function(v){var e=episode(v.name);addEpisode(show,v,e,e.season>=0?e.season:1,f.path())});
  seasons.forEach(function(s){var n=seasonFolder(s.name),se=season(show,n);se.folder=s.id;se.name=n===0?'Specials':tidy(s.name);addSeasonVideos(show,s,n)});
  others.forEach(function(o){addSeasonVideos(show,o,-2)});
  if(show.seasons.some(function(s){return s.episodes.length}))out.push(show)}
 function finishShow(show){var added=0,modified=0,count=0,q='';show.seasons.sort(function(a,b){return a.n-b.n});
  show.seasons.forEach(function(s){var el=s.episodes.slice().sort(function(a,b){var ea=a.e,eb=b.e;if(ea>=0&&eb>=0&&ea!==eb)return ea-eb;if(ea>=0&&eb<0)return -1;if(ea<0&&eb>=0)return 1;return a.name.toLowerCase()<b.name.toLowerCase()?-1:1});
   var used={},next=1,merged=[],byNum={};el.forEach(function(ep){if(ep.e>=0)used[ep.e]=1});
   el.forEach(function(ep){if(ep.e<0){while(used[next])next++;ep.e=next;used[next]=1}var ex=byNum[ep.e];
    if(ex&&ep.eEnd===ex.eEnd){(ex.versions=ex.versions||[]).push(ep);function t(e){return e.ext==='mp4'&&!/HEVC|265/i.test(e.codec||e.name||'')?1:0}if(t(ep)-t(ex)>0||(t(ep)===t(ex)&&rank(ep.quality)>rank(ex.quality))){var keep=ex.versions;var old={};for(var k in ex)if(k!=='versions')old[k]=ex[k];for(var k2 in ep)ex[k2]=ep[k2];ex.versions=keep;keep.push(old)}return}
    byNum[ep.e]=ep;merged.push(ep);if(!ep.title)ep.title='Episode '+ep.e;added=Math.max(added,ep.added);modified=Math.max(modified,ep.modified);count++;if(rank(ep.quality)>rank(q))q=ep.quality});
   s.episodes=merged});
  show.seasons=show.seasons.filter(function(s){return s.episodes.length});show.added=added;show.modified=modified;show.episodes=count;show.quality=q}
 function shows(root){var out=[],loose={};videos(root.files).forEach(function(v){var e=episode(v.name),name=e.show||'Unsorted episodes',k='show:'+normalize(name);if(!loose[k])loose[k]=newShow(k,name,0,root.path());addEpisode(loose[k],v,e,e.season>0?e.season:1,root.path())});
  for(var k in loose)out.push(loose[k]);root.folders.forEach(function(f){showFolder(f,out)});out.forEach(finishShow);return out.sort(function(a,b){return a.title.toLowerCase()<b.title.toLowerCase()?-1:1})}

 var mv=null,tv=null;
 return (roots.movies?walk(roots.movies,'Movies'):Promise.resolve(null)).then(function(r){mv=r;return roots.tv?walk(roots.tv,'TV Shows'):null}).then(function(r){tv=r;say('Sorting out '+videoCount+' videos…');
  return {movies:mv?movies(mv):[],shows:tv?shows(tv):[],scannedAt:Date.now(),version:3,stats:{folders:all.length,videos:videoCount}}})}

// ------------------------------------------------------------------ TMDB (port of Tmdb.java)
function enrich(drive,lib,old,apiKey,say){
 var matches=old&&old.matches||{},meta=old&&old.meta||{},titles=lib.movies.concat(lib.shows),done=0;
 function get(path,q,tries){tries=tries||0;return fetch('https://api.themoviedb.org/3/'+path+'?api_key='+encodeURIComponent(apiKey)+'&language=en-US&include_adult=false'+(q?'&'+q:'')).then(function(r){
  if(r.ok)return r.json();if(r.status===404)return null;if(r.status===401)throw new Error('TMDB rejected the key');
  if((r.status===429||r.status>=500)&&tries<3)return new Promise(function(res){setTimeout(res,1000*(tries+1))}).then(function(){return get(path,q,tries+1)});throw new Error('TMDB '+r.status)})}
 function yearOf(d){return d&&d.length>=4?+d.slice(0,4)||0:0}
 function search(type,title,year){var mv=type==='movie',qs=year>0?['query='+encodeURIComponent(title)+'&'+(mv?'primary_release_year':'first_air_date_year')+'='+year,'query='+encodeURIComponent(title)]:['query='+encodeURIComponent(title)],best=null,bestScore=0;
  return qs.reduce(function(p,q){return p.then(function(){if(best&&bestScore>=0.85)return;return get(mv?'search/movie':'search/tv',q).then(function(r){((r&&r.results)||[]).slice(0,10).forEach(function(c){
   var s=Math.max(similarity(title,c[mv?'title':'name']||''),similarity(title,c[mv?'original_title':'original_name']||'')),cy=yearOf(c[mv?'release_date':'first_air_date']);if(year>0&&cy>0)s+=Math.abs(cy-year)<=1?0.25:-0.3;s+=Math.min(0.1,(c.popularity||0)/500);if(s>bestScore){bestScore=s;best=c}})})})},Promise.resolve()).then(function(){return !best||bestScore<0.6?null:{type:type,id:best.id,score:bestScore}})}
 function fromNfo(type,fileId){return drive('files/'+fileId+'?alt=media&supportsAllDrives=true').then(function(r){return r.ok?r.text():''}).then(function(text){var ids=externalIds(text.slice(0,300000));
  if(ids[0])return {type:type,id:+ids[0],score:1,source:'nfo'};var ex=ids[1]?'tvdb_id':ids[2]?'imdb_id':'';if(!ex)return null;
  return get('find/'+(ex==='tvdb_id'?ids[1]:ids[2]),'external_source='+ex).then(function(r){var res=r&&r[type==='movie'?'movie_results':'tv_results'];return res&&res.length?{type:type,id:res[0].id,score:1,source:ex}:null})}).catch(function(){return null})}
 function details(type,id){var mv=type==='movie';return get((mv?'movie/':'tv/')+id,'append_to_response=credits,'+(mv?'release_dates':'content_ratings')).then(function(d){if(!d)return null;
  var m={id:id,type:type,title:d[mv?'title':'name'],overview:d.overview||'',poster:d.poster_path||'',backdrop:d.backdrop_path||'',vote:Math.round((d.vote_average||0)*10)/10,year:yearOf(d[mv?'release_date':'first_air_date']),genres:(d.genres||[]).map(function(g){return g.name})};
  m.runtime=mv?(d.runtime||0):((d.episode_run_time||[])[0]||0);
  var cr=d.credits||{};m.cast=(cr.cast||[]).slice(0,12).map(function(p){return {name:p.name,role:p.character||'',photo:p.profile_path||''}});(cr.crew||[]).some(function(p){if(p.job==='Director'){m.director=p.name;return true}});
  if(d.created_by&&d.created_by.length)m.creator=d.created_by[0].name;
  var cert='';if(mv){var res=(d.release_dates||{}).results||[];['GB','US'].some(function(c){res.forEach(function(r){if(!cert&&r.iso_3166_1===c)(r.release_dates||[]).forEach(function(x){if(!cert&&x.certification)cert=x.certification})});return cert})}
  else{var cr2=(d.content_ratings||{}).results||[];['GB','US'].some(function(c){cr2.forEach(function(r){if(!cert&&r.iso_3166_1===c&&r.rating)cert=r.rating});return cert})}
  m.cert=cert;return m})}
 function seasonMeta(tvId,n){return get('tv/'+tvId+'/season/'+n,'').then(function(d){if(!d)return {missing:true};var eps={};(d.episodes||[]).forEach(function(x){eps[String(x.episode_number)]={name:x.name,overview:x.overview||'',still:x.still_path||'',runtime:x.runtime||0}});return {name:d.name,poster:d.poster_path||'',episodes:eps}})}
 function one(t){var type=t.type==='movie'?'movie':'show',ttype=type==='movie'?'movie':'tv',match=matches['id:'+t.id]||matches[t.key];
  var stale=match&&match.none&&Date.now()-(match.at||0)>7*86400000;
  var p=(!match||stale)?(t.nfo?fromNfo(ttype,t.nfo):Promise.resolve(null)).then(function(m){return m||search(ttype,t.title,t.year)}).then(function(m){match=m?(m.at=Date.now(),m):{none:true,at:Date.now()};matches[t.key]=match}):Promise.resolve();
  return p.then(function(){if(match.none)return;var mk=(type==='movie'?'m':'t')+match.id;return (meta[mk]?Promise.resolve(meta[mk]):details(ttype,match.id).then(function(d){if(d)meta[mk]=d;return d})).then(function(d){
   if(!d||type!=='show')return;d.seasons=d.seasons||{};return t.seasons.reduce(function(q,s){return q.then(function(){if(d.seasons[String(s.n)])return;return seasonMeta(match.id,s.n).then(function(sm){d.seasons[String(s.n)]=sm})})},Promise.resolve())})}).catch(function(e){if(/rejected/.test(e.message))throw e})}
 var i=0;function worker(){if(i>=titles.length)return Promise.resolve();var t=titles[i++];return one(t).then(function(){done++;if(done%5===0||done===titles.length)say('Getting posters and details… '+done+' of '+titles.length);return worker()})}
 return Promise.all([worker(),worker(),worker(),worker(),worker(),worker(),worker(),worker()]).then(function(){return {matches:matches,meta:meta}})}

return {scan:scan,enrich:enrich,names:{movie:movie,episode:episode,similarity:similarity,normalize:normalize,isExtrasFolder:isExtrasFolder,seasonFolder:seasonFolder}};
})();
