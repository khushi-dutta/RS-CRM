const {launch,check,results,external,sleep,EN,HI}=require('../phase6b-browser/lib.cjs');
const paths={
 admin:['/admin/dashboard','admin/dashboard'],calling_staff:['/calling-staff/dashboard','raw-leads/dashboard-stats'],
 salesperson:['/salesperson/dashboard','visits/dashboard-stats'],project_head:['/project-head/dashboard','project-head/kanban'],
 documentation:['/documentation/dashboard','documentation/my-customers'],warehouse:['/warehouse/dashboard','warehouse/pipeline'],
 installation:['/installation/dashboard','installation/my-customers'],accountant:['/accountant/dashboard','accounts/summary'],
 dealer_admin:['/dealer/dashboard','dealer/dashboard'],dealer_staff:['/dealer/dashboard','dealer/dashboard'],
};
const market={
 overview:'Marketing Overview',calendar:'Festival Calendar',promotions:'Promotions',discounts:'Discounts',
 campaigns:'Campaign Scheduling',emails:'Email Automation','social-posts':'Social Posts','content-studio':'Content Studio',
 templates:'Template Library',audiences:'Audiences',approvals:'Approvals',analytics:'Analytics',settings:'Marketing Settings','audit-logs':'Audit History',
};
const apiPort=process.env.BROWSER_API_PORT||'4005';
const j=JSON.stringify;
const legacyMapHosts=['maps.googleapis.com',...['mt0','mt1','mt2','mt3','a.tile','b.tile','c.tile']
 .map(host=>host.startsWith('mt')?host+'.google.com':host+'.openstreetmap.org')];
const legacyMapAttempts=new Map();
const expectedApi=(p,path)=>{
 const url='http://127.0.0.1:'+apiPort+'/api/'+path;
 return p.ev("(async()=>{const token=JSON.parse(localStorage.getItem('slarcrm-auth'))?.state.accessToken; const r=await fetch("+j(url)+",{headers:{Authorization:'Bearer '+token}});return r.status})()");
};
const readApi=(p,path)=>{
 const url='http://127.0.0.1:'+apiPort+'/api/'+path;
 return p.ev("(async()=>{const token=JSON.parse(localStorage.getItem('slarcrm-auth'))?.state.accessToken; const r=await fetch("+j(url)+",{headers:{Authorization:'Bearer '+token}});return {status:r.status,...await r.json()}})()");
};
const textMain=p=>p.ev("__n((document.querySelector('main')||document.body).innerText)");
const moreError=t=>t.length<12||/page not found|something went wrong|could not (be )?load|failed to load .*try again/i.test(t);

async function roleCase(b,role) {
 const p=await b.page(role);
 const [home,endpoint]=paths[role];
 const mapRequests=new Map();
 await p.s('Network.setBlockedURLs',{urls:legacyMapHosts.map(host=>'https://'+host+'/*')});
 const observe=p.on.bind(p);
 p.on=(event,data)=>{
  observe(event,data);
  if(event==='Network.requestWillBeSent'&&legacyMapHosts.includes(new URL(data.request.url).hostname)){
   mapRequests.set(data.requestId,{host:new URL(data.request.url).hostname,state:'pending'});
  }
  const request=mapRequests.get(data.requestId);
  if(request&&event==='Network.loadingFailed')request.state=data.blockedReason==='inspector'?'blocked':data.errorText;
  if(request&&event==='Network.responseReceived')request.state='response';
 };
 try {
  await p.login(role);
  check(role+' dashboard',await p.ev('location.pathname')===home&&!moreError(await textMain(p)));
  check(role+' departmental API',await expectedApi(p,endpoint)===200);
  const all=await p.ev("[...document.querySelectorAll('nav button')].filter(__v).map(e=>e.getAttribute('aria-label')).filter(Boolean)");
  const mk=all.filter(item=>Object.values(market).includes(item));
  const allowed=['admin','dealer_admin'].includes(role);
  check(role+' Marketing navigation',allowed?mk.length===14:!mk.length,mk.length);
  const own=all.filter(item=>!Object.values(market).includes(item));
  let passed=0;
  for(const item of own) {
   await p.pace();
   if(await p.ev("[...document.querySelectorAll('.ant-modal-content')].some(__v)"))await p.go(home);
   await p.click(item,'doc');await p.idle();
   const current=await p.ev('location.pathname'),content=await textMain(p);
   if(moreError(content)||current==='/login')check(role+' navigation '+item,false,current);
   else passed++;
  }
  check(role+' departmental navigation',own.length>0&&passed===own.length,passed+'/'+own.length);
  const other=role==='admin'?'dealer':'admin';
  const scopes=await expectedApi(p,'marketing/me');
  check(role+' protected Marketing profile',scopes===(allowed?200:403));
  const outside=role==='admin'?'dealer:'+process.env.MARKETING_DEALER_IDS:'company';
  check(role+' forbidden scope API',await expectedApi(p,'marketing/discounts?scopeId='+encodeURIComponent(outside))===403);
  await p.go('/'+other+'/marketing/approvals');
  check(role+' forbidden route', !(await p.text()).includes('All approval history'));
  await p.go(home);await p.logout();await p.go(home);
  check(role+' logout removes session',await p.ev("location.pathname==='/login'&&!JSON.parse(localStorage.getItem('slarcrm-auth'))?.state.accessToken"));
 }catch(err){check(role+' scenario',false,err.message);await p.shot('role-'+role).catch(()=>{});}
 const exceptions=p.console.filter(message=>message.startsWith('EXCEPTION'));
 check(role+' no unhandled frontend exception',exceptions.length===0,[...new Set(exceptions)].slice(0,5));
 const origins=[...mapRequests.values()];
 if(origins.length){
  const blocked=origins.every(request=>request.state==='blocked');
  check(role+' legacy map traffic blocked by browser',blocked,[...new Set(origins.map(request=>request.host+' '+request.state))]);
  if(blocked)for(const request of origins)legacyMapAttempts.set(role+' https://'+request.host,true);
 }
 console.log('ROLE_HTTP',role,JSON.stringify([...new Set(p.bad)].slice(0,35)));
}

async function layoutCase(b,selected,role='admin',sample) {
 const p=await b.page(role);
 const send=p.s;
 p.s=async (method,params)=>{
  let timer;
  try {
   return await Promise.race([
    send(method,params),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Browser command timed out: '+method)),18000);}),
   ]);
  }finally{clearTimeout(timer);}
 };
 await p.login(role);
 const base=role==='dealer_admin'?'/dealer/marketing/':'/admin/marketing/';
 for(const [slug,title] of selected>0?[]:Object.entries(market)){
  await p.go(base+slug);
  const content=await textMain(p);
  check('Marketing page '+title,!moreError(content)&&!/(?:available in|coming in) phase \d/i.test(content),await p.ev('location.pathname'));
 }
 if(selected<0)return;
 // Cover both languages and both themes at every size unless a representative sample was specified.
 const matrix=[[1440,900],[768,1024],[375,812]].flatMap(([w,h])=>
  ['en','hi'].flatMap(lang=>[false,true].map(dark=>[w,h,lang,dark])));
 for(const [w,h,lang,dark] of matrix.filter(([width,,language,theme])=>
  (!selected||width===selected)&&(!sample||sample===language+'-'+(theme?'dark':'light')))){
  await p.ev("localStorage.setItem('i18nextLng',"+j(lang)+");localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:"+j(dark)+"},version:0}))");
  await p.view(w,h,w<1000);
  const copy=lang==='en'?EN:HI;
  for(const [slug,label] of [['campaigns',copy.sched.status],['content-studio',copy.studio.editor],['analytics',copy.reporting.filters]]){
   const name=slug+' '+w+' '+lang+' '+(dark?'dark':'light');
   let step='navigation';
   try {
    await p.go(base+slug);
    step='rendered content';
    const content=await textMain(p);
    step='overflow';
    const overflow=await p.overflow();
    step='contrast';
    const contrast=await p.contrast();
    const actualDark=await p.ev("document.documentElement.classList.contains('dark')");
    const ok=content.includes(label)&&actualDark===dark&&!overflow.length&&!contrast.length&&!/marketing\.(?:reporting|studio|sched)\./.test(content);
    check(name,ok,{overflow,contrast,dark:actualDark});
    if(!ok)await p.shot(name).catch(()=>{});
   }catch(error){check(name,false,{step,error:error.message});}
  }
 }
 check('Marketing has no unhandled frontend exception',!p.console.some(line=>line.startsWith('EXCEPTION')));
}
async function flagCase(b,kind){
 const p=await b.page('admin');
 await p.login('admin');
 const system=await readApi(p,'marketing/capabilities');
 const crm=await expectedApi(p,'admin/dashboard');
 check('CRM dashboard API stays available',crm===200);
 if(kind==='global-off'){
  check('Global Marketing switch protects Studio',await expectedApi(p,'marketing/studio/brand?scopeId=company')===503);
  check('Global Marketing switch protects analytics',await expectedApi(p,'marketing/analytics?scopeId=company')===503);
  return;
 }
 check('Authenticated Marketing capabilities available',system.status===200);
 const email=await readApi(p,'marketing/emails/configuration?scopeId=company');
 const social=await readApi(p,'marketing/social/configuration?scopeId=company');
 const studio=await readApi(p,'marketing/studio/ai/status?scopeId=company');
 const schedule=await readApi(p,'marketing/schedules/status?scopeId=company');
 if(kind==='channels-off'){
  check('Email and social channels are closed',email.data?.emailRequested===false&&social.data?.socialRequested===false);
  check('AI off keeps manual Studio',studio.data?.available===false);
  await p.go('/admin/marketing/content-studio');
  check('Manual Studio renders with AI off',await p.has(EN.studio.editor));
  check('Scheduler switch disables worker',schedule.data?.enabled===false&&schedule.data?.queue==='DISABLED');
 }else{
  check('Dry-run off keeps real email and social unavailable',email.data?.dryRun===false&&social.data?.dryRun===false&&email.data?.liveAvailable===false&&social.data?.liveAvailable===false);
  check('Dry-run off keeps live scheduler and AI unavailable',schedule.data?.dryRun===false&&schedule.data?.liveAvailable===false&&studio.data?.available===false);
 }
}
(async()=>{
 const mode=process.argv[2];
 const b=await launch();
 try{
  if(mode==='roles'){
   const group=process.argv[3].split(',');
   await Promise.all(group.map(role=>roleCase(b,role)));
  }else if(mode==='layout')await layoutCase(b,Number(process.argv[3]),process.argv[4],process.argv[5]);
  else await flagCase(b,mode);
 }catch(err){check(mode+' scenario',false,err.stack);}
 finally{
  const unexpected=[...new Set(external)].filter(request=>!legacyMapAttempts.has(request));
  check('No unexpected external browser requests',!unexpected.length,unexpected);
  await b.close();
  console.log(mode,results.filter(row=>row.ok).length+'/'+results.length);
  process.exit(results.every(row=>row.ok)?0:1);
 }
})();
