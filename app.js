'use strict'
const $=id=>document.getElementById(id), app=$('app'), dlg=$('dialog')
const paths={
 pen:'M4 16 17 3Q18 2 19 3L21 5Q22 6 21 7L8 20 2 22Z M14 6 18 10 M4 16 8 20',
 home:'M2 11 12 2 22 11 M5 9V21H10V15H14V21H19V9',
 books:'M12 6Q7 2 2 5V20Q7 17 12 21Q17 17 22 20V5Q17 2 12 6V21',
 art:'M2 4H22V20H2Z M3 18 9 11 14 16 17 13 22 18 M16 8h1v1h-1Z',
 back:'M15 4 7 12 15 20', undo:'M9 5 3 11 9 17 M3 11H15Q21 11 21 16V19',
 redo:'M15 5 21 11 15 17 M21 11H9Q3 11 3 16V19',more:'M5 12h.2M12 12h.2M19 12h.2',
 gear:'M10 4.5 10.5 2 13.5 2 14 4.5 15.89 5.28 18.01 3.87 20.13 5.99 18.72 8.11 19.5 10 22 10.5 22 13.5 19.5 14 18.72 15.89 20.13 18.01 18.01 20.13 15.89 18.72 14 19.5 13.5 22 10.5 22 10 19.5 8.11 18.72 5.99 20.13 3.87 18.01 5.28 15.89 4.5 14 2 13.5 2 10.5 4.5 10 5.28 8.11 3.87 5.99 5.99 3.87 8.11 5.28Z M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12Z',
 fit:'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15',
 erase:'M3 14 14 3 22 11 12 21H10Z M7 10 15 18M12 21H22'
}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'" style="'+(k==='more'?'stroke-width:4':'')+'"/></svg>'
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(a,t,cl='',label='')=>'<button data-a="'+a+'" class="'+cl+'" '+(label?'aria-label="'+label+'"':'')+'>'+t+'</button>'
const ib=(a,i,t)=>btn(a,icon(i),'',t)
const meter=(v,t=v+'%')=>'<div class="meter"><progress max="100" value="'+v+'"></progress><span>'+t+'</span></div>'
let timer,db,books=[],states={},prefs={light:true,lightMode:"gray",size:32,auto:true,font:18},screen='home',current,filter=0,sort='default',game,prev,serial=0
function toast(s){$('toast').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',2500)}
function modal(t,s){dlg.innerHTML='<div class="row"><h3>'+esc(t)+'</h3>'+btn('close','Готово')+'</div>'+s;dlg.showModal()}
function write(entries){
 return new Promise((ok,no)=>{
 const tx=db.transaction('data','readwrite'),os=tx.objectStore('data')
 for(const [k,v] of entries)v===null?os.delete(k):os.put(v,k)
 tx.oncomplete=ok;tx.onabort=()=>no(tx.error)
 })
}
function persist(k,v){write([[k,v]]).catch(()=>toast('Ошибка сохранения. Экспортируйте альбом.'))}
function unpack(s){
 const raw=atob(s),a=new Uint8Array(raw.length)
 for(let i=0;i<a.length;i++)a[i]=raw.charCodeAt(i)
 return a
}
function pack(a){let s='';for(let i=0;i<a.length;i+=16000)s+=String.fromCharCode(...a.subarray(i,i+16000));return btoa(s)}
function decode(p){
 const raw=unpack(p.map),a=new Uint16Array(p.w*p.h),v=new DataView(raw.buffer)
 let j=0
 for(let i=0;i<raw.length;i+=4){
 const len=v.getUint16(i,true),id=v.getUint16(i+2,true)
 if(!len||id>=p.areas.length||j+len>a.length)throw Error()
 a.fill(id,j,j+len);j+=len
 }
 if(j!==a.length)throw Error()
 return a
}
const key=(b,p)=>b.id+'/'+p.id
const state=(b,p)=>states[key(b,p)]||{}
const pages=()=>books.flatMap(b=>b.pages.map(p=>({b,p,s:state(b,p)})))
const recent=()=>pages().filter(x=>x.s.at).sort((a,b)=>b.s.at-a.s.at)
const pct=(n,total)=>n>=total?100:Math.min(99,Math.floor(n*100/total))
function picture(url){let i=new Image();i.src=url;return i.decode().then(()=>i)}
async function importBook(f){
 if(!f)return
 try{
 if(f.size>80000000)throw Error()
 const input=JSON.parse(await f.text()),{id,name,cover,format}=input
 const validID=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,60}$/.test(x)
 const title=x=>typeof x==='string'&&x.length>0&&x.length<=120
 const image=x=>typeof x==='string'&&/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(x)
 if(format!=='KsKsColors/1'||!validID(id)||!title(name)||!Array.isArray(input.pages)||!input.pages.length||input.pages.length>100||cover&&!image(cover))throw Error()
 let b={id,name,cover,format,pages:[]},updates=[],data={}
 for(const p of input.pages){
 const {w,h,colors,areas}=p
 if(!validID(p.id)||b.pages.some(t=>t.id===p.id)||!title(p.name)||![w,h].every(z=>Number.isInteger(z)&&z>=16&&z<=3000)||w*h>4000000||!image(p.image)||!Array.isArray(colors)||colors.length>160||!colors.every(c=>/^#[0-9a-f]{6}$/i.test(c))||!Array.isArray(areas)||areas.length<2||areas.length>3000||!areas.slice(1).every(([c,x,y])=>[c,x,y].every(Number.isInteger)&&c>0&&c<colors.length&&x>=0&&x<w&&y>=0&&y<h))throw Error()
 const m=decode(p),im=await picture(p.image)
 if(im.width!==w||im.height!==h||areas.slice(1).some(([,x,y],j)=>m[y*w+x]!==j+1))throw Error()
 b.pages.push({w,h,colors,areas,id:p.id,name:p.name,map:p.map,image:p.image})
 const k=key(b,p),s=input.progress?.[p.id]
 if(s?.bits){
 let bits=unpack(s.bits)
 if(bits.length!==Math.ceil(w*h/8))throw Error()
 let n=0,total=0
 for(let i=0;i<m.length;i++)if(m[i]){total++;if(has(bits,i))n++}
 data[k]={colors:paletteFor(p,s),bits:s.bits,at:Number(s.at)||Date.now(),pct:pct(n,total)}
 }
 }
 const old=books.find(t=>t.id===id)
 if(old&&!confirm('Заменить альбом «'+old.name+'» и его прогресс данными из файла?'))return
 if(old)for(let p of old.pages)updates.push([key(old,p),null])
 updates.push(['book:'+id,b],...Object.entries(data))
 await write(updates)
 if(old)for(let p of old.pages)delete states[key(old,p)]
 Object.assign(states,data);books=[b,...books.filter(t=>t!==old)]
 current=b;filter=0;show('album');toast('Альбом добавлен')
 }catch(e){console.error(e);toast('Не удалось открыть альбом. Проверьте файл и свободное место.')}
}
function download(url,name){const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove()}
function backup(b){
 const progress=Object.fromEntries(b.pages.map(p=>[p.id,state(b,p)]))
 let url=URL.createObjectURL(new Blob([JSON.stringify({...b,progress})],{type:'application/octet-stream'}))
 download(url,b.id+'-backup.colorbook');setTimeout(()=>URL.revokeObjectURL(url),60000)
}
const count=b=>b.pages.filter(p=>state(b,p).pct===100).length
const level=p=>p.areas.length>90?3:p.areas.length>35?2:1
const has=(bits,i)=>bits[i>>3]&(1<<(i&7))
function paletteFor(p,s){
 return p.colors.map((v,i)=>i&&typeof s.colors?.[i]==='string'&&/^#[a-f0-9]{6}$/i.test(s.colors[i])?s.colors[i]:v)
}
function ink(hex){
 const n=parseInt(hex.slice(1),16)
 return (0xff000000|((n&255)<<16)|(n&0xff00)|(n>>16))>>>0
}
// Blend each palette entry once, keeping the brush loop free of color math.
function mutedInk(rgb,base,weight){
 const channel=shift=>Math.round(base*(1-weight)+((rgb>>>shift)&255)*weight)
 return (0xff000000|channel(16)<<16|channel(8)<<8|channel(0))>>>0
}
function paintedPixel(g,id){
 const color=g.p.areas[id][0]
 return g.tint&&g.tint!==color?(g.muted?g.muted[color]:0xff888888):g.inks[color]
}
// Adjacent color regions can share a boundary with no ink in the original frame.
function blankPixel(g,i){
 const {map,p}=g,id=map[i],w=p.w
 if((i%w&&map[i-1]&&map[i-1]!==id)||(i>=w&&map[i-w]&&map[i-w]!==id))return 0xff80776f
 const color=p.areas[id][0]
 if(!g.tint||g.tint===color)return 0xffffffff
 return g.pale?g.pale[color]:0xffb0b0b0
}
// Keep original color indices for painting and backups. Only display numbers change.
function paletteOrder(p){
 const counts=p.colors.map(()=>0)
 for(let j=1;j<p.areas.length;j++)counts[p.areas[j][0]]++
 const order=p.colors.map((_,i)=>i).slice(1).sort((a,b)=>counts[b]-counts[a]||a-b)
 const labels=[0]
 order.forEach((i,j)=>labels[i]=j+1)
 return {order,labels}
}
function sheet(p,s,img){
 const map=decode(p),canvas=document.createElement('canvas'),n=map.length
 canvas.width=p.w;canvas.height=p.h
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(img,0,0)
 const pixels=ctx.getImageData(0,0,p.w,p.h),out=new Uint32Array(pixels.data.buffer),colors=paletteFor(p,s),inks=colors.map(ink)
 const bits=s.bits?unpack(s.bits):new Uint8Array(Math.ceil(n/8)),left=new Int32Array(p.areas.length),sizes=left.slice()
 let total=0,painted=0;const blank={map,p,tint:0}
 for(let i=0;i<n;i++){
 let id=map[i]
 if(!id)continue
 total++;sizes[id]++
 if(has(bits,i)){painted++;out[i]=inks[p.areas[id][0]]}
 else{left[id]++;out[i]=blankPixel(blank,i)}
 }
 return {...paletteOrder(p),map,canvas,ctx,pixels,out,colors,inks,bits,left,sizes,total,painted,p}
}
function numbers(g,ctx,font){
 ctx.font='600 '+font+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle'
 ctx.lineWidth=3;ctx.strokeStyle='#ffffffd9';ctx.fillStyle='#484852'
 g.p.areas.forEach(([c,x,y],j)=>{if(g.left[j]&&(!g.tint||c===g.tint)){ctx.strokeText(g.labels[c],x,y);ctx.fillText(g.labels[c],x,y)}})
}
async function thumbnails(list){
 const seq=serial
 for(let el of document.querySelectorAll('img[data-i]')){
 if(serial!==seq)return
 let {b,p,s}=list[+el.dataset.i]
 try{
 const img=await picture(p.image)
 if(serial!==seq)return
 const g=sheet(p,s,img)
 g.ctx.putImageData(g.pixels,0,0);numbers(g,g.ctx,18)
 el.src=g.canvas.toDataURL('image/webp',.82)
 }catch{el.alt='Ошибка изображения'}
 }
}
let shown=[]
function preview(x){return '<img alt="'+esc(x.p.name)+'" data-i="'+(shown.push(x)-1)+'">'}
function card(x){
 const l=level(x.p),v=x.s.pct
 return btn('open:'+key(x.b,x.p),'<div class="thumb">'+preview(x)+(v===100?'<span class="badge done">✓</span>':x.s.at?'<span class="badge">'+v+'%</span>':'')+'</div><div class="caption"><span class="ellipsis">'+esc(x.p.name)+'</span><span class="stars" aria-label="Сложность '+l+'">'+'★'.repeat(l)+'<i>'+'★'.repeat(3-l)+'</i></span></div>','card')
}
function grid(list){return list.length?'<div class="grid">'+list.map(card).join('')+'</div>':'<div class="empty">Здесь пока нет работ<br>'+btn('books','Перейти к альбомам')+'</div>'}
function listBooks(q=''){
 $('list').innerHTML=books.filter(b=>b.name.toLowerCase().includes(q.toLowerCase())).map(b=>{
 const cover=btn('book:'+b.id,(b.cover?'<img class="cover" src="'+b.cover+'" alt="'+esc(b.name)+'">':'<div class="cover default"><h2>'+esc(b.name)+'</h2><img src="'+b.pages[0].image+'"></div>')+meter(100*count(b)/b.pages.length,count(b)+' из '+b.pages.length),'book')
 const remove=b.id==='demo'?'':btn('remove:'+b.id,'Удалить','red',esc('Удалить альбом «'+b.name+'»'))
 return '<div class="bookItem">'+cover+remove+'</div>'
 }).join('')||'Альбомы не найдены'
}
function gallery(album){
 let list=album?pages().filter(x=>x.b===current):recent()
 if(filter)list=list.filter(x=>filter===2?x.s.pct===100:x.s.at&&x.s.pct!==100)
 if(sort==='level')list.sort((a,b)=>level(a.p)-level(b.p))
 if(sort==='recent')list.sort((a,b)=>(b.s.at||0)-(a.s.at||0))
 return '<div class="row"><h1>'+esc(album?current.name:'Мои работы')+'</h1>'+(album?meter(count(current)*100/current.pages.length,count(current)+' из '+current.pages.length):'')+'</div><div class="row"><div class="seg">'+['Все','В процессе','Готовые'].map((t,i)=>btn('filter:'+i,t,i===filter?'active':'')).join('')+'</div><select id="sort" aria-label="Сортировка"><option value="default">По порядку</option><option value="level">По сложности</option><option value="recent">По дате</option></select></div>'+grid(list)
}
function show(where){
 serial++;shown=[];game=null;screen=where
 let album=where==='album',content=''
 if(where==='home'){
 const list=recent(),x=list.find(t=>t.s.pct!==100)||pages().find(t=>t.s.pct!==100)||pages()[0]
 content=x?'<div class="row"><h1>'+(x.s.at?'Продолжить':'Начать рисовать')+'</h1></div>'+btn('open:'+key(x.b,x.p),preview(x)+'<div><small>'+esc(x.b.name)+'</small><h2>'+esc(x.p.name)+'</h2>'+meter(x.s.pct||0)+'<span class="primary">'+icon('pen')+(x.s.pct===100?'Посмотреть':x.s.at?'Продолжить':'Начать')+'</span></div>','hero'):''
 const other=list.filter(t=>t.p!==x?.p)
 content+=other.length?'<div class="row"><h2>Недавние</h2>'+btn('art','Все работы ›')+'</div>'+grid(other.slice(0,3)):'<div class="row"><h2>Альбомы</h2>'+btn('import','＋ Добавить альбом')+'</div><p>Откройте файл .colorbook из «Файлов». Рисунки и прогресс хранятся на этом устройстве.</p>'+btn('books','Все альбомы ›')
 }else if(where==='books')content='<div class="row"><h1>Альбомы</h1>'+btn('import','＋ Добавить альбом')+'</div><input id="search" type="search" placeholder="Поиск"><div class="grid" id="list"></div>'
 else content=gallery(album)
 app.innerHTML='<header>'+(album?btn('books',icon('back')+' Альбомы')+'<b>KsKsColors</b>'+ib('options','more','Меню альбома'):btn('home',icon('pen')+'KsKsColors','brand')+ib('settings','gear','Настройки'))+'</header><main>'+content+'</main><footer>'+['home','books','art'].map((k,i)=>btn(k,icon(k)+['Главная','Альбомы','Мои работы'][i],k===(album?'books':where)?'active':'')).join('')+'</footer>'
 if($('list')){listBooks();$('search').oninput=e=>listBooks(e.target.value)}
 if($('sort')){$('sort').value=sort;$('sort').onchange=e=>{sort=e.target.value;show(screen)}}
 thumbnails(shown)
}
function draw(g,clean=false){
 const {ctx,out,map,p,left}=g
 const tint=!clean&&prefs.light&&!g.erase?g.color:0
 const colored=!!tint&&prefs.lightMode==='color'
 if(tint!==g.tint||colored!==!!g.muted){
  g.muted=colored?g.inks.map(c=>mutedInk(c,136,.5)):null
  g.pale=colored?g.inks.map(c=>mutedInk(c,202,.24)):null
  g.tint=tint
  for(let i=0;i<map.length;i++)if(map[i])out[i]=has(g.bits,i)?paintedPixel(g,map[i]):blankPixel(g,i)
 }
 ctx.putImageData(g.pixels,0,0)
 numbers(g,ctx,prefs.font)
 let progress=pct(g.painted,g.total)
 document.querySelector('.paint .meter').innerHTML='<progress max="100" value="'+progress+'"></progress><span>'+progress+'%</span>'
 $('undo').disabled=!g.history.length;$('redo').disabled=!g.future.length
 for(let el of $('palette').children){
 let j=+el.dataset.color
 el.classList.toggle('active',!g.erase&&g.color===j)
 el.classList.toggle('complete',!p.areas.some(([c],a)=>c===j&&left[a]))
 }
 $('eraser').style.color=g.erase?'#06f':'#595960'
}
function save(g){
 const k=key(g.b,g.p)
 const s=states[k]={colors:g.colors.slice(),at:Date.now(),pct:pct(g.painted,g.total),bits:pack(g.bits)}
 persist(k,s)
}
function change(g,i,on){
 const id=g.map[i],sign=on?1:-1
 g.bits[i>>3]^=1<<(i&7);g.painted+=sign;g.left[id]-=sign
 g.out[i]=on?paintedPixel(g,id):blankPixel(g,i)
}
function stroke(g,x,y){
 const {p,id}=g,r=prefs.size/2
 for(let yy=Math.max(0,Math.ceil(y-r));yy<=Math.min(p.h-1,y+r);yy++){
 const dx=Math.sqrt(Math.max(0,r*r-(yy-y)**2))
 for(let xx=Math.max(0,Math.ceil(x-dx));xx<=Math.min(p.w-1,x+dx);xx++){
 let i=yy*p.w+xx
 if(g.map[i]!==id||!!has(g.bits,i)!==g.erase)continue
 change(g,i,!g.erase);g.delta.push(i)
 }
 }
}
function finish(g,cancel=false){
 if(!g.id)return
 const id=g.id;g.id=0
 if(!g.delta.length)return
 if(cancel){for(let i of g.delta)change(g,i,g.erase);draw(g);return}
 if(!g.erase&&prefs.auto&&g.left[id]<=g.sizes[id]*.02)
 for(let i=0;i<g.map.length;i++)if(g.map[i]===id&&!has(g.bits,i)){change(g,i,true);g.delta.push(i)}
 g.history.push({indices:Uint32Array.from(g.delta),on:!g.erase})
 if(g.history.length>60)g.history.shift()
 g.delta=[];g.future=[];save(g);draw(g)
 if(g.total===g.painted)toast('Готово! Рисунок сохранён')
}
function undo(g,redo){
 finish(g)
 const a=(redo?g.future:g.history).pop()
 if(!a)return
 for(let i of a.indices)change(g,i,redo?a.on:!a.on)
 ;(redo?g.history:g.future).push(a);draw(g);save(g)
}
function controls(g){
 const stage=$('stage'),c=g.canvas,touches=new Map()
 let pen=null,scale=1,tx=0,ty=0,fit=1,start,gesture=false,last
 function transform(){
 const w=c.width*scale,h=c.height*scale
 tx=w<stage.clientWidth?(stage.clientWidth-w)/2:Math.min(0,Math.max(stage.clientWidth-w,tx))
 ty=h<stage.clientHeight?(stage.clientHeight-h)/2:Math.min(0,Math.max(stage.clientHeight-h,ty))
 c.style.transform='translate('+tx+'px,'+ty+'px) scale('+scale+')'
 }
 g.fit=()=>{fit=scale=Math.min(stage.clientWidth/c.width,stage.clientHeight/c.height);transform()}
 g.fit()
 const point=e=>{let b=stage.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]}
 const pos=([x,y])=>[(x-tx)/scale,(y-ty)/scale]
 function pair(){
 let [[x,y],[a,b]]=touches.values()
 return {mid:[(x+a)/2,(y+b)/2],distance:Math.max(1,Math.hypot(x-a,y-b))}
 }
 function zoom(z,origin,[x,y]){
 scale=Math.min(fit*8,Math.max(fit,z));tx=x-origin[0]*scale;ty=y-origin[1]*scale;transform()
 }
 stage.onwheel=e=>{e.preventDefault();let m=point(e);zoom(scale*Math.exp(-e.deltaY*.002),pos(m),m)}
 stage.onpointerdown=e=>{
 if(pen!==null||e.button!==0)return
 if(e.pointerType==='pen'){
  // Resting a hand must not turn a pen stroke into a pinch.
  e.preventDefault()
  clearTimeout(g.wrong)
  finish(g,true);touches.clear();gesture=false;pen=e.pointerId
 }
 if(touches.size>=2)return
 stage.setPointerCapture(e.pointerId);touches.set(e.pointerId,point(e))
 if(touches.size===2){
 clearTimeout(g.wrong);finish(g,true);gesture=true;let t=pair();start={...t,scale,origin:pos(t.mid)};return
 }
 let [x,y]=last=pos(point(e))
 if(x<0||y<0||x>=c.width||y>=c.height)return
 let id=g.map[Math.floor(y)*c.width+Math.floor(x)]
 // A tip landing on ink may start on the nearest matching pixel.
 if(pen!==null&&!id){
  let best=Math.min(12,5/scale)**2
  const r=Math.ceil(Math.sqrt(best))
  for(let j=Math.max(0,Math.floor(y)-r);j<=Math.min(c.height-1,y+r);j++)
   for(let i=Math.max(0,Math.floor(x)-r);i<=Math.min(c.width-1,x+r);i++){
    const a=g.map[j*c.width+i],d=(i+.5-x)**2+(j+.5-y)**2
    if(a&&d<=best&&(g.erase||g.p.areas[a][0]===g.color)){
     best=d;id=a;last=[i,j]
    }
   }
  ;[x,y]=last
 }
 if(!id)return
 if(!g.erase&&g.p.areas[id][0]!==g.color){
 g.wrong=setTimeout(()=>{if(game===g&&!gesture)toast('Здесь нужен цвет № '+g.labels[g.p.areas[id][0]])},120)
 return
 }
 g.id=id;g.delta=[];stroke(g,x,y);draw(g)
 }
 stage.onpointermove=e=>{
 if(!touches.has(e.pointerId))return
 touches.set(e.pointerId,point(e))
 if(gesture){
 if(touches.size===2){let t=pair();zoom(start.scale*t.distance/start.distance,start.origin,t.mid)}
 return
 }
 if(!g.id)return
 const [x,y]=pos(point(e)),[a,b]=last,len=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/(prefs.size*.24)))
 for(let j=1;j<=len;j++)stroke(g,a+(x-a)*j/len,b+(y-b)*j/len)
 last=[x,y]
 if(!g.queued)g.queued=requestAnimationFrame(()=>{g.queued=0;if(g===game)draw(g)})
 }
 stage.onpointerup=stage.onpointercancel=stage.onlostpointercapture=e=>{
 if(e.pointerId===pen)pen=null
 if(!touches.delete(e.pointerId))return
 if(!gesture)finish(g)
 if(!touches.size)gesture=false
 }
 stage.ondblclick=e=>e.preventDefault()
 stage.oncontextmenu=e=>e.preventDefault()
}
function swatch(el,v){
 el.style.background=v
 const lum=[1,3,5].reduce((s,k,j)=>s+[.299,.587,.114][j]*parseInt(v.slice(k,k+2),16),0)
 el.style.color=lum>145?'black':'white'
}
function pickColor(g,i,el){
 dlg.innerHTML='<div class="row"><h3>Цвет № '+g.labels[i]+'</h3>'+btn('close','Отмена')+'</div>'+
 '<div id="wheel"><i></i></div><label>Яркость<input id="value" type="range" min="0" max="255"></label>'+
 '<div class="row"><b id="sample"></b><input id="hex" maxlength="7" aria-label="HEX" spellcheck="false"></div>'+
 '<p>Изменятся все участки № '+g.labels[i]+' на этом рисунке, включая закрашенные.</p>'+
 '<div class="row"><button id="defaultColor">Исходный цвет</button><button class="primary" id="applyColor">Применить</button></div>'
 dlg.showModal()
 const wheel=$('wheel'),value=$('value'),hex=$('hex'),apply=$('applyColor')
 let h,s,color,pointer=null
 function update(){
  const v=+value.value
  const channel=n=>{
   const k=(n+h*6)%6
   return Math.round(v*(1-s*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0')
  }
  color='#'+[5,3,1].map(channel).join('')
  hex.value=color.toUpperCase();apply.disabled=false
  $('sample').style.background=color
  wheel.style.setProperty('--shade',1-v/255)
  wheel.firstChild.style.left=(50+50*s*Math.sin(h*2*Math.PI))+'%'
  wheel.firstChild.style.top=(50-50*s*Math.cos(h*2*Math.PI))+'%'
 }
 function load(v){
  const [r,g,b]=[1,3,5].map(k=>parseInt(v.slice(k,k+2),16))
  const m=Math.max(r,g,b),d=m-Math.min(r,g,b)
  h=d?((m===r?(g-b)/d:m===g?2+(b-r)/d:4+(r-g)/d)+6)%6/6:0
  s=m?d/m:0;value.value=m;update()
 }
 function move(e){
  if(e.pointerId!==pointer)return
  const rect=wheel.getBoundingClientRect(),x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2
  h=(1+Math.atan2(x,-y)/(2*Math.PI))%1
  s=Math.min(1,2*Math.hypot(x,y)/rect.width);update()
 }
 wheel.onpointerdown=e=>{
  if(pointer!==null)return
  pointer=e.pointerId;wheel.setPointerCapture(pointer);move(e)
 }
 wheel.onpointermove=move
 wheel.onlostpointercapture=e=>{if(pointer===e.pointerId)pointer=null}
 value.oninput=update
 hex.oninput=()=>{
  const v=hex.value.replace(/^#/,'')
  if(/^[a-f0-9]{6}$/i.test(v))load('#'+v)
  else apply.disabled=true
 }
 $('defaultColor').onclick=()=>load(g.p.colors[i])
 apply.onclick=()=>{
  dlg.close()
  if(color===g.colors[i].toLowerCase())return
  g.colors[i]=color;g.inks[i]=ink(color);g.tint=null
  swatch(el,color);save(g);draw(g)
 }
 load(g.colors[i])
}

async function openPage(k){
 const {b,p,s}=pages().find(x=>key(x.b,x.p)===k)
 const seq=++serial,img=await picture(p.image)
 if(seq!==serial)return
 prev=screen;screen='paint'
 const g=game=Object.assign(sheet(p,s,img),{b,history:[],future:[],erase:false})
 g.color=g.order[0]
 app.innerHTML='<header class="paint">'+btn('return',icon('back')+'<span>Галерея</span>','back','Назад')+'<b class="ellipsis">'+esc(p.name)+'</b>'+meter(0)+'<div class="flex"><button id="undo" aria-label="Отменить">'+icon('undo')+'</button><button id="redo" aria-label="Повторить">'+icon('redo')+'</button>'+ib('paintmenu','more','Действия')+'</div></header><div id="stage"></div><div class="tools"><div id="palette"></div><button id="eraser" aria-label="Ластик">'+icon('erase')+'</button><label>'+icon('pen')+'<input id="size" aria-label="Толщина" type="range" min="4" max="110" value="'+prefs.size+'"></label><label><span>Подсветка</span><input id="light" type="checkbox" aria-label="Подсветка"></label>'+ib('lightMode','gear','Тип подсветки')+ib('fit','fit','Во весь экран')+'</div>'
 $('stage').append(g.canvas)
 g.order.forEach(i=>{
 let el=document.createElement('button');el.className='swatch';el.dataset.color=i;el.textContent=g.labels[i];swatch(el,g.colors[i])
 el.title='Нажмите выбранный номер ещё раз, чтобы изменить цвет'
 el.onclick=()=>{
  finish(g)
  if(!g.erase&&g.color===i)return pickColor(g,i,el)
  g.color=i;g.erase=false;draw(g)
 }
 $('palette').append(el)
 })
 $('eraser').onclick=()=>{finish(g);g.erase=!g.erase;draw(g)}
 $('light').checked=prefs.light
 $('light').onchange=e=>{prefs.light=e.target.checked;persist('prefs',prefs);draw(g)}
 $('size').oninput=e=>{prefs.size=+e.target.value;persist('prefs',prefs)}
 $('undo').onclick=()=>undo(g,false);$('redo').onclick=()=>undo(g,true)
 controls(g);draw(g)
}
window.onresize=()=>game?.fit()
// Some pen taps on controls end with pointerup but no synthesized click.
// Prefer the native click, including keyboard activation and scrolling.
function penButtons(){
 let down,pending
 const button=e=>e.target.closest('button:not(:disabled)')
 document.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='pen'||e.button!==0)return
  pending=null
  down={id:e.pointerId,x:e.clientX,y:e.clientY,el:button(e)}
 },true)
 document.addEventListener('pointercancel',e=>{
  if(down?.id===e.pointerId)down=null
 },true)
 document.addEventListener('click',e=>{
  if(pending&&button(e)===pending.el){
   if(pending.sent&&e.isTrusted){e.preventDefault();e.stopImmediatePropagation()}
   pending=null
  }
 },true)
 document.addEventListener('pointerup',e=>{
  if(down?.id!==e.pointerId)return
  const tap=down;down=null
  if(!tap.el||tap.el!==button(e)||Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>9)return
  pending=tap
  setTimeout(()=>{
   if(pending!==tap||!tap.el.isConnected||dlg.open&&!dlg.contains(tap.el))return
   tap.el.click()
   tap.sent=true;pending=tap
   setTimeout(()=>{if(pending===tap)pending=null},350)
  },100)
 },true)
}
penButtons()
document.addEventListener('visibilitychange',()=>{if(document.hidden&&game)finish(game)})
$('file').onchange=e=>{let f=e.target.files[0];e.target.value='';importBook(f)}
const lightModes={gray:'Чёрно-белая',color:'Приглушённая цветная'}
function chooseLightMode(fromSettings){
 const options=Object.entries(lightModes).map(([mode,title])=>
  '<button class="lightOption" data-mode="'+mode+'" aria-pressed="'+(prefs.lightMode===mode)+'">'+
  '<span class="preview" aria-hidden="true"></span>'+title+'</button>').join('')
 modal('Тип подсветки',options)
 const back=()=>{dlg.close();if(fromSettings)settings()}
 if(fromSettings){
  dlg.querySelector('[data-a="close"]').onclick=e=>{e.stopPropagation();back()}
 }
 for(const option of dlg.querySelectorAll('[data-mode]')){
  option.onclick=()=>{
   prefs.lightMode=option.dataset.mode
   persist('prefs',prefs)
   if(game)draw(game)
   back()
  }
 }
}
function settings(){
 modal('Настройки','<label>Подсветка<input type="checkbox" id="highlight"></label>'+btn('lightMode:settings','Тип подсветки<span>'+lightModes[prefs.lightMode]+' ›</span>')+'<label>Завершать область при 98%<input type="checkbox" id="auto"></label><label>Размер цифр<select id="font"><option value="14">Мелкие</option><option value="18">Средние</option><option value="24">Крупные</option></select></label><p>Повторное нажатие на выбранный номер меняет его цвет на всём рисунке. При подсветке штрихи выбранного номера остаются цветными, а пустые участки — белыми. Остальные номера показаны серым или приглушёнными цветами. Отключите подсветку, чтобы увидеть все цвета.</p><p>Рисуйте одним пальцем или стилусом. Двумя пальцами можно увеличить и переместить рисунок.</p><p>Альбомы хранятся на устройстве. Для резервной копии откройте альбом и выберите «•••» → «Экспорт с прогрессом».</p>')
 for(let [id,k] of [['highlight','light'],['auto','auto'],['font','font']]){
 const el=$(id);if(id==='font')el.value=prefs[k];else el.checked=prefs[k]
 el.onchange=()=>{prefs[k]=id==='font'?+el.value:el.checked;persist('prefs',prefs);if(game){$('light').checked=prefs.light;draw(game)}}
 }
}
document.onclick=async e=>{
 const target=e.target.closest('[data-a]');if(!target)return
 const [a,k]=target.dataset.a.split(':')
 if(dlg.open)dlg.close()
 switch(a){
 case 'books':case 'home':case 'art':filter=0;show(a);break
 case 'import':$('file').click();break
 case 'book':current=books.find(t=>t.id===k);filter=0;show('album');break
 case 'open':await openPage(k);break
 case 'filter':filter=+k;show(screen);break
 case 'settings':settings();break
 case 'lightMode':chooseLightMode(k==='settings');break
 case 'return':finish(game);show(prev);break
 case 'fit':game.fit();break
 case 'paintmenu':modal(game.p.name,btn('png','Скачать PNG')+btn('settings','Настройки')+btn('reset','Начать заново','red'));break
 case 'png':draw(game,true);download(game.canvas.toDataURL(),game.p.id+'.png');draw(game);break
 case 'reset':if(confirm('Удалить все штрихи и вернуть исходные цвета рисунка?')){
 const id=key(game.b,game.p);delete states[id];persist(id,null);let back=prev;await openPage(id);prev=back
 }break
 case 'options':modal(current.name,'<p>'+current.pages.length+' стр. · Готово '+count(current)+'</p>'+btn('backup','Экспорт с прогрессом')+btn('resetbook','Сбросить прогресс','red')+(current.id!=='demo'?btn('remove','Удалить альбом','red'):''));break
 case 'backup':backup(current);break
 case 'remove':case 'resetbook':{
 const remove=a==='remove',book=k?books.find(b=>b.id===k):current
 if(!book||remove&&book.id==='demo')break
 const question=remove?'Удалить альбом «'+book.name+'» и весь его прогресс с этого устройства? Файл в «Файлах» останется.':'Сбросить прогресс всего альбома?'
 if(!confirm(question+' Действие необратимо.'))break
 const keys=book.pages.map(p=>key(book,p))
 if(remove)keys.push('book:'+book.id)
 try{await write(keys.map(k=>[k,null]))}
 catch{toast(remove?'Не удалось удалить альбом':'Не удалось сбросить прогресс');break}
 keys.forEach(k=>delete states[k])
 if(remove){
 books=books.filter(b=>b!==book)
 if(current===book)current=null
 if(screen==='books')listBooks($('search').value)
 else if(screen==='album'&&!current){filter=0;show('books')}
 toast('Альбом удалён')
 }else{filter=0;show('album')}
 break
 }
 }
}
async function boot(){
 const r=indexedDB.open('ksks-colors',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('data')
 db=await new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=no})
 const tx=db.transaction('data'),os=tx.objectStore('data'),keys=os.getAllKeys(),vals=os.getAll()
 await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no})
 keys.result.forEach((k,i)=>{
 const v=vals.result[i]
 if(k==='prefs')Object.assign(prefs,v)
 else if(k.startsWith('book:'))books.push(v)
 else states[k]=v
 })
 if(!books.some(b=>b.id==='demo'))books.push(await (await fetch('./demo.json')).json())
 show('home')
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>toast('Офлайн-режим недоступен'))
}
boot().catch(e=>{console.error(e);app.textContent='Не удалось загрузить данные. Проверьте доступ к хранилищу и подключение к интернету, затем обновите страницу.'})
