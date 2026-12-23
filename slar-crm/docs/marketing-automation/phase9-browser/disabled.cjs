// Phase 9 switches. Usage: disabled.cjs <social|marketing>
// social: API with MARKETING_SOCIAL_ENABLED=false. marketing: API with MARKETING_ENABLED=false. Run social.cjs first.
const {launch,check,results,external,sleep,EN:M}=require('../phase6b-browser/lib.cjs');
const {PrismaClient}=require('@prisma/client');
const db=new PrismaClient(),S=M.socialPosts,mode=process.argv[2],api='http://127.0.0.1:4001/api/';
(async()=>{const b=await launch();try{const p=await b.page('admin');await p.login('admin');await p.go('/admin/marketing/social-posts');
 const token=await p.ev("JSON.parse(localStorage.getItem('slarcrm-auth')).state.accessToken");
 const call=(method,path,body)=>fetch(api+'marketing/'+path+'?scopeId=company',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
 const post=await db.marketingCampaign.findFirstOrThrow({where:{scopeId:'company',name:{startsWith:'9 '},status:'APPROVED'}}),v={revision:post.revision,updatedAt:post.updatedAt};
 const counts=async()=>JSON.stringify([await db.marketingDelivery.count(),await db.marketingOAuthAttempt.count(),await db.marketingSocialAccount.count()]),before=await counts();
 const off=t=>p.ev('!!__btn('+JSON.stringify(t)+')?.disabled');
 if(mode==='social'){
  let t=await p.text();check('Existing posts stay readable',t.includes('9 ')&&t.includes(S.newPost));check('Connecting is disabled and explained',await off(S.connectMock)&&t.includes(S.simulationOff));
  await p.fill(M.library.status,'APPROVED');await p.idle();await p.clickEl("document.querySelector('tbody button')",'post');await sleep(500);await p.idle();
  check('Real publishing and scheduling stay disabled',await off(S.publish)&&await off(M.mail.schedule));await p.shot('social-switch-off');
  for(const [path,body] of [['social/accounts/connect',{}],['social/posts/'+post.id+'/dry-run',v]]){const x=await call('POST',path,body);check('POST '+path.replace(post.id,'ID')+' returns 503',x.status===503,x.status)}
  const x=await call('POST','social/posts/'+post.id+'/dry-run',{...v,mode:'LIVE',dryRun:false});check('Request parameters cannot switch it on',[400,503].includes(x.status),x.status);
 }else{
  const t=await p.text();check('Page shows disabled and no post',t.includes(M.disabled)&&!t.includes('9 facebook'));check('No marketing menu',!await p.ev("[...document.querySelectorAll('nav button')].some(e=>e.getAttribute('aria-label')==="+JSON.stringify(M['social-posts'])+")"));
  for(const [m,x] of [['GET','posts'],['GET','posts/metrics'],['GET','accounts'],['GET','configuration'],['GET','media'],['POST','posts'],['POST','accounts/connect'],['POST','posts/'+post.id+'/dry-run']]){const r=await call(m,'social/'+x,m==='POST'?v:undefined);check(m+' social/'+x.replace(post.id,'ID')+' returns 503',r.status===503,r.status)}
 }
 const h=await fetch(api+'marketing/webhooks/meta',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"object":"page","entry":[]}'});check('Unsigned provider notice is refused',h.status>=400,h.status);
 check('Nothing was added',await counts()===before);
}catch(e){check('run',false,e.stack)}finally{await b.close();await db.$disconnect();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external)}})();
