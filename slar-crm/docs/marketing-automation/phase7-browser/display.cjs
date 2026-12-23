// Phase 7 layouts, themes and languages. Read-only. Usage: display.cjs <desktop|tablet|mobile>; one account per device.
// Run after audiences.cjs and templates.cjs, which create the records it opens.
const {launch,check,results,external,sleep,EN,HI}=require('../phase6b-browser/lib.cjs');
const V={desktop:[1440,900,false,'reviewer','/admin/marketing'],tablet:[820,1180,true,'admin','/admin/marketing'],mobile:[390,844,true,'dealer_admin','/dealer/marketing']};
(async()=>{const dev=process.argv[2],[w,h,m,who,B]=V[dev];const b=await launch(),p=await b.page(who),leaks=new Set(),low=new Set();try{
 await p.view(w,h,m);await p.login(who);
 for(const [lang,dark] of [['en',false],['hi',true],['en',true],['hi',false]]){const M=lang==='hi'?HI:EN,L=M.library,k=dev+' '+lang+' '+(dark?'dark':'light');
  await p.ev("localStorage.setItem('i18nextLng','"+lang+"');localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:"+dark+"},version:0}))");
  const look=async name=>{await p.idle();await sleep(250);const o=await p.overflow();for(const c of await p.contrast())low.add(k+' '+name+': '+c);
   const x=await p.ev("(()=>{const r=__root()===document?document.querySelector('main'):__root();const o=[];const w=document.createTreeWalker(r,4);while(w.nextNode()){const e=w.currentNode.parentElement,t=__n(w.currentNode.data);if(t&&__v(e)&&(e.tagName!=='OPTION'||e.selected))o.push(t)}return [...new Set(o)]})()");
   const keys=x.filter(t=>/\b(library|marketing)\.\w|^[a-z]+[A-Z]\w+$|^[A-Z]+_[A-Z_]+$/.test(t));
   if(lang==='hi')for(const t of x)if(/[A-Za-z]{3,}/.test(t)&&!/[\u0900-\u097f]/.test(t)&&!/^(7 |Jaipur|Synthetic|Asha|Fixture|dealer:|company$|English|Facebook|Instagram|INR)|@example|\{\{|</.test(t))leaks.add(name+': '+t.slice(0,60));
   check(k+' '+name,!o.length&&!keys.length,[...o,...keys].join('; '));await p.shot('p7-'+dev+'-'+lang+(dark?'-dark':'')+'-'+name.replace(/ /g,'-'))};
  const shut=async()=>{await p.click('Close drawer');await p.drawerClosed()};
  await p.go(B+'/audiences');check(k+' theme and language',await p.ev("document.documentElement.classList.contains('dark')")===dark&&(await p.text()).includes(L.newAudience));await look('audiences');
  await p.clickEl("document.querySelector('tbody button')",'first audience');await p.until("!!__root().querySelector('[data-count=matched]')",'counts');await look('audience details');await p.click(M.edit);await look('audience form');await shut();
  await p.clickEl("document.querySelectorAll('main [role=tab]')[1]",'consent tab');await look('consent');await p.click(L.recordConsent);await sleep(400);await p.fill(L.change,'UNSUBSCRIBE');await look('consent form');
  if(!m||dev==='tablet'){await shut();await p.clickEl("document.querySelector('tbody button')",'first consent');await sleep(400);await look('consent history')}await shut();
  await p.go(B+'/templates');await look('templates');await p.click(L.newTemplate);await sleep(400);await p.fill(L.subject,'Hello');await p.fill(L.body,'<p>{{customerName}} '+'नमस्ते '.repeat(20)+'</p>');await look('template form');
  await p.click(L.showPreview);await p.until("!!__root().querySelector('iframe')",'preview');await p.ev("__root().querySelector('iframe').scrollIntoView({block:'center'})");await look('template preview');await shut();
 }
}catch(e){check(dev+' run',false,e.stack)}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,'UNTRANSLATED',[...leaks],'LOW CONTRAST',[...low],[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
