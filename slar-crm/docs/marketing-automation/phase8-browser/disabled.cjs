// Phase 8 switches. Usage: disabled.cjs <email|marketing>
// email: API with MARKETING_EMAIL_ENABLED=false. marketing: API with MARKETING_ENABLED=false. Run emails.cjs first.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');const {unsubscribeToken}=require('../../../backend/dist/marketing/services/unsubscribe');
const db=new PrismaClient(),E=M.mail,mode=process.argv[2],api='http://127.0.0.1:4001/api/';
(async()=>{const b=await launch();try{const p=await b.page('admin');await p.login('admin');await p.go('/admin/marketing/emails');
 const token=await p.ev("JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken");
 const call=(method,path,body)=>fetch(api+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
 const campaign=await db.marketingCampaign.findFirstOrThrow({where:{name:{startsWith:'8 campaign'},status:'APPROVED'}}),v={revision:campaign.revision,updatedAt:campaign.updatedAt},count=()=>db.marketingDelivery.count(),before=await count();
 if(mode==='email'){
  await p.fill(M.library.status,'APPROVED');await p.idle();await p.clickEl("document.querySelector('tbody button')",'campaign');await sleep(500);await p.idle();
  const off=t=>p.ev('!!__btn('+JSON.stringify(t)+')?.disabled');check('Dry run and test message are disabled',await off(E.action['dry-run'])&&await off(E.action.test)&&(await p.rootText()).includes(E.simulationOff));check('Live controls stay disabled',await off(E.liveSend)&&await off(E.schedule));await p.shot('email-switch-off');
  for(const a of ['dry-run','test']){const x=await call('POST','marketing/emails/'+campaign.id+'/'+a+'?scopeId=company',a==='test'?{}:v);check(a+' returns 503',x.status===503,x.status)}
 }else{
  const t=await p.text();check('Page shows disabled and no campaign',t.includes(M.disabled)&&!t.includes('8 campaign'));check('No marketing menu',!await p.ev("[...document.querySelectorAll('nav button')].some(e=>e.getAttribute('aria-label')==="+JSON.stringify(M.emails)+")"));
  for(const [m,x] of [['GET',''],['GET','/metrics'],['GET','/configuration'],['POST',''],['POST','/'+campaign.id+'/dry-run']]){const r=await call(m,'marketing/emails'+x+'?scopeId=company',m==='POST'?v:undefined);check(m+' emails'+x.replace(campaign.id,'ID')+' returns 503',r.status===503,r.status)}
 }
 const person=await db.marketingRecipient.findFirstOrThrow({where:{campaignId:campaign.id,email:{startsWith:mode==='email'?'asha':'ravi'}}}),q=await b.page('public');
 await q.go('/unsubscribe#'+unsubscribeToken(person));await q.click(M.optOut.confirm);await q.has(M.optOut.done);check('Opt-out works while this switch is off',(await db.marketingConsent.findFirstOrThrow({where:{email:person.email,scopeId:'company'}})).status==='UNSUBSCRIBED');
 const h=await fetch(api+'marketing/webhooks/sendgrid/any',{method:'POST',headers:{'Content-Type':'application/json'},body:'[]'});check('Unsigned provider event is refused',h.status===401,h.status);
 check('No delivery was added',await count()===before);
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external)}})();
