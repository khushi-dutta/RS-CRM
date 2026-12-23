const {launch,check,results,external,sleep,EN:E}=require('./lib.cjs');const {PrismaClient}=require('@prisma/client');const db=new PrismaClient();
const T=process.argv[2]||'A';const N=x=>'6B review '+x+T;
const row=(p,name)=>p.ev("(()=>{const r=[...document.querySelectorAll('tbody tr')].find(r=>__n(r.innerText).includes("+JSON.stringify(name)+"));return r?__n(r.innerText):''})()");
const alertText=async p=>{await p.until("!!__root().querySelector('[role=alert]')",'alert');return p.ev("__n(__root().querySelector('[role=alert]').innerText)")};
const btn=(p,t)=>p.ev('!!__btn('+JSON.stringify(t)+')');
const open=async(p,n)=>{await p.click(n);await sleep(500)};const shut=async p=>{await p.click('Close drawer');await p.drawerClosed()};
async function counts(p,label){await p.go('/admin/marketing');const now=new Date();
 const active=await db.marketingPromotion.count({where:{scopeId:'company',status:{in:['APPROVED','ACTIVE']},startsAt:{lte:now},expiresAt:{gt:now}}}),pending=await db.marketingApproval.count({where:{scopeId:'company',status:'PENDING'}});
 const t=(await p.text()).toUpperCase();const g=k=>t.match(new RegExp(E[k].toUpperCase()+' (\\S+)'))?.[1];check('Overview counts match stored data '+label,g('active')===String(active)&&g('pending')===String(pending),{shown:[g('active'),g('pending')],stored:[active,pending]});
 return g}
(async()=>{const b=await launch();const [a,r,r2]=[await b.page('admin'),await b.page('reviewer'),await b.page('reviewer')];try{
 await Promise.all([a.login('admin'),r.login('reviewer'),r2.login('reviewer')]);
 let g=await counts(a,'before');check('Unbuilt metrics show no figures',['total','scheduled','sent','published'].every(k=>g(k)==='—'));
 check('Overview shows upcoming events',/Fixture (showcase|company)/.test(await a.text()));await a.shot('overview');
 for(const [label,path] of [['Festival Calendar','calendar'],['Promotions','promotions'],['Discounts','discounts'],['Approvals','approvals']]){await a.click(label,'doc');await a.idle();check('Menu opens '+label,await a.ev('location.pathname')==='/admin/marketing/'+path&&!/denied|Could not/.test(await a.text()))}
 await a.go('/admin/marketing/discounts');
 for(const x of ['R','P','C']){await a.click(E.newDiscount);await sleep(500);await a.fill(E.offerName,N(x));await a.fill(E.discountValue,'10000');if(x==='R')await a.fill(E.code,'REV6B'+T);await a.click(E.saveOffer);await a.confirm();await a.drawerClosed();
  await open(a,N(x));await a.click(E.submitApproval);await a.confirm();await a.drawerClosed()}
 check('Submitted offers show Pending approval',(await Promise.all(['R','P','C'].map(x=>row(a,N(x))))).every(t=>t.includes('Pending approval')));
 await open(a,N('R'));check('Pending offer cannot be edited or archived',!(await btn(a,E.edit))&&!(await btn(a,E.archive))&&!(await btn(a,E.submitApproval)));await shut(a);
 await a.go('/admin/marketing/approvals');check('Pending queue lists the requests',!!(await row(a,N('R')))&&!!(await row(a,N('P'))),await row(a,N('R')));
 await open(a,N('R'));check('Submitter cannot approve or reject own offer',(await a.rootText()).includes(E.independentReview)&&!(await btn(a,E.approve))&&!(await btn(a,E.reject)));await a.shot('approval-self');await shut(a);
 await Promise.all([r.go('/admin/marketing/approvals'),r2.go('/admin/marketing/approvals')]);
 await open(r,N('R'));let t=await r.rootText();check('Reviewer sees details and controls',t.includes('10000')&&t.includes(N('R'))&&await btn(r,E.approve)&&await btn(r,E.reject),t.slice(0,300));await r.shot('approval-review');
 await r.click(E.reject);check('Rejection needs a reason',(await alertText(r))===E.reasonRequired);
 await r.fill(E.comments,'Synthetic: lower the amount');await r.click(E.reject);await r.confirm();await r.drawerClosed();check('Rejected request leaves the pending queue',!(await row(r,N('R'))));
 await Promise.all([open(r,N('C')),open(r2,N('C'))]);
 await r2.click(E.approve);await r2.confirm();await r2.drawerClosed();
 await r.click(E.approve);await r.confirm();check('Second decision on the same request is refused',(await alertText(r))===E.conflict,await alertText(r));await shut(r);
 await r.reload();await open(r,N('P'));await r.click(E.approve);await r.confirm();await r.drawerClosed();
 await r.fill(E.status,'');await r.idle();check('History shows decisions',/Rejected/.test(await row(r,N('R')))&&/Approved/.test(await row(r,N('P')))&&/Approved/.test(await row(r,N('C'))));
 await r.reload();await r.fill(E.status,'REJECTED');await r.idle();await open(r,N('R'));t=await r.rootText();check('History persists after refresh with the reason, and no controls',t.includes('Synthetic: lower the amount')&&!(await btn(r,E.approve)),t.slice(0,260));await shut(r);
 await a.go('/admin/marketing/discounts');check('Approved offers are Active, rejected is Rejected',/Active/.test(await row(a,N('P')))&&/Rejected/.test(await row(a,N('R'))));
 await open(a,N('P'));await a.click(E.calculate);await a.until("__n(__root().innerText).includes('"+E.final+"')",'calc');t=await a.rootText();check('Approved offer is Eligible at ₹2,90,000',t.includes('₹2,90,000.00')&&/ Eligible( |$)/.test(t.slice(t.lastIndexOf(E.final))),t.slice(-120));await shut(a);
 await open(a,N('R'));t=await a.rootText();check('Submitter sees the rejection reason',t.includes('Synthetic: lower the amount'));check('Rejected offer cannot be resubmitted unchanged',!(await btn(a,E.submitApproval)));
 await a.click(E.replaceOffer);await sleep(300);check('Revision form explains replacement and clears the code',(await a.rootText()).includes(E.replacementHelp)&&await a.ev("__field('"+E.code+"').value===''"));
 await a.fill(E.offerName,N('V2 '));await a.fill(E.discountValue,'8000');await a.click(E.saveOffer);await a.confirm();await a.drawerClosed();
 check('Revised offer is a new draft and the original is archived',/Draft/.test(await row(a,N('V2 ')))&&/Archived/.test(await row(a,N('R'))));
 await open(a,N('V2 '));check('Revised offer has revision 2',/Revision 2/.test(await a.rootText()));await a.click(E.submitApproval);await a.confirm();await a.drawerClosed();await a.reload();check('Revised offer pending after refresh',/Pending approval/.test(await row(a,N('V2 '))));
 await counts(a,'with a pending revision');
 await r.go('/admin/marketing/approvals');await open(r,N('V2 '));await r.click(E.approve);await r.confirm();await r.drawerClosed();await counts(r,'after approval');
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,external);for(const p of [a,r,r2])console.log(p.name,'CONSOLE',[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
