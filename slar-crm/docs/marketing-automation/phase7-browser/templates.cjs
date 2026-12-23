// Phase 7 template library checks. Usage: templates.cjs <suffix>, with a new suffix for each run.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');const db=new PrismaClient();
const L=M.library,T=process.argv[2]||'A',B='/admin/marketing',name='7 template '+T;
const close=async p=>{await p.click('Close drawer');await p.drawerClosed()};
const alertText=p=>p.until("__n([...__root().querySelectorAll('[role=alert]')].at(-1)?.innerText)",'alert');
const preview=async p=>{await p.click(L.showPreview);await p.until("!!__root().querySelector('[role=region]')||!!__root().querySelector('[role=alert]')",'preview');await sleep(400)};
const pick=async(p,label,text)=>{const v=await p.until("[...(__field("+JSON.stringify(label)+")?.options??[])].find(o=>o.text.startsWith("+JSON.stringify(text)+"))?.value",'option '+text);await p.fill(label,v)};
(async()=>{const b=await launch(),sent=await db.marketingDelivery.count();const p=await b.page('reviewer');try{
 await p.login('reviewer');await p.go(B+'/templates');await p.click(L.newTemplate);await sleep(500);
 await p.fill(L.name,name);await p.fill(L.subject,'Happy ');await p.click(L.variable.festivalName);
 check('Variable is inserted at the cursor',await p.ev('__field('+JSON.stringify(L.subject)+').value')==='Happy {{festivalName}}');
 // Unsafe or invalid content is refused with the field and reason
 for(const [body,reason] of [['<script>window.top.hacked=1</script>','UNSAFE_HTML'],['<img src="https://tracker.example.com/p.gif">','UNSAFE_HTML'],['<p onclick="alert(1)">x</p>','UNSAFE_HTML'],
  ['<a href="javascript:alert(1)">x</a>','UNSAFE_URL'],['<p>{{password}}</p>','UNKNOWN_VARIABLE'],['<p>{{customerName</p>','MALFORMED_VARIABLE'],['<p>open','UNBALANCED_HTML']]){
  await p.fill(L.body,body);await p.click(L.showPreview);const t=await alertText(p);await p.click(L.saveTemplate);await sleep(500);await p.idle();const s=await p.ev("[...__root().querySelectorAll('[role=alert]')].map(e=>__n(e.innerText))");
  check('Refused '+body,t===L.body+': '+L.reason[reason]&&s.length===2&&s.every(x=>x===t),t)}
 await p.fill(L.body,'<h1>Hello {{customerName}}</h1><p>Visit <a href="https://example.invalid/x">us</a></p>');await p.fill(L.ctaText,'Book now');await p.fill(L.ctaUrl,'{{bookingLink}}');check('Correcting the content clears the old error',!await p.ev("!!__root().querySelector('[role=alert]')"));
 await preview(p);const f=await p.ev("(()=>{const f=__root().querySelector('iframe');return{sandbox:f.getAttribute('sandbox'),src:f.srcdoc,inner:(()=>{try{return !!f.contentDocument}catch{return false}})()}})()");
 check('Email preview is sandboxed, without links or remote resources',f.sandbox===''&&!f.inner&&f.src.includes("default-src 'none'")&&f.src.includes('Hello Sample Customer')&&!/href|<script|src=/.test(f.src),f.src.slice(-150));
 let t=await p.rootText();check('Sample values are labelled and plain text is generated',t.includes(L.sampled)&&t.includes('Happy Sample Festival')&&t.includes('Book now: https://example.invalid/book'));await p.shot('template-email');
 await p.click(L.saveTemplate);await p.drawerClosed();check('Email template created',(await p.text()).includes(name));
 // Versions
 await p.click(name);await sleep(500);await p.idle();await p.click(M.edit);await sleep(300);check('Channel and language are fixed for a version',await p.ev('__field('+JSON.stringify(L.channel)+').disabled&&__field('+JSON.stringify(L.language)+').disabled'));
 await p.fill(L.body,'<p>Second version</p>');await p.click(L.saveVersion);await p.drawerClosed();await p.reload();await p.click(name);await sleep(500);await p.idle();t=await p.rootText();check('Edit adds version 2 after refresh',t.includes(L.version+' 2')&&t.includes('Second version'));
 await p.clickEl("[...__root().querySelectorAll('li button')].find(e=>__n(e.innerText)==="+JSON.stringify(L.version+' 1')+")",'version 1');await sleep(500);await p.idle();t=await p.rootText();
 check('Version 1 is unchanged and read-only',t.includes('Hello {{customerName}}')&&!(await p.ev('!!__btn('+JSON.stringify(M.edit)+')')));await p.shot('template-versions');await close(p);
 // Duplicate and archive
 await p.click(name);await sleep(500);await p.idle();await p.click(L.duplicate);await p.fill(L.copyName,name);await p.click(L.saveCopy);t=await alertText(p);check('Duplicate name is refused',t===L.duplicateError,t);
 await p.fill(L.copyName,name+' copy');await p.fill(L.language,'hi');await p.click(L.saveCopy);await p.drawerClosed();await p.fill(L.templateLanguage,'hi');await p.idle();check('Hindi copy listed by language filter',await p.ev("[...document.querySelectorAll('tbody button')].map(e=>__n(e.innerText)).filter(x=>x.endsWith("+JSON.stringify(T)+")||x.endsWith("+JSON.stringify(T+' copy')+")).join()")===name+' copy');await p.fill(L.templateLanguage,'');await p.idle();
 await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+JSON.stringify(name)+")",'original');await sleep(500);await p.idle();await p.click(M.archive);await p.confirm(M);await p.drawerClosed();
 const listed=()=>p.ev("[...document.querySelectorAll('tbody button')].map(e=>__n(e.innerText))");check('Archived template leaves the active list',!(await listed()).includes(name));await p.fill(L.status,'ARCHIVED');await p.idle();check('Archived filter lists it',(await listed()).includes(name));
 // Social caption with a selected event and offer
 await p.fill(L.status,'ACTIVE');await p.click(L.newTemplate);await sleep(500);await p.fill(L.name,'7 social '+T);await p.fill(L.channel,'INSTAGRAM');await p.fill(L.category,'FESTIVAL_DISCOUNT');
 check('Customer name is not offered for a public post',await p.ev("!__root().querySelector('[data-variable=customerName]')&&!__field("+JSON.stringify(L.subject)+")"));
 await p.fill(L.caption,'{{eventName}}: {{discount}} until {{validUntil}} {{offerCode}} <b>');await p.fill(L.hashtags,'Solar #सौर');await pick(p,L.previewEvent,'Fixture showcase');await pick(p,L.previewOffer,'Fixture percentage cap');await preview(p);
 t=await p.rootText();check('Caption uses scoped facts and warns before publishing',t.includes('Fixture showcase: 5% until')&&t.includes('[offerCode] <b>')&&t.includes('#Solar #सौर')&&t.includes(L.warning.EVENT_UNVERIFIED)&&t.includes(L.warning.OFFER_NOT_ACTIVE)&&t.includes(L.missingValues+': '+L.variable.offerCode),t.match(/Fixture showcase: .{0,90}/)?.[0]);await p.shot('template-social');
 await p.click(L.saveTemplate);await p.drawerClosed();await p.fill(L.channel,'INSTAGRAM');await p.idle();check('Channel filter',(await listed()).includes('7 social '+T)&&!(await listed()).includes(name+' copy'));
 t=await p.text();check('No send or publish control',!await p.ev("[...document.querySelectorAll('main button')].some(e=>/send|publish|schedule/i.test(e.innerText))"));
 await p.go(B+'/audit-logs');t=await p.text();check('Audit history lists template changes',[M.TEMPLATE_CREATED,M.TEMPLATE_REVISED,M.TEMPLATE_DUPLICATED,M.TEMPLATE_ARCHIVED].every(x=>t.includes(x))&&!t.includes('Second version'));
 await p.go(B);await p.until('__n(document.body.innerText).toLowerCase().includes('+JSON.stringify(L.count.templates.toLowerCase())+')','template count');await sleep(800);const n=await db.$queryRaw`SELECT count(*)::int n FROM (SELECT DISTINCT ON (name,channel,language) status FROM "MarketingTemplate" WHERE "scopeId"='company' ORDER BY name,channel,language,version DESC) x WHERE status='ACTIVE'`;t=await p.text();check('Overview shows the stored template count',new RegExp(L.count.templates+' '+n[0].n+'\\b','i').test(t),n[0].n);
 await p.logout();await p.login('dealer_admin');await p.go('/dealer/marketing/templates');check('Dealer sees no company template',!(await p.text()).includes('7 social '+T)&&(await p.text()).includes(L.newTemplate));
 check('No script ran and no delivery exists',await p.ev('window.hacked===undefined')&&await db.marketingDelivery.count()===sent);
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
