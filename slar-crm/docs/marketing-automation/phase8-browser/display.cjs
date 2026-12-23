// Phase 8 layouts, themes and languages. Read-only. Usage: display.cjs <desktop|tablet|mobile>; one account per device.
// Run after emails.cjs, and after dealer.cjs for the mobile account, which create the campaigns it opens.
const {launch,check,results,external,sleep,EN,HI}=require('../phase6b-browser/lib.cjs');
const V={desktop:[1440,900,false,'reviewer','/admin/marketing'],tablet:[820,1180,true,'admin','/admin/marketing'],mobile:[390,844,true,'dealer_admin','/dealer/marketing']};
(async()=>{const dev=process.argv[2],[w,h,m,who,B]=V[dev];const b=await launch(),p=await b.page(who),leaks=new Set(),low=new Set();try{
 await p.view(w,h,m);await p.login(who);
 for(const [lang,dark] of [['en',false],['hi',true],['en',true],['hi',false]]){const M=lang==='hi'?HI:EN,E=M.mail,k=dev+' '+lang+' '+(dark?'dark':'light');
  await p.ev("localStorage.setItem('i18nextLng','"+lang+"');localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:"+dark+"},version:0}))");
  const look=async name=>{await p.idle();await sleep(250);const o=await p.overflow();for(const c of await p.contrast())low.add(k+' '+name+': '+c);
   const x=await p.ev("(()=>{const r=__root()===document?document.querySelector('main'):__root();const o=[];const w=document.createTreeWalker(r,4);while(w.nextNode()){const e=w.currentNode.parentElement,t=__n(w.currentNode.data);if(t&&__v(e)&&(e.tagName!=='OPTION'||e.selected))o.push(t)}return [...new Set(o)]})()");
   const keys=x.filter(t=>/\b(library|marketing|mail|optOut)\.\w|^[a-z]+[A-Z]\w+$|^[A-Z]+_[A-Z_]+$|\{\{\w+\}\} /.test(t));
   if(lang==='hi')for(const t of x)if(/[A-Za-z]{3,}/.test(t)&&!/[\u0900-\u097f]/.test(t)&&!/^(8 |Test |Synthetic|Pre-upgrade|dealer:|company$|English)|@example|\{\{|</.test(t))leaks.add(name+': '+t.slice(0,60));
   check(k+' '+name,!o.length&&!keys.length,[...o,...keys].join('; '));await p.shot('p8-'+dev+'-'+lang+(dark?'-dark':'')+'-'+name.replace(/ /g,'-'))};
  const shut=async()=>{await p.click('Close drawer');await p.drawerClosed()};
  await p.go(B+'/emails');check(k+' theme and language',await p.ev("document.documentElement.classList.contains('dark')")===dark&&(await p.text()).includes(E.newMail));await look('emails');
  await p.fill(M.library.status,'APPROVED');await p.idle();await p.clickEl("document.querySelector('tbody button')",'campaign');await p.until("!!__root().querySelector('[data-figures=live]')&&!!__root().querySelector('iframe')",'details');await look('email details');
  await p.ev("__root().querySelector('[data-recipient]').scrollIntoView({block:'center'})");await p.shot('p8-'+dev+'-'+lang+(dark?'-dark':'')+'-email-recipients');await p.ev("__root().querySelector('iframe').scrollIntoView({block:'center'})");await look('email preview');await shut();
  await p.click(E.newMail);await sleep(500);await look('email form');await p.clickEl("__root().querySelectorAll('input[name=source]')[1]",'template source');await look('email form template');await shut();
  await p.go(B+'/settings');await look('settings');
  await p.go('/unsubscribe#'+'A'.repeat(64));await p.until("!!__btn("+JSON.stringify(M.optOut.confirm)+")",'opt-out page');check(k+' opt-out page is translated',(await p.text()).includes(M.optOut.ask));await look('unsubscribe');
 }
}catch(e){check(dev+' run',false,e.stack)}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,'UNTRANSLATED',[...leaks],'LOW CONTRAST',[...low],[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
