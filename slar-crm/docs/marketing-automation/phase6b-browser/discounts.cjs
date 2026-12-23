const {launch,check,results,external,sleep,EN:E}=require('./lib.cjs');
const day=n=>new Date(Date.now()+19800000+n*86400000).toISOString().slice(0,10);
const tag=process.argv[2]||'A';
const row=(p,name)=>p.ev("(()=>{const r=[...document.querySelectorAll('tbody tr')].find(r=>__n(r.innerText).includes("+JSON.stringify(name)+"));return r&&__n(r.innerText)})()");
async function calc(p,want,name){await p.click(E.calculate);await p.until("[...__root().querySelectorAll('[role=status]')].some(e=>__n(e.innerText).includes('"+E.final+"'))",'result');const t=await p.rootText();const s=t.slice(t.lastIndexOf(E.calculate));check(name,want.every(w=>s.includes(w)),s.slice(0,200))}
async function create(p,o){await p.click(E.newDiscount);await sleep(500);for(const [k,v] of Object.entries(o))await p.fill(E[k]||k,v)}
async function save(p){await p.click(E.saveOffer);await p.confirm();}
(async()=>{const b=await launch();const p=await b.page('admin');try{
 await p.login('admin');await p.go('/admin/marketing/discounts');
 // The page shows the 20 offers changed last, so compare it with the stored order
 const {PrismaClient}=require('@prisma/client'),db=new PrismaClient();const want=(await db.marketingPromotion.findMany({where:{scopeId:'company'},orderBy:[{updatedAt:'desc'},{id:'asc'}],take:20,select:{name:true}})).map(r=>r.name);await db.$disconnect();
 const got=await p.ev("[...document.querySelectorAll('main tbody tr')].map(r=>__n(r.querySelector('button').innerText))");check('Discounts page loads with stored offers',want.length>0&&JSON.stringify(got)===JSON.stringify(want),got.length+' offers');
 // fixed
 await create(p,{offerName:'6B fixed '+tag,discountValue:'10000',code:'FIX6B'+tag});await calc(p,['₹3,00,000.00','₹10,000.00','₹2,90,000.00',E.previewOnly],'Fixed ₹10,000 on ₹300,000 gives ₹290,000');
 await p.shot('discount-fixed-form');await save(p);await p.drawerClosed();check('Fixed offer saved as draft',/Draft/.test(await row(p,'6B fixed '+tag)),await row(p,'6B fixed '+tag));
 // percentage, no cap
 await create(p,{offerName:'6B percent '+tag,discountType:'PERCENTAGE',discountValue:'5'});await calc(p,['₹15,000.00','₹2,85,000.00'],'5% on ₹300,000 gives ₹285,000');
 await save(p);await p.drawerClosed();check('Percentage offer saved',/5%/.test(await row(p,'6B percent '+tag)),await row(p,'6B percent '+tag));
 // cap + event
 await create(p,{offerName:'6B capped '+tag,discountType:'PERCENTAGE',discountValue:'5',maxDiscount:'10000'});
 const opts=await p.ev("[...__field('Event').options].map(o=>[o.value,o.text])");const ev=opts.find(o=>o[1].startsWith('Fixture showcase'));check('Event selector lists scoped events',!!ev,opts.map(o=>o[1]));
 await p.fill('Event',ev[0]);await calc(p,['₹10,000.00','₹2,90,000.00'],'5% capped at ₹10,000 gives ₹290,000');await save(p);await p.drawerClosed();
 check('Capped offer keeps event association',/Fixture showcase/.test(await row(p,'6B capped '+tag)),await row(p,'6B capped '+tag));
 // edit draft
 await p.click('6B capped '+tag);await sleep(400);await p.click(E.edit);await sleep(300);await p.fill(E.offerName,'6B edited '+tag);await p.fill(E.terms,'Synthetic terms');await save(p);await p.drawerClosed();
 await p.click('6B edited '+tag);await sleep(400);let t=await p.rootText();check('Edit saved with new revision',/Revision 2/.test(t)&&t.includes('Synthetic terms'),t.slice(0,500));
 await p.click('Fixture showcase');await p.idle();check('Offer event link opens the calendar event',(await p.ev('location.pathname+location.search')).includes('/calendar?event=')&&(await p.rootText()).includes(E.details));
 // refresh persistence
 await p.go('/admin/marketing/discounts');await p.reload();t=await p.text();check('Offers persist after refresh',['6B fixed ','6B percent ','6B edited '].every(n=>t.includes(n+tag)));
 // invalid
 for(const [n,o,k] of [['missing name',{discountValue:'10'},'offerName'],['empty value',{offerName:'bad'},'discountValue'],['value with comma',{offerName:'bad',discountValue:'10,000'},'discountValue'],['zero value',{offerName:'bad',discountValue:'0'},'discountValue'],['percentage over 100',{offerName:'bad',discountType:'PERCENTAGE',discountValue:'101'},'discountValue'],['text amount',{offerName:'bad',discountValue:'abc'},'discountValue'],['text maximum',{offerName:'bad',discountValue:'5',maxDiscount:'abc'},'maxDiscount'],['expiry before start',{offerName:'bad',discountValue:'5',startsAt:day(5),expiresAt:day(2)},'expiresAt'],['duplicate code',{offerName:'bad',discountValue:'5',code:'FIX6B'+tag}]]){
  const f={...o};const dates={};if(f.startsAt){dates.s=f.startsAt;dates.e=f.expiresAt;delete f.startsAt;delete f.expiresAt}
  await create(p,f);if(dates.s){await p.fill(E.startsAt,dates.s);await p.fill(E.expiresAt,dates.e)}
  await p.click(E.saveOffer);await p.confirm();await p.until("!!__root().querySelector('[role=alert]')",'alert');const a=await p.ev("__n(__root().querySelector('[role=alert]').innerText)");check('Invalid input rejected: '+n,a===(k?E[k]+': '+E.offerInvalid:E.conflict),a);
  await p.click('Close drawer');await p.drawerClosed();}
 // expired
 await create(p,{offerName:'6B expired '+tag,discountValue:'5000'});await p.fill(E.startsAt,day(-10));await p.fill(E.expiresAt,day(-2));
 await calc(p,[E.previewOnly,E.outsideValidity],'Expired offer is preview only, outside validity');await save(p);await p.drawerClosed();check('Expired offer shows Expired',/Expired/.test(await row(p,'6B expired '+tag)),await row(p,'6B expired '+tag));
 await p.click('6B expired '+tag);await sleep(400);await p.click(E.submitApproval);await p.confirm();await p.until("!!__root().querySelector('[role=alert]')",'alert');check('Expired offer cannot be submitted',true,await p.ev("__n(__root().querySelector('[role=alert]').innerText)"));
 // archive
 await p.click(E.archive);await p.confirm();await p.drawerClosed();check('Archived offer shows Archived',/Archived/.test(await row(p,'6B expired '+tag)),await row(p,'6B expired '+tag));
 await p.click('6B expired '+tag);await sleep(400);check('Archived offer has no edit, submit or archive control',await p.ev("!__btn('Edit')&&!__btn('Submit for approval')&&!__btn('Archive')"));await p.click('Close drawer');await p.drawerClosed();
 // filters
 for(const [f,v,yes,no] of [['Status','ARCHIVED','6B expired ','6B fixed '],['Status','DRAFT','6B fixed ','6B expired '],['Validity','expired','6B expired ','6B fixed ']]){await p.reload();await p.fill(f,v);await p.idle();const x=await p.text();check('Filter '+f+' '+v,x.includes(yes+tag)&&!x.includes(no+tag))}
 await p.reload();await p.fill(E.searchOffers,'percent '+tag);await p.idle();check('Search narrows the list',(await p.ev("document.querySelectorAll('tbody tr').length"))===1);
 console.log('CONSOLE',[...new Set(p.console)]);console.log('HTTP',p.bad,external);
}catch(e){console.error(e);process.exitCode=1;console.log((await p.rootText()).slice(0,800))}finally{await b.close();console.log(results.filter(r=>r.ok).length+'/'+results.length)}})();
