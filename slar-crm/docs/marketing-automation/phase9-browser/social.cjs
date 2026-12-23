// Phase 9 social post checks. Usage: social.cjs <suffix> <facebook|instagram>, with a new suffix for each run. Setup: report 71.
// The two parts can run at the same time: they use different accounts. The Instagram part waits for the connected accounts of the Facebook part.
// The API needs MARKETING_SOCIAL_ENABLED=true, MARKETING_DRY_RUN=true, an encryption key and a loopback object storage stand-in.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');
const db=new PrismaClient(),L=M.library,E=M.mail,S=M.socialPosts,part=process.argv[3]||'facebook',T=(process.argv[2]||'A')+part[0],[who,second]=part==='facebook'?['admin','reviewer']:['admin2','reviewer2'],B='/admin/marketing',scopeId='company',fb='9 facebook '+T,ig='9 instagram '+T,api='http://127.0.0.1:4001/api/';
const J=JSON.stringify,has=async(p,t)=>(await p.rootText()).includes(t),close=async p=>{await p.click('Close drawer');await p.drawerClosed()};
const open=async(p,n)=>{await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+J(n)+")",'open '+n);await p.until('__n(__root().innerText).includes('+J(S.liveHelp)+')','details '+n);await p.idle()};
const pick=async(p,label,text)=>p.fill(label,await p.until("[...(__field("+J(label)+")?.options??[])].find(o=>o.text.startsWith("+J(text)+"))?.value",'option '+text));
const wait=async(p,t)=>{await p.until('__n(__root().innerText||document.body.innerText).includes('+J(t)+')','text '+t);await p.idle();return true};
const disabled=(p,t)=>p.ev('!!__btn('+J(t)+')?.disabled'),shown=(p,t)=>p.ev('!!__btn('+J(t)+')');
const alertText=p=>p.until("__n([...__root().querySelectorAll('[role=alert]')].filter(__v).at(-1)?.innerText)",'alert');
const figures=(p,g)=>p.ev("Object.fromEntries([...document.querySelectorAll('[data-figures="+g+"] [data-count]')].map(e=>[e.dataset.count,+e.querySelector('dd').innerText]))");
const crm=async()=>J([await db.solarProposal.findMany({orderBy:{id:'asc'}}),await db.invoice.findMany({orderBy:{id:'asc'}}),await db.stockItem.findMany({orderBy:{id:'asc'}}),await db.customer.count(),await db.lead.count()]);
// Draws a real picture in the page and puts it into the file field, as a person would.
const attach=(p,type,w,h,name,colour)=>p.ev("(async()=>{const i=__root().querySelector('input[type=file]');let f;if("+J(type)+"==='fake')f=new File(['<svg onload=1>'],"+J(name)+",{type:'image/jpeg'});else{const c=document.createElement('canvas');c.width="+w+";c.height="+h+";const x=c.getContext('2d');x.fillStyle="+J(colour||'#0a6')+";x.fillRect(0,0,c.width,c.height);x.fillStyle='#fff';x.font='80px sans-serif';x.fillText('Synthetic "+T+"',60,"+Math.round(h/2)+");f=new File([await new Promise(r=>c.toBlob(r,"+J(type)+",.9))],"+J(name)+",{type:"+J(type)+"})}const d=new DataTransfer();d.items.add(f);i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()");
const choose=async(p,file)=>{await p.clickEl("[...__root().querySelectorAll('[data-media]')].find(e=>e.innerText.includes("+J(file)+")).querySelector('input')",'image '+file)};
const connect=async p=>{await p.click(S.connectMock);await wait(p,S.chooseAccounts)};
async function seed(){
 const id=async e=>(await db.user.findUniqueOrThrow({where:{email:e+'@example.invalid'}})).id,admin=await id(who),reviewer=await id(second),now=Date.now(),by={scopeId,createdBy:admin};
 await db.marketingScope.upsert({where:{id:scopeId},create:{id:scopeId},update:{}});const day=new Date(now+86400000).toISOString().slice(0,10);
 await db.marketingEvent.create({data:{...by,name:'9 festival '+T,category:'FESTIVAL',year:+day.slice(0,4),eventDate:new Date(day),status:'VERIFIED',dateSource:'Synthetic',verifiedAt:new Date(),verifiedBy:admin}});
 const offer=(n,status)=>db.marketingPromotion.create({data:{...by,name:'9 '+n+' '+T,discountType:'PERCENTAGE',discountValue:5,startsAt:new Date(now-86400000),expiresAt:new Date(now+7*86400000),status}});
 const ok=await offer('offer','APPROVED');await offer('draft offer','DRAFT');
 await db.marketingApproval.create({data:{scopeId,promotionId:ok.id,revision:1,submittedBy:admin,reviewerId:reviewer,status:'APPROVED',submittedAt:new Date(now),reviewedAt:new Date(now+1000)}});
 await db.marketingTemplate.create({data:{...by,name:'9 template '+T,channel:'FACEBOOK',language:'en',category:'FESTIVAL_DISCOUNT',body:'Happy {{festivalName}}! {{discount}} off '+T,branding:{hashtags:['#solar','#sun']}}});
 await db.marketingTemplate.create({data:{...by,name:'9 hindi '+T,channel:'INSTAGRAM',language:'hi',category:'FESTIVAL_GREETING',body:'{{festivalName}} की शुभकामनाएँ '+T,branding:{hashtags:['#सौर']}}});
}
async function approve(r,name,caption){await r.go(B+'/approvals');for(const x of [name,caption]){
 await r.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText).startsWith("+J(x)+"))",'approval '+x);await sleep(500);if(x===caption){await r.until("__root().querySelector('[data-preview] img')?.naturalWidth>0",'reviewer picture');
  if(name===fb){check('Reviewer sees the exact words, picture and destination',(await r.ev("__n(__root().querySelector('[data-preview]').innerText)")).includes('Synthetic Solar Page')&&await has(r,caption));await r.shot('social-review')}}
 await r.click(M.approve);await r.confirm(M);await r.drawerClosed()}}
const submit=async p=>{await p.click(M.submitApproval);await p.confirm(M)};
const listed=()=>p.ev("[...document.querySelectorAll('tbody button')].map(e=>__n(e.innerText)).filter(x=>x.endsWith("+J(T)+")||x.endsWith("+J(T+' copy')+")).sort().join()");
let p,t;
(async()=>{const b=await launch();p=await b.page(who);const r=await b.page(second);try{
 await seed();const before=await crm(),live=await db.marketingDelivery.count({where:{mode:'LIVE'}});await Promise.all([p.login(who),r.login(second)]);
 if(part==='facebook'){
 await p.go(B+'/social-posts');t=await p.text();check('Page states that real publishing is off',[S.liveOff,S.metrics,S.accounts,S.config.title,S.newPost].every(x=>t.includes(x)));
 const cfg=await p.ev("Object.fromEntries([...document.querySelectorAll('[data-config]')].map(e=>[e.dataset.config,__n(e.querySelector('dd').innerText)]))");
 check('Setup is read-only and claims nothing about Meta',cfg.app===S.config.absent&&cfg.review===S.config.notChecked&&cfg.encryption===S.config.present&&cfg.simulation===S.config.ready&&['live','queue','scheduling'].every(k=>cfg[k]===S.config.unavailable),cfg);
 // Accounts
 await connect(p);check('Sign-in answer leaves the address and history state',await p.ev("location.search===''&&!location.pathname.includes('callback')&&!JSON.stringify(history.state).includes('mock-code')"));
 check('Accounts are announced as synthetic',(await p.text()).includes(S.syntheticHelp));check('A Page without posting rights cannot be chosen',await p.ev("[...document.querySelectorAll('[data-found] input')].some(e=>e.disabled)"));
 for(const k of ['FACEBOOK','INSTAGRAM'])await p.clickEl("[...document.querySelectorAll('[data-found="+k+"] input')].find(e=>!e.disabled)",'choose '+k);
 await p.click(S.connectChosen);await p.until("document.querySelectorAll('[data-account]').length>=2&&!document.querySelector('[data-found]')",'connected');await p.idle();
 const rows=await p.ev("[...document.querySelectorAll('[data-account]')].map(e=>__n(e.innerText))");check('Both accounts are marked synthetic and for simulation only',rows.length===2&&rows.every(x=>!x.includes('marketing.')&&x.includes(S.synthetic)&&x.includes(S.state.MOCK_CONNECTED)&&x.includes(S.simulationOnly)),rows);
 await p.ev("document.querySelector('[data-account]').scrollIntoView({block:'center'})");await p.shot('social-accounts');await p.reload();check('Accounts persist after refresh',await p.ev("document.querySelectorAll('[data-account]').length")===2);
 await p.go('/marketing/social-posts/callback?state='+'A'.repeat(43)+'&code=mock-code');await sleep(500);await p.idle();check('A forged answer is refused',await p.until("[...document.querySelectorAll('[role=alert]')].some(e=>__n(e.innerText)==="+J(S.error.CONNECTION_INVALID)+")",'refused answer',5000));
 const cred=await db.marketingSocialCredential.findMany({where:{scopeId}});check('Credentials are stored only in sealed form',cred.length===2&&!cred.some(c=>Object.values(c).some(v=>Buffer.isBuffer(v)?v.toString('latin1').includes('mock-token'):String(v).includes('mock-token'))));
 // Facebook draft
 await p.go(B+'/social-posts');await p.click(S.newPost);await sleep(500);await p.fill(S.name,fb);await pick(p,S.account,'Synthetic Solar Page');await pick(p,E.template,'9 template '+T);await p.click(S.useTemplate);
 check('Template fills the composer',await p.ev("__root().querySelector('[name=caption]').value")==='Happy {{festivalName}}! {{discount}} off '+T);
 await pick(p,E.event,'9 festival '+T);check('Only the approved offer can be selected',await p.ev("(()=>{const o=[...__field("+J(E.offer)+").options].map(o=>o.text);return o.includes('9 offer "+T+"')&&!o.includes('9 draft offer "+T+"')})()"));await pick(p,E.offer,'9 offer '+T);
 await attach(p,'fake',0,0,'photo.jpg');await p.click(S.upload);check('A file that is not a picture is refused',/^(Image|Image file): /.test(await alertText(p)),await alertText(p));
 await attach(p,'image/png',1200,800,'wide-'+T+'.png','#246');await p.fill(S.altText,'Synthetic wide picture '+T);await p.click(S.upload);await p.until("[...__root().querySelectorAll('[data-media] input')].find(e=>e.checked)?.closest('[data-media]').innerText.includes('wide-"+T+".png')",'png saved');
 await attach(p,'image/jpeg',1080,1080,'square-'+T+'.jpg','#a50');await p.fill(S.altText,'Synthetic square picture '+T);await p.click(S.upload);await p.until("[...__root().querySelectorAll('[data-media] input')].find(e=>e.checked)?.closest('[data-media]').innerText.includes('square-"+T+".jpg')",'jpeg saved');await p.shot('social-composer');
 await choose(p,'wide-'+T+'.png');await p.click(E.save);await wait(p,S.stageHelp.DRAFT);await p.until("__root().querySelector('[data-preview=FACEBOOK] img')?.naturalWidth>0",'picture');
 t=await p.ev("__root().querySelector('[data-preview]').innerText");check('Facebook preview shows filled text, hashtags and account',['Happy 9 festival '+T+'! 5% off '+T,'#solar #sun','Synthetic Solar Page',S.synthetic].every(x=>t.includes(x)),t);
 check('Picture comes from the page itself, not from the storage',await p.ev("__root().querySelector('[data-preview] img').src.startsWith('blob:')"));await p.shot('social-facebook-draft');
 await p.click(M.edit);await sleep(300);await p.fill(S.callToAction,'Visit https://example.invalid/book');await p.click(E.save);await wait(p,M.revision+' 2');await p.reload();await open(p,fb);check('Edited draft persists after refresh',await has(p,'Visit https://example.invalid/book')&&await has(p,M.revision+' 2'));
 await submit(p);await wait(p,S.stageHelp.PENDING_APPROVAL);check('Pending post cannot be edited or run',!await shown(p,M.edit)&&!await shown(p,S.startDryRun)&&await disabled(p,S.publish)&&await disabled(p,E.schedule));
 await p.click(E.openApprovals);await p.idle();await p.click(fb);await sleep(500);check('The submitter cannot decide',await has(p,M.independentReview)&&!await shown(p,M.approve));
 await approve(r,fb,'Happy 9 festival '+T);await p.go(B+'/social-posts');await open(p,fb);check('Approved after both decisions',await has(p,S.stageHelp.APPROVED));
 await p.click(S.startDryRun);await wait(p,S.dryRunNote.DRY_RUN_PASSED);check('Facebook simulation passes and cannot be repeated',!await shown(p,S.startDryRun)&&await p.ev("__root().querySelector('[data-result=dryRun]').innerText.includes("+J(S.delivery.DRY_RUN_PASSED)+")&&__root().querySelector('[data-result=live]').innerText.includes("+J(S.noAttempt)+")&&!__root().querySelector('[data-result] a')"));await p.shot('social-facebook-result');await close(p);
 // A failing answer, on a copy
 await open(p,fb);await p.click(L.duplicate);await p.fill(L.copyName,fb+' copy');await p.click(L.saveCopy);await wait(p,fb+' copy');await wait(p,S.stageHelp.DRAFT);check('A copy needs a new approval',await shown(p,M.submitApproval));
 await submit(p);await wait(p,S.stageHelp.PENDING_APPROVAL);await approve(r,fb+' copy','Happy 9 festival '+T);await p.go(B+'/social-posts');await open(p,fb+' copy');await p.fill(S.simulate,'UNCERTAIN');await p.click(S.startDryRun);await wait(p,S.dryRunNote.FAILED);
 check('An unclear simulated answer is a failure with its reason and no retry',await has(p,S.code.UNCERTAIN)&&!await shown(p,S.startDryRun)&&!await shown(p,S.checkAgain));await p.shot('social-failure');
 await p.click(S.cancelPost);await p.fill(E.cancelReason,'Synthetic');await p.clickEl("__root().querySelector('form button[type=submit]')",'confirm cancel');await wait(p,S.stageHelp.CANCELLED);check('Cancelled post keeps its result',await has(p,S.code.UNCERTAIN));await close(p);
 const l=await figures(p,'live'),d=await figures(p,'dryRun');check('Simulated and live figures are separate',Object.keys(l).length===3&&Object.values(l).every(x=>x===0)&&d.passed>=1&&d.failed>=1&&d.attempts>=d.passed+d.failed,{l,d});
 await p.fill(L.status,'CANCELLED');await p.idle();const f2=await listed();await p.fill(L.status,'');await p.fill(S.search,fb);await p.idle();await sleep(400);const f3=await listed();check('Status and search filters',f2===fb+' copy'&&f3===[fb,fb+' copy'].join(),[f2,f3]);
 await p.go(B+'/audit-logs');t=await p.text();check('Audit history lists the steps without contents',[M.SOCIAL_DRY_RUN_PASSED,M.SOCIAL_DRY_RUN_FAILED,M.SOCIAL_POST_SUBMITTED].every(x=>t.includes(x))&&!/mock[-_]|Happy 9/.test(t));
 }else{
 for(let i=0;await db.marketingSocialAccount.count({where:{scopeId,status:'CONNECTED'}})<2;i++){if(i>60)throw Error('No connected accounts');await sleep(1000)}
 await p.go(B+'/social-posts');
 // Instagram draft in Hindi
 await p.click(S.newPost);await sleep(500);await p.fill(S.name,ig);await p.fill(S.platform,'INSTAGRAM');await pick(p,S.account,'synthetic_solar');await pick(p,E.template,'9 hindi '+T);await p.click(S.useTemplate);await pick(p,E.event,'9 festival '+T);
 await attach(p,'image/png',1200,800,'wide-'+T+'.png','#246');await p.fill(S.altText,'Synthetic wide picture '+T);await p.click(S.upload);await p.until("[...__root().querySelectorAll('[data-media] input')].find(e=>e.checked)?.closest('[data-media]').innerText.includes('wide-"+T+".png')",'png saved');
 check('Unsuitable picture is marked for Instagram',await p.ev("[...__root().querySelectorAll('[data-media]')].find(e=>e.innerText.includes('wide-"+T+".png')).innerText.includes("+J(S.reason.JPEG_ONLY)+")"));
 await choose(p,'wide-'+T+'.png');await p.click(E.save);await wait(p,S.stageHelp.DRAFT);await p.until("!!__root().querySelector('[data-problems]')",'problems');check('Preview names the picture problem',(await p.ev("__root().querySelector('[data-problems]').innerText")).includes(S.reason.JPEG_ONLY));
 await submit(p);await p.until("[...__root().querySelectorAll('[role=alert]')].some(e=>e.innerText.includes("+J(S.reason.JPEG_ONLY)+")&&!e.matches('[data-problems]'))",'refusal');check('Submission with an unsuitable picture is refused',await has(p,S.stageHelp.DRAFT));
 await p.click(M.edit);await sleep(300);await attach(p,'image/jpeg',1080,1080,'square-'+T+'.jpg','#a50');await p.fill(S.altText,'Synthetic square picture '+T);await p.click(S.upload);await p.until("[...__root().querySelectorAll('[data-media] input')].find(e=>e.checked)?.closest('[data-media]').innerText.includes('square-"+T+".jpg')",'jpeg saved');await p.click(E.save);await wait(p,M.revision+' 2');await p.until("__root().querySelector('[data-preview=INSTAGRAM] img')?.naturalWidth===1080",'square picture');t=await p.ev("__root().querySelector('[data-preview]').innerText");check('Instagram preview shows Hindi text',t.includes('9 festival '+T+' की शुभकामनाएँ '+T)&&t.includes('#सौर'));await p.shot('social-instagram-draft');
 await submit(p);await wait(p,S.stageHelp.PENDING_APPROVAL);await approve(r,ig,'9 festival '+T+' की');await p.go(B+'/social-posts');await open(p,ig);
 await p.fill(S.simulate,'PROCESSING');await p.click(S.startDryRun);await wait(p,S.dryRunNote.PROCESSING);check('Instagram simulation waits for the picture',await shown(p,S.checkAgain));await p.fill(S.simulate,'SUCCESS');await p.click(S.checkAgain);await wait(p,S.dryRunNote.DRY_RUN_PASSED);check('Instagram simulation then passes',true);await p.shot('social-instagram-result');await close(p);
 await p.fill(S.platform,'INSTAGRAM');await p.idle();const f1=await listed();check('Platform filter',f1===ig,f1);
 await p.go(B+'/settings');check('Settings show the social setup',(await p.text()).includes(S.config.title));await p.go(B);check('Overview still opens',(await p.text()).includes(M.heading));
 await p.go(B+'/emails');check('Social posts do not appear among emails',!(await p.text()).includes(ig));
 }
 const D=await db.marketingDelivery.findMany({where:{campaign:{name:{in:[fb,ig,fb+' copy']}}}});check('Only simulated attempts are stored',D.length===(part==='facebook'?2:1)&&D.every(x=>x.mode==='DRY_RUN'&&!['PUBLISHED','UNCERTAIN'].includes(x.status))&&await db.marketingDelivery.count({where:{mode:'LIVE'}})===live);
 check('Proposals, invoices, stock and customers are unchanged',await crm()===before);
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,[...new Set([p,r].flatMap(x=>x.console).filter(x=>!/vite.svg/.test(x)))],[...new Set([p,r].flatMap(x=>x.bad))])}})();
