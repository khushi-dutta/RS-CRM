// Phase 7 audience and consent checks. Usage: audiences.cjs <suffix>, with a new suffix for each run.
// Uses the isolation, accounts and pacing of ../phase6b-browser/lib.cjs. Setup: report 55.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');const db=new PrismaClient();
const L=M.library,T=process.argv[2]||'A',city='Jaipur '+T,mail=n=>n+'.'+T.toLowerCase()+'@example.invalid',B='/admin/marketing',name='7 audience '+T;
const tab=(p,t)=>p.clickEl("[...document.querySelectorAll('main [role=tab]')].find(e=>__n(e.innerText)==="+JSON.stringify(t)+")",'tab '+t).then(()=>p.idle());
const tick=(p,label)=>p.fill(label,true);
const counts=async p=>{await p.until("!!__root().querySelector('[data-count=matched]')",'counts');await sleep(300);return p.ev("Object.fromEntries([...__root().querySelectorAll('[data-count]')].map(e=>[e.dataset.count,+e.querySelector('dd').innerText]))")};
const alertText=p=>p.until("__n(__root().querySelector('[role=alert]')?.innerText)",'alert');
async function seed(){
 const admin=await db.user.findUniqueOrThrow({where:{email:'admin@example.invalid'}}),dealer=await db.user.findUniqueOrThrow({where:{email:'dealer_admin@example.invalid'}});
 const raw=(n,email,x={})=>db.rawLead.create({data:{name:n,phone:'0000000000',email,city,source:'MANUAL',status:'NEW',...x}});
 const lead=async(n,email,status)=>{const r=await raw(n,null,{city:'Elsewhere',status:'CONVERTED'});await db.lead.create({data:{leadCode:'P7-'+r.id,rawLeadId:r.id,name:n,phone:'0000000000',email,city,assignedSalesperson:admin.id,zoneId:admin.zoneId,status}})};
 const customer=(n,email,status)=>db.customer.create({data:{customerCode:'P7-'+require('crypto').randomUUID(),name:n,phone:'0000000000',email,address:'Synthetic',city,pincode:'302001',zoneId:admin.zoneId,assignedSalesperson:admin.id,status,aadhaarNumber:'000011112222',electricityConsumerNo:'P7SECRET'}});
 await raw('Asha Synthetic',' '+mail('ASHA').toUpperCase()+' ',{status:'INTERESTED'});await raw('No Email',null);await raw('Bad Email','not-an-email');await raw('First Shared',mail('shared'));
 await lead('Asha Synthetic',mail('asha'),'WON');await lead('Later Withdrawn',mail('withdrawn'),'NEW');
 await customer('Asha Synthetic',mail('asha'),'COMPLETED');await customer('Second Shared',mail('shared'),'ACTIVE');await customer('Never Asked',mail('never'),'ACTIVE');await customer('Later Suppressed',mail('suppressed'),'ACTIVE');
 await raw('Dealer Only',mail('dealer'),{dealerId:dealer.dealerId});
}
const crm=async()=>JSON.stringify([await db.rawLead.findMany({orderBy:{id:'asc'}}),await db.lead.findMany({orderBy:{id:'asc'}}),await db.customer.findMany({orderBy:{id:'asc'}})]);
async function decide(p,email,operation,evidence){ // from the consent tab
 const open=await p.ev("!!__btn("+JSON.stringify(email)+")");
 if(open)await p.click(email);else await p.click(L.recordConsent);await sleep(500);await p.idle();
 if(!open)await p.fill(L.email,email);
 await p.ev("(()=>{const o=[...__field("+JSON.stringify(L.change)+").options].find(o=>o.text==="+JSON.stringify(L.operation[operation])+");window.__op=o?.value})()");
 const value=await p.ev('window.__op');if(!value)throw Error('operation not offered: '+operation);
 await p.fill(L.change,value);await p.fill(L.sourceLabel,'SIGNED_FORM');await p.fill(L.evidence,evidence);
 await p.click(L.saveConsent);await p.confirm(M);await p.drawerClosed();
}
(async()=>{await seed();const before=await crm(),people=await db.marketingRecipient.count(),sent=await db.marketingDelivery.count();const b=await launch();let p=await b.page('admin');try{
 await p.login('admin');await p.go(B);const kpi=async()=>{await p.until('__n(document.body.innerText).toLowerCase().includes('+JSON.stringify(L.count.audiences.toLowerCase())+')','audience count');await sleep(800);return p.ev("__n(document.querySelector('main').innerText)")};
 const actual=await db.marketingAudience.count({where:{scopeId:'company'}});const overview=await kpi();
 check('Overview shows the stored audience count',new RegExp(L.count.audiences+' '+actual+'\\b','i').test(overview),overview.match(new RegExp(L.count.audiences+'.{0,8}','i'))?.[0]);
 // Unsaved preview, source selection and creation
 await p.go(B+'/audiences');await p.click(L.newAudience);await sleep(500);await p.fill(L.name,name);await tick(p,L.RAW_LEAD);await tick(p,L.LEAD);
 check('Status filters follow the selected sources',await p.ev("[...__root().querySelectorAll('[data-statuses]')].map(e=>e.dataset.statuses).join()")==='RAW_LEAD,LEAD,CUSTOMER');
 await p.fill(L.locations,city);await p.click(L.previewTitle);let c=await counts(p);
 const expected={matched:10,RAW_LEAD:4,LEAD:2,CUSTOMER:4,missingEmail:1,invalidEmail:1,duplicateRecords:3,uniqueEmails:5,eligible:0,excluded:5,MISSING:5,UNKNOWN:0,WITHDRAWN:0,UNSUBSCRIBED:0,SUPPRESSED:0};
 const same=(x,y)=>Object.keys(y).every(k=>x[k]===y[k]);check('Unsaved preview: exact counts and nobody eligible without consent',same(c,expected),c);
 let t=await p.rootText();check('Preview hides full addresses and unrelated personal data',!t.includes(mail('asha'))&&!/000011112222|P7SECRET|302001/.test(t)&&t.includes('a***@example.invalid'));await p.shot('audience-preview');
 await p.click(L.saveAudience);await p.drawerClosed();check('Audience created',(await p.text()).includes(name));
 // Consent decisions through the interface
 await tab(p,L.consentTab);check('Consent rules are explained',(await p.text()).includes(L.consentInfo));
 await p.click(L.recordConsent);await sleep(400);await p.fill(L.email,mail('asha'));await p.fill(L.change,'GRANT');await p.fill(L.sourceLabel,'SIGNED_FORM');await p.fill(L.evidence,'short');
 check('Consent needs evidence',await p.ev('__btn('+JSON.stringify(L.saveConsent)+').disabled'));await p.click('Close drawer');await p.drawerClosed();
 const find=async v=>{await p.fill(L.searchConsent,v);await sleep(300);await p.idle()};
 const E='Synthetic signed form '+T;await find('.'+T.toLowerCase()+'@');
 for(const n of ['asha','withdrawn','suppressed'])await decide(p,mail(n),'GRANT',E);
 await decide(p,mail('withdrawn'),'WITHDRAW','Asked by phone to stop');await decide(p,mail('shared'),'UNSUBSCRIBE','Asked by email to stop');await decide(p,mail('suppressed'),'SUPPRESS','Repeated synthetic complaint');
 t=await p.text();check('Consent list shows each state',[L.GRANTED,L.WITHDRAWN,L.UNSUBSCRIBED,L.SUPPRESSED].every(x=>t.includes(x)));await p.shot('consent-list');
 check('Email addresses stay out of URLs',![...p.urls.values()].some(u=>/example\.invalid|%40/.test(u)));
 await p.click(mail('shared'));await sleep(500);await p.idle();check('Unsubscribed cannot be granted again',await p.ev("[...__field("+JSON.stringify(L.change)+").options].map(o=>o.value).filter(Boolean).join()")==='SUPPRESS');await p.click('Close drawer');await p.drawerClosed();
 await p.click(mail('suppressed'));await sleep(500);await p.idle();t=await p.rootText();check('Suppression reason and history shown',t.includes('Repeated synthetic complaint')&&t.includes(L.MANUAL_ASSERTION)&&t.includes(E)&&t.includes(L.recordedBy));await p.shot('consent-history');await p.click('Close drawer');await p.drawerClosed();
 // Persistence, breakdown, edit
 await p.reload();await p.click(name);c=await counts(p);
 check('Saved audience after refresh: consent breakdown',same(c,{...expected,eligible:1,excluded:4,MISSING:1,WITHDRAWN:1,UNSUBSCRIBED:1,SUPPRESSED:1}),c);
 await p.fill(L.outcome,'ELIGIBLE');await sleep(300);await p.idle();const rows=await p.ev("[...__root().querySelectorAll('ul li')].map(e=>__n(e.innerText))");
 check('One eligible person across three sources',rows.length===1&&rows[0].includes('Asha Synthetic')&&rows[0].includes([L.CUSTOMER,L.LEAD,L.RAW_LEAD].join(', ')),rows);await p.shot('audience-breakdown');
 await p.click(M.edit);await sleep(300);await p.fill(L.name,name+' edited');await p.fill(L.state.WON,true);await p.click(L.saveAudience);await p.drawerClosed();await p.reload();
 await p.fill(L.searchAudiences,T+' edited');await sleep(400);await p.idle();await p.click(name+' edited');c=await counts(p);check('Edited filter persists',c.LEAD===1&&c.matched===9,[c.LEAD,c.matched]);await p.click('Close drawer');await p.drawerClosed();
 await p.click(L.newAudience);await sleep(400);await p.fill(L.name,'invalid');await p.fill(L.locations,'x'.repeat(81));await p.click(L.saveAudience);t=await alertText(p);check('Invalid location names the field',t===L.locations+': '+L.reason.INVALID,t);await p.click('Close drawer');await p.drawerClosed();
 await p.go(B+'/audit-logs');t=await p.text();check('Audit history lists audience and consent changes',[M.AUDIENCE_UPDATED,M.SUPPRESSION_CHANGED].every(x=>t.includes(x))&&!t.includes('@example.invalid'));
 check('Previews leave CRM records, recipients and deliveries unchanged',await crm()===before&&await db.marketingRecipient.count()===people&&await db.marketingDelivery.count()===sent);
 // The same browser after a change of user, then dealer isolation
 await p.logout();await p.login('dealer_admin');await p.go('/dealer/marketing/audiences');t=await p.text();check('Dealer sees no company audience',!t.includes(name));
 await tab(p,L.consentTab);check('Dealer sees no company consent',!(await p.text()).includes('.'+T.toLowerCase()+'@'));
 await tab(p,L.audiencesTab);await p.click(L.newAudience);await sleep(400);await p.fill(L.name,'7 dealer '+T);await tick(p,L.RAW_LEAD);await tick(p,L.LEAD);await p.fill(L.locations,city);await p.click(L.previewTitle);c=await counts(p);
 check('Dealer preview counts only dealer records',c.matched===1&&c.RAW_LEAD===1&&c.eligible===0,c);await p.click(L.saveAudience);await p.drawerClosed();
 await p.go(B+'/audiences');check('Dealer cannot open the company page',!(await p.text()).includes(L.searchAudiences)&&!(await p.text()).includes(name));
 await p.logout();await p.login('dealer_staff');await p.go('/dealer/marketing/audiences');check('Dealer staff cannot open audiences',!(await p.text()).includes(L.newAudience));
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
