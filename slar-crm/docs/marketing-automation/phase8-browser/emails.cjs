// Phase 8 email campaign checks. Usage: emails.cjs <suffix>, with a new suffix for each run.
// The API needs MARKETING_EMAIL_ENABLED=true, MARKETING_DRY_RUN=true and an unsubscribe secret shared with this process.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');const {unsubscribeToken}=require('../../../backend/dist/marketing/services/unsubscribe');
const db=new PrismaClient(),L=M.library,E=M.mail,U=M.optOut,T=process.argv[2]||'A',B='/admin/marketing',name='8 campaign '+T,city='Mailpur'+T,scopeId='company';
const mail=n=>n+'.'+T.toLowerCase()+'@example.invalid';
const close=async p=>{await p.click('Close drawer');await p.drawerClosed()};
const open=async(p,n=name)=>{await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+JSON.stringify(n)+")",'open '+n);await sleep(500);await p.idle()};
const pick=async(p,label,text)=>p.fill(label,await p.until("[...(__field("+JSON.stringify(label)+")?.options??[])].find(o=>o.text.startsWith("+JSON.stringify(text)+"))?.value",'option '+text));
const has=async(p,t)=>(await p.rootText()).includes(t);
const status=(p,t)=>p.until("[...__root().querySelectorAll('[role=status]')].some(e=>__n(e.innerText)==="+JSON.stringify(t)+")",'status '+t).then(()=>true);
const figures=(p,g)=>p.ev("Object.fromEntries([...__root().querySelectorAll('[data-figures="+g+"] [data-count]')].map(e=>[e.dataset.count,+e.querySelector('dd').innerText]))");
const count=(k,n)=>E[k+(n===1?'_one':'_other')].replace('{{count}}',n);
const disabled=(p,t)=>p.ev('!!__btn('+JSON.stringify(t)+')?.disabled');
const crm=async()=>JSON.stringify([await db.solarProposal.findMany({orderBy:{id:'asc'}}),await db.invoice.findMany({orderBy:{id:'asc'}}),await db.stockItem.findMany({orderBy:{id:'asc'}}),await db.customer.count(),await db.lead.count()]);
async function seed(){
 const id=async e=>(await db.user.findUniqueOrThrow({where:{email:e+'@example.invalid'}})).id,admin=await id('admin'),reviewer=await id('reviewer'),now=Date.now(),by={scopeId,createdBy:admin};
 await db.marketingScope.upsert({where:{id:scopeId},create:{id:scopeId},update:{}});
 for(const n of ['asha','ravi','leaver','blocked','noconsent']){await db.rawLead.create({data:{name:'Test '+n,phone:'0000000000',email:mail(n),city,source:'MANUAL',status:'NEW'}});
  if(n!=='noconsent')await db.marketingConsent.create({data:{scopeId,email:mail(n),status:'GRANTED',source:'MANUAL:SIGNED_FORM',grantedAt:new Date(now-86400000)}})}
 await db.marketingAudience.create({data:{...by,name:'8 audience '+T,sources:['RAW_LEAD'],locations:[city]}});
 const day=new Date(now+86400000).toISOString().slice(0,10);
 await db.marketingEvent.create({data:{...by,name:'8 festival '+T,category:'FESTIVAL',year:+day.slice(0,4),eventDate:new Date(day),status:'VERIFIED',dateSource:'Synthetic',verifiedAt:new Date(),verifiedBy:admin}});
 const offer=(n,status)=>db.marketingPromotion.create({data:{...by,name:'8 '+n+' '+T,discountType:'PERCENTAGE',discountValue:5,startsAt:new Date(now-86400000),expiresAt:new Date(now+7*86400000),status}});
 const ok=await offer('offer','APPROVED');await offer('draft offer','DRAFT');
 await db.marketingApproval.create({data:{scopeId,promotionId:ok.id,revision:1,submittedBy:admin,reviewerId:reviewer,status:'APPROVED',submittedAt:new Date(now),reviewedAt:new Date(now+1000)}});
 await db.marketingTemplate.create({data:{...by,name:'8 template '+T,channel:'EMAIL',language:'en',category:'FESTIVAL_DISCOUNT',subject:'Happy {{festivalName}}',body:'<h1>Hello {{customerName}}</h1><p>{{discount}} off.</p>'}});
}
(async()=>{const b=await launch(),p=await b.page('admin'),r=await b.page('reviewer'),q=await b.page('public');try{
 await seed();const before=await crm();await Promise.all([p.login('admin'),r.login('reviewer')]);
 await p.go(B+'/emails');let t=await p.text();
 check('Page shows overview, setup and list',[E.metrics.title,E.config.title,E.newMail,M.emails].every(x=>t.includes(x)));
 const cfg=await p.ev("Object.fromEntries([...document.querySelectorAll('[data-config]')].map(e=>[e.dataset.config,__n(e.querySelector('dd').innerText)]))");
 check('Setup is read-only and makes no claim about the sender',cfg.providerKey===E.config.absent&&cfg.senderVerification===E.config.notChecked&&cfg.simulation===E.config.ready&&['live','queue','scheduling'].every(k=>cfg[k]===E.config.unavailable),cfg);
 // Create from a template with audience, event and approved offer
 await p.click(E.newMail);await sleep(500);await p.fill(E.name,name);await pick(p,E.audience,'8 audience '+T);await pick(p,E.event,'8 festival '+T);
 check('Only the approved offer can be selected',await p.ev("(()=>{const o=[...__field("+JSON.stringify(E.offer)+").options].map(o=>o.text);return o.includes('8 offer "+T+"')&&!o.includes('8 draft offer "+T+"')})()"));
 await pick(p,E.offer,'8 offer '+T);await p.clickEl("__root().querySelectorAll('input[name=source]')[1]",'template source');await pick(p,E.template,'8 template '+T);await p.click(E.save);
 await p.until("__n(__root().innerText).includes("+JSON.stringify(E.stageHelp.DRAFT)+")",'draft details');await p.idle();t=await p.rootText();
 check('Draft is saved with its links',[name,E.stage.DRAFT,'8 audience '+T,'8 festival '+T,'8 offer '+T,'Happy 8 festival '+T,'5% off.'].every(x=>t.includes(x)));
 check('Submission needs prepared recipients',await disabled(p,M.submitApproval));
 // Edit, with refused and corrected content
 await p.click(M.edit);await sleep(300);await p.fill(L.body,'<p onclick="x()">Hi</p>');await p.click(E.save);
 check('Unsafe content is refused',await p.until("__n([...__root().querySelectorAll('[role=alert]')].at(-1)?.innerText)",'alert')===L.body+': '+L.reason.UNSAFE_HTML);
 await p.fill(L.body,'<h1>Hello {{customerName}}</h1><p>{{discount}} off with <strong>{{companyName}}</strong></p>');await p.click(E.save);await p.until("__n(__root().innerText).includes("+JSON.stringify(M.revision+' 2')+")",'revision 2');await p.idle();check('Edit keeps a draft and raises the revision',await has(p,E.stage.DRAFT));
 const f=await p.ev("(()=>{const f=__root().querySelector('iframe');return{s:f.getAttribute('sandbox'),d:f.srcdoc}})()");
 check('Preview is sandboxed and has the opt-out text',f.s===''&&f.d.includes('Hello Sample Customer')&&f.d.includes('Unsubscribe')&&!/href|<script|src=/.test(f.d));await p.shot('email-draft');
 // Recipients
 await p.click(E.action.recipients);check('Preparation reports eligible and excluded people',await status(p,count('prepared',4).replace('{{excluded}}',1)));await p.idle();
 t=await p.rootText();check('Recipients are listed with masked addresses',(await p.ev("__root().querySelectorAll('[data-recipient]').length"))===4&&t.includes('***@example.invalid')&&!t.includes(mail('asha')));
 await p.clickEl("[...__root().querySelectorAll('[data-recipient]')].find(e=>/Test ravi/.test(e.innerText)).querySelector('button')",'preview ravi');await p.until("__root().querySelector('iframe')?.srcdoc.includes('Hello Test ravi')",'personal preview');check('Personal preview uses the name of that person',true);
 check('Preview and preparation create no delivery',await db.marketingDelivery.count({where:{campaign:{name}}})===0);
 await p.reload();await open(p);check('Draft and recipients persist after refresh',await has(p,E.recipientsNow.replace('{{total}}',4).replace('{{eligible}}',4).replace('{{excluded}}',0)));
 // Approval by someone else
 await p.click(M.submitApproval);await p.confirm(M);await p.until("__n(__root().innerText).includes("+JSON.stringify(E.stageHelp.PENDING_APPROVAL)+")",'pending');await p.idle();
 check('Pending campaign cannot be edited or run',!(await p.ev('!!__btn('+JSON.stringify(M.edit)+')||!!__btn('+JSON.stringify(E.action['dry-run'])+')'))&&(await p.ev("__root().querySelectorAll('[data-approval]').length"))===2);await p.shot('email-pending');
 await p.click(E.openApprovals);await p.idle();await p.click(name);await sleep(500);check('The submitter cannot decide',await has(p,M.independentReview)&&!(await p.ev('!!__btn('+JSON.stringify(M.approve)+')')));
 await r.go(B+'/approvals');
 for(const [x,part] of [[name,'campaign'],['Happy {{festivalName}}','content']]){await r.click(x);await sleep(500);await r.click(M.approve);await r.confirm(M);await r.drawerClosed();
  if(part==='campaign'){await p.go(B+'/emails');await open(p);check('One of two decisions is not enough',await has(p,E.stageHelp.PENDING_APPROVAL))}}
 await p.go(B+'/emails');await open(p);t=await p.rootText();check('Approved after both decisions',t.includes(E.stageHelp.APPROVED)&&!t.includes(E.dryRunDone));
 // One person opts out on the public page, another is suppressed, both after approval
 const person=await db.marketingRecipient.findFirstOrThrow({where:{email:mail('leaver'),campaign:{name}}}),token=unsubscribeToken(person),state=async n=>(await db.marketingConsent.findFirstOrThrow({where:{email:mail(n),scopeId}})).status;
 await q.go('/unsubscribe#'+token);t=await q.text();check('Opt-out page asks first and reveals nothing',t.includes(U.ask)&&!t.includes('@')&&!t.includes(name));await q.shot('unsubscribe');await sleep(500);check('Opening the page changes nothing',await state('leaver')==='GRANTED'&&!q.api.length);
 await q.click(U.confirm);await q.has(U.done);check('Confirmed opt-out is recorded',await state('leaver')==='UNSUBSCRIBED');await q.reload();await q.click(U.confirm);check('Repeating it gives the same answer',await q.has(U.done)&&await state('leaver')==='UNSUBSCRIBED');await q.shot('unsubscribe-done');
 const api='http://127.0.0.1:4001/api/marketing/public/unsubscribe/';await fetch(api+unsubscribeToken({...person,id:(await db.marketingRecipient.findFirstOrThrow({where:{email:mail('asha')}})).id}),{method:'POST'}).then(x=>check('A foreign signature is refused',x.status===400,x.status));
 await q.go('/unsubscribe#'+token.slice(0,-2)+(token.endsWith('AA')?'BB':'AA'));await q.click(U.confirm);check('An altered link is refused',await q.has(U.invalid));await q.go('/login');await q.go('/unsubscribe');check('An incomplete link shows no button',(await q.text()).includes(U.invalid)&&!(await q.ev('!!__btn('+JSON.stringify(U.confirm)+')')));
 await r.go(B+'/audiences');await r.clickEl("document.querySelectorAll('main [role=tab]')[1]",'consent tab');await r.fill(L.searchConsent,mail('leaver'));await r.idle();await r.click(mail('leaver'));await sleep(500);await r.idle();t=await r.rootText();check('Consent history names the opt-out link',t.includes(L.RECIPIENT_ACTION)&&t.includes(L.source.UNSUBSCRIBE_LINK));await close(r);
 await r.fill(L.searchConsent,mail('blocked'));await r.idle();await r.click(mail('blocked'));await sleep(500);await r.fill(L.change,'SUPPRESS');await r.fill(L.sourceLabel,'OTHER');await r.fill(L.evidence,'Synthetic suppression');await r.click(L.saveConsent);await r.confirm(M);await r.drawerClosed();
 // Dry run
 await p.reload();await open(p);check('Eligibility follows consent, the list does not change',await has(p,E.recipientsNow.replace('{{total}}',4).replace('{{eligible}}',2).replace('{{excluded}}',2)));
 await p.click(E.action['dry-run']);check('Dry run is reported as a simulation',await status(p,count('dryRunNote',4)));await p.idle();
 const d=await figures(p,'dryRun'),l=await figures(p,'live');check('Dry run excludes both people',JSON.stringify(d)===JSON.stringify({passed:2,failed:0,excluded:2,waiting:0}),d);check('Live figures stay at zero',Object.keys(l).length===6&&Object.values(l).every(x=>x===0),l);
 t=await p.rootText();check('Results name the reasons',t.includes(E.dryRunDone)&&t.includes(E.delivery.DRY_RUN_PASSED)&&t.includes(E.delivery.CANCELLED+' · '+L.UNSUBSCRIBED)&&t.includes(E.delivery.CANCELLED+' · '+L.SUPPRESSED));await p.shot('email-dry-run');
 await p.click(E.action['dry-run']);check('Repeating the dry run processes nobody',await status(p,count('dryRunNote',0)));
 await p.click(E.action.test);check('Test message is a simulation to the own address',await p.until("[...__root().querySelectorAll('[role=status]')].some(e=>__n(e.innerText).startsWith('Simulation only: a message for a***@example.invalid'))",'test note'));
 check('Live sending and scheduling are disabled',await disabled(p,E.liveSend)&&await disabled(p,E.schedule));
 const rows=await db.marketingDelivery.findMany({where:{campaign:{name}}});check('Only simulated rows are stored',rows.length===4&&rows.every(x=>x.mode==='DRY_RUN'&&!x.providerId&&!['PROVIDER_ACCEPTED','DELIVERED'].includes(x.status)));
 // Copy and cancel
 await p.click(L.duplicate);await p.fill(L.copyName,name+' copy');await p.click(L.saveCopy);await p.until("__n(__root().innerText).includes("+JSON.stringify(name+' copy')+")",'copy');await p.idle();t=await p.rootText();check('A copy is a new draft without recipients',t.includes(E.stageHelp.DRAFT)&&t.includes(E.noRecipients));
 await p.click(E.action.cancel);await p.fill(E.cancelReason,'Synthetic');await p.clickEl("__root().querySelector('form button[type=submit]')",'confirm cancel');await p.until("__n(__root().innerText).includes("+JSON.stringify(E.stageHelp.CANCELLED)+")",'cancelled');check('Cancelled campaign is closed',await has(p,'Synthetic'));await close(p);
 const listed=()=>p.ev("[...document.querySelectorAll('tbody button')].map(e=>__n(e.innerText)).filter(x=>x.startsWith("+JSON.stringify(name)+")).join()");
 await p.fill(L.status,'CANCELLED');await p.idle();const c=await listed();await p.fill(L.status,'APPROVED');await p.idle();check('Status filter',c===name+' copy'&&await listed()===name,[c,await listed()]);
 await p.go(B+'/audit-logs');t=await p.text();check('Audit history lists the campaign without addresses',[M.EMAIL_DRY_RUN_EXECUTED,M.EMAIL_TEST_PREPARED,M.EMAIL_CAMPAIGN_CANCELLED].every(x=>t.includes(x))&&!t.includes('@example.invalid'));
 await p.go(B+'/settings');check('Settings show the same setup status',(await p.text()).includes(E.config.title)&&(await p.text()).includes(E.config.notChecked));
 // Other owners and roles
 const {id}=await db.marketingCampaign.findFirstOrThrow({where:{name}});await r.logout();await r.login('dealer_admin');await r.go('/dealer/marketing/emails');t=await r.text();check('Dealer sees no company campaign',t.includes(E.newMail)&&!t.includes(name));
 const token2=await r.ev("JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken"),dealer=(await db.user.findUniqueOrThrow({where:{email:'dealer_admin@example.invalid'}})).dealerId;
 for(const [s,want] of [['dealer:'+dealer,404],['company',403]]){const x=await fetch('http://127.0.0.1:4001/api/marketing/emails/'+id+'?scopeId='+encodeURIComponent(s),{headers:{Authorization:'Bearer '+token2}});check('Dealer request with scope '+s.split(':')[0]+' is refused',x.status===want,x.status)}
 await r.go(B+'/emails');check('Dealer cannot open the company page',!(await r.text()).includes(E.newMail));await r.logout();await r.login('calling_staff');await r.go(B+'/emails');check('Other roles cannot open the page',!(await r.text()).includes(E.newMail));
 check('Proposals, invoices, stock and customers are unchanged',await crm()===before);
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,[...new Set([p,r,q].flatMap(x=>x.console).filter(x=>!/vite.svg/.test(x)))],[...new Set([p,r,q].flatMap(x=>x.bad))])}})();
