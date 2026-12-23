const {launch,check,results,external,sleep,EN:E}=require('./lib.cjs');
const T=process.argv[2]||'A';const day=n=>new Date(Date.now()+19800000+n*86400000).toISOString().slice(0,10);const B='/dealer/marketing';
const btn=(p,t)=>p.ev('!!__btn('+JSON.stringify(t)+')');const has=async(p,t)=>(await p.text()).includes(t);
(async()=>{const b=await launch();const p=await b.page('dealer_admin');try{await p.login('dealer_admin');await p.go(B+'/calendar');
 check('Month view has 42 days',await p.ev("document.querySelectorAll('main time').length")===42);check('Dealer calendar hides company events',!(await has(p,'Fixture showcase')));
 const title=()=>p.ev("__n(document.querySelector('main h2').innerText)");const m0=await title();await p.click(E.next);await p.idle();const m1=await title();await p.click(E.prev);await p.idle();check('Month navigation',m1!==m0&&await title()===m0,[m0,m1]);
 await p.click(E.newEvent);await sleep(500);await p.click(E.save);check('Event name is required',(await p.rootText()).includes(E.missingName));
 const n='6B anniversary '+T;await p.fill(E.name,n);await p.fill(E.category,'COMPANY');await p.fill(E.date,day(1));await p.fill(E.annual,true);await p.click(E.save);await p.confirm(E,E.save);await p.drawerClosed();
 check('Event created and shown in month',await has(p,n));await p.shot('calendar-month');
 await p.click(E.week);await p.idle();check('Week view shows 7 days',await p.ev("document.querySelectorAll('main time').length")===7,await title());await p.shot('calendar-week');
 await p.click(E.year);await p.idle();check('Annual list shows the event',await p.ev("[...document.querySelectorAll('main tbody tr')].some(r=>r.innerText.includes('"+n+"'))"));
 const y=String(+day(1).slice(0,4)+1);await p.fill(E.year,y);await p.idle();check('Fixed annual event recurs in '+y,await p.ev("[...document.querySelectorAll('main tbody tr')].some(r=>r.innerText.includes('"+n+"')&&r.innerText.includes('"+y+"'))"));
 await p.fill(E.year,day(1).slice(0,4));await p.idle();
 await p.click(n);await p.idle();await sleep(400);let t=await p.rootText();check('Event details',t.includes(E.details)&&t.includes(day(1))&&/fixed date Enabled/.test(t),t.slice(0,300));await p.shot('event-details');
 await p.click(E.edit);await sleep(300);await p.fill(E.region,'Delhi');await p.fill(E.source,'Synthetic register');await p.fill(E.verify,true);await p.click(E.save);await p.confirm(E,E.save);await p.drawerClosed();
 t=await p.ev("__n([...document.querySelectorAll('main tbody tr')].find(r=>r.innerText.includes('"+n+"')).innerText)");check('Edit and manual date verification saved',t.includes('Delhi')&&t.includes(E.VERIFIED),t);
 await p.click(n);await p.idle();await sleep(400);await p.click(E.archive);await p.confirm(E,E.archive);await p.drawerClosed();check('Archived event leaves the default list',!(await has(p,n)));
 await p.fill(E.status,'ARCHIVED');await p.idle();check('Archived filter shows it',await has(p,n));await p.click(n);await p.idle();await sleep(400);await p.click(E.restore);await p.confirm(E,E.restore);await p.drawerClosed();await p.click(E.reset);await p.idle();
 check('Restored as unverified draft',await p.ev("[...document.querySelectorAll('main tbody tr')].some(r=>r.innerText.includes('"+n+"')&&r.innerText.includes('"+E.DRAFT+"'))"));
 await p.fill(E.search,'no such event');await p.idle();check('Search with no match',await has(p,E.noEvents));await p.fill(E.search,'anniversary '+T);await p.idle();check('Search finds the event',await has(p,n));
 // promotions
 await p.click('Promotions','doc');await p.idle();const q='6B promo '+T;await p.click(E.newPromo);await sleep(500);await p.fill(E.name,q);await p.fill(E.date,day(2));await p.click(E.save);await p.confirm(E,E.save);await p.drawerClosed();
 check('Promotional event listed, festival event excluded',await has(p,q)&&!(await has(p,n)));await p.click(q);await p.idle();await sleep(400);await p.click(E.openCalendar);await p.idle();check('Promotion opens in the calendar',(await p.ev('location.pathname'))===B+'/calendar'&&(await p.rootText()).includes(q));
 await p.click(E.relatedDiscounts);await p.idle();check('Related discounts starts empty',(await p.ev('location.pathname+location.search')).startsWith(B+'/discounts?event=')&&await has(p,E.noOffers));
 const link=await p.ev('location.pathname+location.search');
 for(const [name,ev] of [['6B dealer linked '+T,q],['6B dealer plain '+T,null]]){await p.click(E.newDiscount);await sleep(500);await p.fill(E.offerName,name);await p.fill(E.discountValue,'2500');if(ev){const v=await p.ev("[...__field('Event').options].find(o=>o.text.startsWith('"+ev+"')).value");await p.fill(E.event,v)}await p.click(E.saveOffer);await p.confirm();await p.drawerClosed()}
 check('Related discounts shows only the linked offer',await has(p,'6B dealer linked '+T)&&!(await has(p,'6B dealer plain '+T)));await p.clickEl("[...document.querySelectorAll('main button')].find(e=>/clearFilters|Clear filters/.test(e.innerText))",'clear event filter');await p.idle();check('Clearing the event filter shows both',await has(p,'6B dealer plain '+T));
 check('Dealer sees no company offers',!(await has(p,'Fixture'))&&!(await has(p,'Solar winter')));
 await p.click('6B dealer linked '+T);await sleep(400);await p.click(E.submitApproval);await p.confirm();await p.drawerClosed();
 await p.go(B+'/approvals');check('Dealer approvals show only dealer requests',await has(p,'6B dealer linked '+T)&&!(await has(p,'Solar winter')));
 await p.go(B);
 // The panel holds four events, so compare it with the four earliest stored ones
 const {PrismaClient}=require('@prisma/client'),db=new PrismaClient();const rows=await db.marketingEvent.findMany({where:{scopeId:{startsWith:'dealer:'},status:{not:'ARCHIVED'},eventDate:{gte:new Date(day(0))}},orderBy:[{eventDate:'asc'},{id:'asc'}],take:4});await db.$disconnect();
 const want=rows.map(r=>r.name),all=JSON.stringify(want);await p.until("[...document.querySelectorAll('main button')].some(e=>"+all+".includes(__n(e.innerText)))",'upcoming');const got=await p.ev("[...document.querySelectorAll('main button')].map(e=>__n(e.innerText)).filter(x=>/^6B /.test(x))");
 check('Overview lists the four earliest upcoming events',want.length>0&&JSON.stringify(got)===all,got);await p.click(want[0]);await p.idle();check('Upcoming event opens its details',(await p.ev('location.pathname'))===B+'/calendar'&&(await p.rootText()).includes(want[0]));
}catch(e){check('run',false,e.stack+(await p.rootText()).slice(0,300))}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,external,[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
