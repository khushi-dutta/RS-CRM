// Phase 10 scheduling checks. Usage: schedule.cjs <suffix> <email|social|controls|display|stop>, with a new suffix for each run. Setup: report 74.
// email with social, and controls with display, can run at the same time. stop uses the emergency stop, so it runs alone.
// The API needs the scheduler, a Redis on 127.0.0.1, MARKETING_EMAIL_ENABLED, MARKETING_SOCIAL_ENABLED and MARKETING_DRY_RUN=true.
const {launch,check,results,external,sleep,EN:M,HI:H}=require('../phase6b-browser/lib.cjs'),{db,make,iso,scopeId,inMinutes}=require('./seed.cjs');
const X=M.sched,L=M.library,E=M.mail,part=process.argv[3]||'email',T=(process.argv[2]||'A')+part[0],[who,second]=['social','display'].includes(part)?['admin2','reviewer2']:['admin','reviewer'],B='/admin/marketing',J=JSON.stringify;
const has=async(p,t)=>(await p.rootText()).includes(t),wait=async(p,t,ms)=>{await p.until('__n(__root().innerText||document.body.innerText).includes('+J(t)+')','text '+t,ms);await p.idle()},shown=(p,t)=>p.ev('!!__btn('+J(t)+')');
const close=async p=>{await p.click('Close drawer');await p.drawerClosed()},alertText=p=>p.until("__n([...__root().querySelectorAll('[role=alert]')].filter(__v).at(-1)?.innerText)",'alert');
const page1=(p,label)=>p.until("(()=>{const f=__field("+J(label)+");return f&&f.options.length>1&&[...f.options].map(o=>o.text)})()",'options '+label);
// The later year can be on a later page of the list.
const options=async(p,label,name)=>{let all=await page1(p,label);for(let i=0;i<5&&all.filter(o=>o.startsWith(name)).length<2;i++){await p.clickEl("[...document.querySelectorAll('[data-event-select] button')].filter(__v).at(-1)",'next events');await sleep(700);await p.idle();all=[...new Set([...all,...await page1(p,label)])]}return all};
const pick=async(p,label,text)=>p.fill(label,await p.until("[...(__field("+J(label)+")?.options??[])].find(o=>o.text.startsWith("+J(text)+"))?.value",'option '+text));
const add=async(p,row,minutes)=>{await p.go(B+'/campaigns');await p.click(X.new);await p.clickEl("__root().querySelector('[data-candidate=\""+row.id+"\"] input')",'candidate');await p.fill(X.runAt,inMinutes(minutes));await p.click(X.save)};
const openRow=async(p,name)=>{await p.clickEl("[...document.querySelectorAll('[data-schedule] button')].find(e=>__n(e.innerText)==="+J(name)+")",'schedule '+name);await wait(p,X.attempts)};
const stored=id=>db.marketingSchedule.findFirst({where:{campaignId:id},orderBy:{createdAt:'desc'},include:{attempts:true}});
const until=async(f,label,ms=20000)=>{for(const e=Date.now()+ms;Date.now()<e;){const r=await f();if(r)return r;await sleep(300)}throw Error('Not reached: '+label)};
const health=(p,k)=>p.ev("__n(document.querySelector('[data-status="+k+"] dd')?.innerText)");
(async()=>{const b=await launch(),live=await db.marketingDelivery.count({where:{mode:'LIVE'}});let p;try{
 const s=await make(who,second);p=await b.page(who);
 // Today, because the list of coming events then contains the same event for this year and the next.
 const day=iso(0),next=String(+day.slice(0,4)+1)+day.slice(4),yearly=await s.event('10 yearly '+T,day,{fixedAnnual:true});
 const twice=list=>list.filter(o=>o.startsWith(yearly.name));
 if(part==='email'){
  const row=await s.email('10 mail '+T,['asha','ravi'],{eventId:yearly.id,eventOccurrenceOn:day}),later=await s.email('10 later '+T,['meena'],{eventId:yearly.id,eventOccurrenceOn:next}),old=await s.email('10 undated '+T,['john'],{eventId:yearly.id});
  await p.login(who);await p.go(B+'/campaigns');await p.until("!!document.querySelector('[data-status=queue]')",'status');
  await p.until("__n(document.querySelector('[data-status=scheduler] dd').innerText)==="+J(X.health.RUNNING),'scheduler running',30000);
  check('Scheduler and queue are shown as they are',await health(p,'queue')===X.health.AVAILABLE&&await has(p,X.simulatedHelp),[await health(p,'scheduler'),await health(p,'queue')]);
  // Selector: both years of a yearly event
  await p.go(B+'/emails');await p.click(E.newMail);await sleep(400);const list=twice(await options(p,E.event,yearly.name));check('Email form offers both years of a yearly event with their dates',list.length===2&&list[0].includes(day.slice(0,4))&&list[1].includes(next.slice(0,4)),list);
  const [l0,l1]=list;await pick(p,E.event,l0);const v0=await p.ev("__field("+J(E.event)+").value");await pick(p,E.event,l1);check('Each year is its own choice',v0===yearly.id+'|'+day&&await p.ev("__field("+J(E.event)+").value")===yearly.id+'|'+next);await p.shot('email-occurrence');await close(p);
  // Through the approved campaign
  await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+J(row.name)+")",'open campaign');await wait(p,E.stageHelp.APPROVED);check('Campaign shows the chosen year',(await p.rootText()).includes(day.slice(0,4)));await p.click(E.schedule);
  await p.until("location.pathname.endsWith('/campaigns')&&!!__root().querySelector('[data-candidate]')",'candidates');check('The Schedule button opens the form with this campaign',await p.ev("__root().querySelector('[data-candidate=\""+row.id+"\"] input').checked"));
  await p.fill(X.runAt,inMinutes(-10));await p.click(X.save);check('A past time is refused',(await alertText(p))===L.runAt+': '+L.reason.PAST,await alertText(p));
  await p.fill(X.runAt,inMinutes(2));await p.click(X.save);await wait(p,X.attempts);check('Schedule is stored in UTC with the business timezone',await has(p,'Asia/Kolkata')&&await has(p,X.state.PENDING)&&await has(p,X.simulated));await p.shot('schedule-details');
  // Edit
  await p.click(X.reschedule);await p.fill(X.runAt,inMinutes(1));await p.click(X.save);await until(async()=>(await stored(row.id)).generation===2,'new time');check('A new time is stored as a new decision',true);
  // Later year and missing year
  for(const [r,text] of [[later,L.runAt+': '+L.reason.OUTSIDE_EVENT],[old,X.code.OCCURRENCE_REQUIRED]]){await add(p,r,30);check(r===later?'The wrong year cannot be scheduled for today':'A yearly event without a year cannot be scheduled',(await alertText(p))===text,await alertText(p));await close(p)}
  // Real run at its time
  await until(async()=>(await stored(row.id)).status==='COMPLETED','run at its time',100000);await p.go(B+'/campaigns');await p.click(X.view.history);await p.idle();await openRow(p,row.name);
  const done=await stored(row.id);check('It ran at its time, once, as a simulation',done.attempts.length===1&&done.attempts[0].passed===2&&done.attempts[0].startedAt>=done.runAt&&done.attempts[0].startedAt-done.runAt<15000&&await has(p,X.outcome.COMPLETED),(done.attempts[0].startedAt-done.runAt)+' ms after its time');await p.shot('schedule-history');
  await p.go(B+'/emails');await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+J(row.name)+")",'open campaign');await wait(p,E.stageHelp.APPROVED);check('Email Automation shows the simulated result',await has(p,E.dryRunDone));
  await p.click(E.schedule);await p.until("!!__root().querySelector('form')",'form');await p.idle();check('An executed campaign is not offered again',!await p.ev("!!__root().querySelector('[data-candidate=\""+row.id+"\"]')"));
 }else if(part==='social'){
  const row=await s.post('10 post '+T,{eventId:yearly.id,eventOccurrenceOn:day});await p.login(who);
  await p.go(B+'/discounts');await p.click(M.newDiscount);await sleep(400);const list=twice(await options(p,M.event,yearly.name));check('Discount form offers both years of a yearly event',list.length===2&&list[0].includes(day.slice(0,4))&&list[1].includes(next.slice(0,4)),list);await p.shot('discount-occurrence');
  await p.fill(M.offerName,'10 offer '+T);await p.fill(M.discountValue,'500');await p.fill(M.startsAt,iso(0));await p.fill(M.expiresAt,iso(40));await pick(p,M.event,list[1]);await p.click(M.saveOffer);await p.confirm(M);await sleep(600);check('A year outside the validity is refused',!!await alertText(p));
  await pick(p,M.event,list[0]);await p.click(M.saveOffer);await p.confirm(M);await p.drawerClosed();const offer=await db.marketingPromotion.findFirstOrThrow({where:{name:'10 offer '+T}});check('The earlier year can be chosen and is stored',offer.eventOccurrenceOn?.toISOString().slice(0,10)===day);
  await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==='10 offer "+T+"')",'offer');await sleep(400);await p.idle();check('Discount details show the event with its year',await has(p,yearly.name+' · ')&&await has(p,day.slice(0,4)));await close(p);
  // Post
  await p.go(B+'/social-posts');await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+J(row.name)+")",'post');await wait(p,M.socialPosts.stageHelp.APPROVED);await p.click(E.schedule);
  await p.until("!!__root().querySelector('[data-candidate=\""+row.id+"\"] input')?.checked",'candidate chosen');check('Destination is shown as synthetic',(await p.ev("__n(__root().querySelector('[data-candidate=\""+row.id+"\"]').innerText)")).includes(X.synthetic));
  await p.fill(X.runAt,inMinutes(1));await p.click(X.save);await wait(p,X.attempts);
  // Reminders meanwhile
  await p.go(B+'/campaigns');await p.click(X.view.reminders);await p.idle();const later=twice(await options(p,X.event,yearly.name))[1];await pick(p,X.event,later);check('Usual lead time is suggested',await p.ev("document.querySelector('[name=daysBefore]').value")==='7');await p.click(X.addReminder);await p.until("!!document.querySelector('[data-reminder]')",'reminder');
  const r=await db.marketingReminder.findFirstOrThrow({where:{eventId:yearly.id}});check('Reminder is stored for 09:00 of the event timezone',r.dueAt.toISOString().endsWith('T03:30:00.000Z')&&r.dueAt.getTime()===Date.parse(next+'T03:30:00Z')-7*86400000);await p.click(X.addReminder);check('The same reminder twice is refused',(await alertText(p))===X.code.DUPLICATE);
  await db.marketingReminder.update({where:{id:r.id},data:{dueAt:new Date(Date.now()-1000)}});await until(async()=>(await db.marketingReminder.findUnique({where:{id:r.id}})).status==='SENT','reminder sent');check('A due reminder becomes one notification',await db.notification.count({where:{entityId:yearly.id,userId:s.me.id,type:'MARKETING_REMINDER'}})===1);await p.shot('reminders');
  await until(async()=>(await stored(row.id)).status==='COMPLETED','post run',90000);await p.go(B+'/social-posts');await p.clickEl("[...document.querySelectorAll('tbody button')].find(e=>__n(e.innerText)==="+J(row.name)+")",'post');await wait(p,M.socialPosts.stageHelp.APPROVED);
  check('Social Posts shows the simulated result and no published post',await p.ev("__root().querySelector('[data-result=dryRun]').innerText.includes("+J(M.socialPosts.delivery.DRY_RUN_PASSED)+")&&__root().querySelector('[data-result=live]').innerText.includes("+J(M.socialPosts.noAttempt)+")"));
 }else if(part==='controls'){
  const [one,three]=[await s.email('10 pause '+T,['a','b']),await s.post('10 unclear '+T)];await p.login(who);
  await add(p,one,30);await wait(p,X.attempts);await p.click(X.pause);await wait(p,X.stateHelp.PAUSED);check('Pause',(await stored(one.id)).status==='PAUSED'&&await shown(p,X.resume));await p.click(X.resume);await wait(p,X.stateHelp.PENDING);check('Resume',(await stored(one.id)).generation===3);
  await p.click(X.cancel);await p.fill(X.reason,'Synthetic reason');await p.clickEl("__root().querySelector('form button[type=submit]')",'confirm cancel');await wait(p,X.stateHelp.CANCELLED);check('Cancellation keeps the reason and offers no further action',await has(p,'Synthetic reason')&&!await shown(p,X.pause)&&!await shown(p,X.reschedule));await p.shot('schedule-cancelled');
  // Unclear result
  await add(p,three,30);await wait(p,X.attempts);const plan=await stored(three.id),at=new Date(Date.now()-600000);
  await db.marketingDelivery.create({data:{scopeId,channel:'FACEBOOK',mode:'DRY_RUN',campaignId:three.id,contentId:three.content.id,socialAccountId:three.account.id,executionKey:'DRY_RUN:'+three.content.id+':'+three.account.id,status:'PROCESSING',attemptCount:1,lastAttemptAt:at,publishStartedAt:at}});
  await db.marketingSchedule.update({where:{id:plan.id},data:{runAt:new Date(Date.now()-1000)}});await until(async()=>(await stored(three.id)).status==='UNCERTAIN','unclear');await p.go(B+'/campaigns');await p.click(X.view.problems);await p.idle();await openRow(p,three.name);
  check('An unclear result is explained and cannot be repeated',await has(p,X.stateHelp.UNCERTAIN)&&!await shown(p,X.resume)&&!await shown(p,X.reschedule));await p.shot('schedule-unclear');await p.click(X.checkAgain);await sleep(600);await p.idle();check('Checking again repeats nothing',(await stored(three.id)).status==='UNCERTAIN'&&(await stored(three.id)).attempts.length===1);
  await p.click(X.closeUncertain);await p.fill(X.reason,'Checked by hand');await p.clickEl("__root().querySelector('form button[type=submit]')",'close unclear');await wait(p,X.code.CLOSED_UNCERTAIN);check('A person can close it with a reason',(await stored(three.id)).status==='FAILED');
  await p.go(B+'/audit-logs');const list=await p.text();check('Audit history lists the decisions',[M.SCHEDULE_PAUSED,M.SCHEDULE_CANCELLED,M.SCHEDULE_RECONCILED].every(x=>list.includes(x)));
 }else if(part==='stop'){
  const two=await s.email('10 stop '+T,['c']);await p.login(who);
  await add(p,two,30);await wait(p,X.attempts);await close(p);await p.fill(X.stopReason,'Synthetic emergency');await p.click(X.stopAll);await p.confirm(M,X.stopAll);await p.has(X.stoppedTitle);await p.shot('emergency-stop');
  await db.marketingSchedule.update({where:{id:(await stored(two.id)).id},data:{runAt:new Date(Date.now()-1000)}});await sleep(11000);check('Emergency stop keeps a due schedule waiting',(await stored(two.id)).status==='PENDING'&&(await stored(two.id)).attempts.length===0);
  check('The stop shows who, when and why',(await p.text()).includes('Synthetic emergency')&&(await p.text()).includes(s.me.name));
  await p.click(X.resumeAll);await p.confirm(M,X.resumeAll);await until(async()=>(await stored(two.id)).status==='COMPLETED','after resume');check('It runs after an explicit resume',true);
  await p.go(B+'/audit-logs');const log=await p.text();check('Audit history lists the controls',[M.SCHEDULE_AUTOMATION_STOPPED,M.SCHEDULE_AUTOMATION_RESUMED].every(x=>log.includes(x)));
 }else{
  const two=await s.email('10 other '+T,['d']);const r=await b.page('dealer');await Promise.all([p.login(who),r.login('dealer_admin')]);await add(p,two,30);await wait(p,X.attempts);
  // Another owner
  await r.go('/dealer/marketing/campaigns');const t=await r.text();check('A dealer sees the own scope only',!t.includes('10 ')&&!t.includes(X.stoppedTitle),t.slice(0,80));
  const id=(await stored(two.id)).id,answers=await r.ev("(async()=>{const a=JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken,o=[];for(const [m,x] of [['GET','/"+id+"'],['GET',''],['POST','/stop']])o.push((await fetch('http://127.0.0.1:"+(process.env.BROWSER_API_PORT||4001)+"/api/marketing/schedules'+x+'?scopeId=company',{method:m,headers:{Authorization:'Bearer '+a,'Content-Type':'application/json'},body:m==='POST'?'{\"reason\":\"x\"}':undefined})).status);return o})()");
  check('A dealer cannot read or stop the company scope',answers.every(x=>x===403||x===404),answers);
  const q=await b.page('staff');await q.login('salesperson');await q.go(B+'/campaigns');const st=await q.text();check('A role without marketing access sees nothing',!st.includes(X.stopAll)&&!st.includes('10 '));
  // Layout and language
  await p.go(B+'/campaigns');await p.clickEl("[...document.querySelectorAll('select')].find(e=>[...e.options].some(o=>o.value==='hi'))",'language').catch(()=>{});await p.ev("(()=>{const e=[...document.querySelectorAll('select')].find(e=>[...e.options].some(o=>o.value==='hi'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'hi');e.dispatchEvent(new Event('change',{bubbles:true}))})()");await p.has(H.sched.status);
  const hi=await p.text();check('Hindi page has no English or missing texts',hi.includes(H.sched.stopAll)&&hi.includes(H.sched.view.problems)&&!/sched\.|marketing\./.test(hi)&&!hi.includes(X.simulatedHelp));await p.shot('hindi');
  await p.view(375,812,true);await p.reload();const o=await p.overflow();check('No overflow on a phone',!o.length,o);await p.click(H.sched.new);await sleep(500);const o2=await p.overflow();check('Form fits on a phone',!o2.length,o2);await p.shot('phone');await p.view(1440,900);
  await p.reload();check('Readable contrast',!(await p.contrast()).length,await p.contrast());
  await p.ev("(()=>{const e=[...document.querySelectorAll('select')].find(e=>[...e.options].some(o=>o.value==='hi'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'en');e.dispatchEvent(new Event('change',{bubbles:true}))})()");
 }
 check('No console errors',!p.console.filter(x=>!/status of (400|409)|vite\.svg/.test(x)).length,p.console.slice(0,4));
}catch(e){check('run',false,e.stack);console.log('failed requests',p?.bad.slice(-6),p?.console.slice(-4));await p?.shot('failure-'+part).catch(()=>{})}finally{check('No live delivery exists',await db.marketingDelivery.count({where:{mode:'LIVE'}})===live&&live===0,live);await b.close();await db.$disconnect();console.log(part,results.filter(x=>x.ok).length+'/'+results.length,'external',external);process.exit(results.every(x=>x.ok)?0:1)}})();
