// Isolated Phase 6B browser checks. Synthetic accounts and loopback addresses only.
// Drives installed Chrome headless over the DevTools protocol, without extra packages.
// Setup and usage: report 47. Run one process per account: the API allows 100 requests a minute per user.
const {spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const port=process.env.BROWSER_API_PORT||'4001',base='http://127.0.0.1:'+(process.env.BROWSER_WEB_PORT||'3006'),shots=process.env.PHASE6B_SHOTS||path.join(os.tmpdir(),'phase6b-shots');
fs.mkdirSync(shots,{recursive:true});
const root=path.resolve(__dirname,'../../..');
const EN=require(root+'/frontend/src/i18n/locales/en.json').marketing,HI=require(root+'/frontend/src/i18n/locales/hi.json').marketing;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results=[],external=[];
function check(name,ok,info=''){results.push({name,ok:!!ok,info});console.log((ok?'PASS ':'FAIL ')+name+(info!==''?' :: '+(typeof info==='string'?info:JSON.stringify(info)):''))}
async function launch(){
 if(!/@127\.0\.0\.1:55439\/rs_crm_phase(?:[6789]|10|11|12b?|13b)_dashboard_test$/.test(process.env.DATABASE_URL??'')||!process.env.PHASE6_FIXTURE_PASSWORD)throw Error('Isolated Phase 6 environment required');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'p6b-'));
 const proc=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=0','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1','--window-size=1440,900','about:blank'],{stdio:'ignore'});
 const f=path.join(dir,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(f);i++)await sleep(100);await sleep(200);
 const [port,p]=fs.readFileSync(f,'utf8').split('\n');
 const ws=new WebSocket('ws://127.0.0.1:'+port+p.trim());await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
 let n=0;const wait=new Map(),pages=new Map();
 ws.onclose=()=>{for(const pending of wait.values())pending[1](Error('Chrome closed'));wait.clear()};
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const w=wait.get(m.id);wait.delete(m.id);m.error?w[1](Error(m.error.message)):w[0](m.result)}else pages.get(m.sessionId)?.on(m.method,m.params)};
 const send=(method,params={},sessionId)=>new Promise((r,j)=>{const id=++n;wait.set(id,[r,j]);ws.send(JSON.stringify({id,method,params,sessionId}))});
 async function page(name){
  const {browserContextId}=await send('Target.createBrowserContext');
  const {targetId}=await send('Target.createTarget',{url:'about:blank',browserContextId,width:1440,height:900});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const P=new Page(name,(m,a)=>send(m,a,sessionId));pages.set(sessionId,P);
  for(const d of ['Page','Runtime','Network','Log'])await P.s(d+'.enable');
  await P.s('Page.addScriptToEvaluateOnNewDocument',{source:helpers});
  await P.s('Emulation.setLocaleOverride',{locale:'en-IN'}).catch(()=>{});
  await P.view(1440,900);return P;
 }
 return {page,close:async()=>{try{await Promise.race([send('Browser.close'),sleep(2000)])}catch{}await sleep(500);try{proc.kill()}catch{}try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}};
}
const helpers=`(()=>{const vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'&&!e.closest('.ant-drawer-content-wrapper-hidden')};
const norm=s=>(s||'').replace(/\\s+/g,' ').trim();
window.__v=vis;window.__n=norm;
window.__root=()=>{const m=[...document.querySelectorAll('.ant-modal-content')].filter(vis);if(m.length)return m.at(-1);const d=[...document.querySelectorAll('.ant-drawer-open .ant-drawer-content')].filter(vis);return d.at(-1)||document};
window.__btn=(t,scope)=>{const r=scope==='doc'?document:__root();const all=[...r.querySelectorAll('button,a,[role=menuitem],[role=button]')].filter(vis);return all.find(e=>norm(e.innerText)===t||e.getAttribute('aria-label')===t)||all.find(e=>norm(e.innerText).startsWith(t))};
window.__field=(t)=>{const r=__root();const a=[...r.querySelectorAll('input,select,textarea')].filter(vis).find(e=>e.getAttribute('aria-label')===t);if(a)return a;
 const l=[...r.querySelectorAll('label')].filter(vis).find(l=>{const c=l.cloneNode(true);c.querySelectorAll('select,input,textarea').forEach(x=>x.remove());const s=norm(c.textContent);return s===t||s===t+' (IST)'});return l&&(l.querySelector('input,select,textarea')||(l.htmlFor&&document.getElementById(l.htmlFor)))};
})()`;
class Page{
 constructor(name,s){this.name=name;this.s=s;this.console=[];this.bad=[];this.urls=new Map();this.api=[]}
 // Stay under the API limit of 100 requests a minute per user
 async pace(){while(this.api.filter(t=>t>Date.now()-61000).length>65)await sleep(1000)}
 on(m,p){
  if(m==='Runtime.exceptionThrown')this.console.push('EXCEPTION '+(p.exceptionDetails.exception?.description||p.exceptionDetails.text).slice(0,300));
  if(m==='Runtime.consoleAPICalled'&&p.type==='error')this.console.push('error '+p.args.map(a=>a.value??a.description??'').join(' ').slice(0,300));
  if(m==='Log.entryAdded'&&p.entry.level==='error')this.console.push('log '+p.entry.text.slice(0,250)+' '+(p.entry.url||''));
  if(m==='Network.requestWillBeSent'){const u=p.request.url;this.urls.set(p.requestId,p.request.method+' '+u);if(u.includes(':'+port+'/api/'))this.api.push(Date.now());if(/^(https?|wss?):/.test(u)&&new URL(u).hostname!=='127.0.0.1'){external.push(this.name+' '+new URL(u).origin);this.console.push('EXTERNAL-ATTEMPT '+new URL(u).origin)}}
  if(m==='Network.responseReceived'&&p.response.status>=400)this.bad.push(p.response.status+' '+(this.urls.get(p.requestId)||'').replace(base,'').replace('http://127.0.0.1:'+port,'').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'ID'));
 }
 async ev(expr){const r=await this.s('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(this.name+' eval '+(r.exceptionDetails.exception?.description||r.exceptionDetails.text)+' in '+expr.slice(0,120));return r.result.value}
 async until(expr,label=expr,ms=12000){const end=Date.now()+ms;let last;while(Date.now()<end){try{last=await this.ev(expr);if(last)return last}catch(e){last=e.message}await sleep(120)}await this.shot('timeout-'+Date.now()).catch(()=>{});throw Error(this.name+' timeout: '+label)}
 async view(w,h,mobile=false){await this.s('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile});await this.s('Emulation.setTouchEmulationEnabled',{enabled:mobile});this.w=w}
 async go(p){await this.pace();await this.s('Page.navigate',{url:base+p});await sleep(300);await this.until("document.readyState==='complete'");await this.idle()}
 async reload(){await this.pace();await this.s('Page.reload');await sleep(500);await this.until("document.readyState==='complete'");await this.idle()}
 async idle(){const q="!document.querySelector('.ant-spin-spinning,[aria-busy=true]')&&document.querySelector('#root')?.innerText.trim().length>0&&!/Loading marketing data|"+HI.loading.replace(/…/,'')+"/.test(document.body.innerText)";for(let i=0,k=0;i<100&&k<4;i++){k=await this.ev(q).catch(()=>false)?k+1:0;await sleep(150)}}
 text(){return this.ev("__n(document.body.innerText)")}
 rootText(){return this.ev("__n(__root().innerText||document.body.innerText)")}
 has(t,ms){return this.until('__n(document.body.innerText).includes('+JSON.stringify(t)+')','text '+t,ms).then(()=>true)}
 async clickEl(expr,label){await this.pace();
  await this.until('!!('+expr+')',label);
  await this.ev('('+expr+").scrollIntoView({block:'center',inline:'center'})");await sleep(250);
  const r=await this.ev('(()=>{const e='+expr+';const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;const h=document.elementFromPoint(x,y);return{x,y,ok:!!h&&(e===h||e.contains(h)||h.contains(e)),dis:!!e.disabled,hit:h&&h.outerHTML.slice(0,100)}})()');
  if(r.dis)throw Error(this.name+' disabled: '+label);if(!r.ok)throw Error(this.name+' obscured: '+label+' by '+r.hit);
  for(const type of ['mouseMoved','mousePressed','mouseReleased'])await this.s('Input.dispatchMouseEvent',{type,x:r.x,y:r.y,button:type==='mouseMoved'?'none':'left',clickCount:type==='mouseMoved'?0:1});
  await sleep(300);
 }
 click(t,scope){return this.clickEl('__btn('+JSON.stringify(t)+(scope?','+JSON.stringify(scope):'')+')','button '+t)}
 async fill(label,value){const f='__field('+JSON.stringify(label)+')';await this.until('!!'+f,'field '+label);
  const kind=await this.ev(f+".tagName+':'+("+f+".type||'')");
  if(kind.startsWith('SELECT')||/date|checkbox/.test(kind)){
   if(/checkbox/.test(kind)){if(await this.ev(f+'.checked')!==value)await this.clickEl(f,label);return}
   await this.ev('(()=>{const e='+f+',v='+JSON.stringify(value)+";const P=e.tagName==='SELECT'?HTMLSelectElement:HTMLInputElement;Object.getOwnPropertyDescriptor(P.prototype,'value').set.call(e,v);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))})()");
   const got=await this.ev(f+'?.value')??value;if(got!==value)throw Error('select '+label+' = '+got+' wanted '+value);
  }else{await this.ev('(()=>{const e='+f+";e.scrollIntoView({block:'center'});e.focus();e.select()})()");
   if(value==='')await this.key('Backspace',8);else await this.s('Input.insertText',{text:value});
   const got=await this.ev(f+'.value');if(got!==value)throw Error('fill '+label+' = '+got)}
  await sleep(150);
 }
 async key(key,code){for(const type of ['rawKeyDown','keyUp'])await this.s('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:code})}
 async confirm(d=EN,label){await this.until("[...document.querySelectorAll('.ant-modal-content')].some(__v)",'confirm dialog');await sleep(300);await this.click(label||d.confirmAction);await this.until("![...document.querySelectorAll('.ant-modal-content')].some(__v)",'dialog closed');await sleep(300)}
 async drawerClosed(){await this.until("![...document.querySelectorAll('.ant-drawer-open .ant-drawer-content')].some(__v)",'drawer closed');await this.idle()}
 async shot(n){const {data}=await this.s('Page.captureScreenshot',{format:'jpeg',quality:70});fs.writeFileSync(path.join(shots,n+'.jpg'),Buffer.from(data,'base64'))}
 async login(role){await this.go('/login');
  for(const [id,v] of [['email',role+'@example.invalid'],['password',process.env.PHASE6_FIXTURE_PASSWORD]]){await this.clickEl("document.querySelector('#"+id+"')",id);await this.s('Input.insertText',{text:v})}
  await this.click('Continue to Workspace');await this.until("location.pathname!=='/login'",'login '+role);await this.idle()}
 async logout(){await this.clickEl("[...document.querySelectorAll('button[aria-label$=\"account menu\"]')].find(__v)",'account menu');await sleep(400);await this.click('Sign Out','doc');await this.until("location.pathname==='/login'",'logout');}
 overflow(){return this.ev(`(()=>{const w=document.documentElement.clientWidth;const out=[];if(document.documentElement.scrollWidth>w+1)out.push('page '+document.documentElement.scrollWidth+'>'+w);
  const r=__root();for(const e of r.querySelectorAll('button,input,select,textarea,h1,h2,h3,label,p')){if(!__v(e))continue;let a=e.parentElement,s=false;while(a&&a!==document.body){const o=getComputedStyle(a).overflowX;if((o==='auto'||o==='scroll')&&a.scrollWidth>a.clientWidth+1){s=true;break}a=a.parentElement}if(s)continue;const b=e.getBoundingClientRect();if(b.right>w+1||b.left<-1)out.push(e.tagName+' '+__n(e.innerText||e.getAttribute('aria-label')).slice(0,30)+' '+Math.round(b.left)+'-'+Math.round(b.right));else if(e.tagName==='BUTTON'&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflowX!=='visible')out.push('clipped '+__n(e.innerText).slice(0,30))}
  return out.slice(0,12)})()`)}
 contrast(){return this.ev(`(()=>{const P=s=>{const m=s.match(/[\\d.]+/g).map(Number);return{r:m[0],g:m[1],b:m[2],a:m[3]??1}};const mix=(f,b)=>({r:f.r*f.a+b.r*(1-f.a),g:f.g*f.a+b.g*(1-f.a),b:f.b*f.a+b.b*(1-f.a),a:1});const L=c=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b)};
  const bad=new Map();const w=document.createTreeWalker(__root()===document?document.querySelector('main'):__root(),4);while(w.nextNode()){const t=__n(w.currentNode.data),e=w.currentNode.parentElement;if(!t||!__v(e)||e.closest(':disabled')||e.tagName==='OPTION')continue;const stack=[];let op=1;for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);op*=+s.opacity;const c=P(s.backgroundColor);if(c.a>0){stack.push(c);if(c.a===1)break}}let bg={r:255,g:255,b:255,a:1};for(const c of stack.reverse())bg=mix(c,bg);const c0=P(getComputedStyle(e).color);c0.a*=op;const fg=mix(c0,bg);const a=L(fg),b=L(bg),k=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(k<3)bad.set(t.slice(0,40),+k.toFixed(2))}return [...bad].slice(0,12)})()`)}
}
module.exports={launch,check,results,external,sleep,EN,HI,base,shots};
