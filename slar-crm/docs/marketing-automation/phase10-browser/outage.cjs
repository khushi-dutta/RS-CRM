// Phase 10 queue outage and switches. Usage: outage.cjs <away|back|off|marketing-off>. Setup: report 74.
// away: Redis was stopped while the API runs. back: Redis runs again, after away. off: API with MARKETING_SCHEDULER_ENABLED=false.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs'),{db,make,inMinutes}=require('./seed.cjs');
const X=M.sched,B='/admin/marketing/campaigns',mode=process.argv[2],J=JSON.stringify,name='10 outage';
const health=(p,k,v,ms)=>p.until("__n(document.querySelector('[data-status="+k+"] dd')?.innerText)==="+J(v),k+' '+v,ms).then(()=>true);
const last=()=>db.marketingSchedule.findFirstOrThrow({where:{campaign:{name:{startsWith:name}}},orderBy:{createdAt:'desc'},include:{attempts:true}});
(async()=>{const b=await launch();try{const p=await b.page('admin');await p.login('admin');await p.go(B);
 if(mode==='away'){
  const s=await make('admin','reviewer'),row=await s.email(name+' '+Date.now(),['a','b']);check('Page states that the queue is away',await health(p,'queue',X.health.UNAVAILABLE,30000)&&(await p.text()).includes(X.queueAway));await p.shot('queue-away');
  await p.go(B+'?campaign='+row.id);await p.until("!!__root().querySelector('[data-candidate] input:checked')",'candidate');await p.fill(X.runAt,inMinutes(30));await p.click(X.save);await p.until("__n(__root().innerText).includes("+J(X.attempts)+")",'saved');check('A schedule can still be made and is kept',(await last()).status==='PENDING');
  await db.marketingSchedule.update({where:{id:(await last()).id},data:{runAt:new Date(Date.now()-1000)}});await sleep(8000);const r=await last();check('Nothing is executed without the queue',r.status==='PENDING'&&!r.attempts.length);
  await p.go('/admin/customers');check('The CRM keeps working',(await p.text()).length>100);
 }else if(mode==='back'){
  check('Page shows the queue again',await health(p,'queue',X.health.AVAILABLE,40000)&&await health(p,'scheduler',X.health.RUNNING,30000));let r;for(let i=0;i<60&&(r=await last()).status!=='COMPLETED';i++)await sleep(500);check('The waiting schedule runs once after the outage',r.status==='COMPLETED'&&r.attempts.length===1&&r.attempts[0].passed===2,r.status);
 }else if(mode==='marketing-off'){
  check('Marketing is unavailable while the CRM stays accessible',!(await p.text()).includes(X.stopAll));
  await p.go('/admin/customers');check('The customer list remains accessible',(await p.text()).length>100);
 }else{
  check('Page states that the scheduler is off',await health(p,'scheduler',X.health.DISABLED)&&(await p.text()).includes(X.schedulerOff));await p.click(X.new);await sleep(500);await p.clickEl("__root().querySelector('[data-candidate] input')",'candidate');await p.fill(X.runAt,inMinutes(30));await p.click(X.save);
  await p.until("[...__root().querySelectorAll('[role=alert]')].some(e=>__n(e.innerText)==="+J(X.code.SCHEDULER_DISABLED)+")",'refused');check('Scheduling is refused with its reason',true);await p.shot('scheduler-off');
 }
}catch(e){check('run',false,e.stack)}finally{check('No live delivery exists',!await db.marketingDelivery.count({where:{mode:'LIVE'}}));await b.close();await db.$disconnect();console.log(mode,results.filter(x=>x.ok).length+'/'+results.length,'external',external);process.exit(results.every(x=>x.ok)?0:1)}})();
