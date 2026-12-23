// Phase 7 pages and endpoints with marketing disabled. Start the API with MARKETING_ENABLED=false first.
const {launch,check,results,external,EN:M}=require('../phase6b-browser/lib.cjs');
(async()=>{const b=await launch();try{for(const [who,B] of [['admin','/admin/marketing'],['dealer_admin','/dealer/marketing']]){const p=await b.page(who);await p.login(who);
 check(who+' has no marketing menu',!await p.ev("[...document.querySelectorAll('nav button')].some(e=>["+JSON.stringify(M.templates)+","+JSON.stringify(M.audiences)+"].includes(e.getAttribute('aria-label')))"));
 for(const s of ['/audiences','/templates']){await p.go(B+s);const t=await p.text();check(who+' '+s+' shows disabled and no data',t.includes(M.disabled)&&!/7 (audience|template|social|dealer)|Jaipur/.test(t))}
}
 const r=await fetch('http://127.0.0.1:4001/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.invalid',password:process.env.PHASE6_FIXTURE_PASSWORD})});const token=(await r.json()).accessToken;
 for(const [method,path] of [['GET','audiences'],['POST','audiences/preview'],['POST','consents/search'],['GET','templates'],['POST','templates/preview'],['GET','library/metrics']]){
  const x=await fetch('http://127.0.0.1:4001/api/marketing/'+path+'?scopeId=company',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:method==='POST'?'{}':undefined});check(method+' '+path+' returns 503',x.status===503,x.status)}
}catch(e){check('run',false,e.stack)}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external)}})();
