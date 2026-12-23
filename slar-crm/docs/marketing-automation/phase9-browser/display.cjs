// Phase 9 layouts, themes and languages. Read-only. Usage: display.cjs <desktop|tablet|mobile>; one account per device.
// Run after social.cjs, and after dealer.cjs for the mobile account, which create the posts it opens.
const {launch,check,results,external,sleep,EN,HI}=require('../phase6b-browser/lib.cjs');
const V={desktop:[1440,900,false,'reviewer','/admin/marketing'],tablet:[820,1180,true,'admin','/admin/marketing'],mobile:[390,844,true,'dealer_admin','/dealer/marketing']};
(async()=>{const dev=process.argv[2],[w,h,m,who,B]=V[dev];const b=await launch(),p=await b.page(who),leaks=new Set(),low=new Set();try{
 await p.view(w,h,m);await p.login(who);
 for(const [lang,dark] of [['en',false],['hi',true],['en',true],['hi',false]]){const M=lang==='hi'?HI:EN,S=M.socialPosts,k=dev+' '+lang+' '+(dark?'dark':'light');
  await p.ev("localStorage.setItem('i18nextLng','"+lang+"');localStorage.setItem('theme-storage',JSON.stringify({state:{isDarkMode:"+dark+"},version:0}))");
  const look=async name=>{await p.idle();await sleep(250);const o=await p.overflow();for(const c of await p.contrast())low.add(k+' '+name+': '+c);
   const x=await p.ev("(()=>{const r=__root()===document?document.querySelector('main'):__root();const o=[];const w=document.createTreeWalker(r,4);while(w.nextNode()){const e=w.currentNode.parentElement,t=__n(w.currentNode.data);if(t&&__v(e)&&(e.tagName!=='OPTION'||e.selected))o.push(t)}return [...new Set(o)]})()");
   const keys=x.filter(t=>/\b(library|marketing|mail|socialPosts)\.\w|returned an object|^[a-z]+[A-Z]\w+$|^[A-Z]+_[A-Z_]+$|\{\{\w+\}\} /.test(t));
   if(lang==='hi')for(const t of x)if(/[A-Za-z]{3,}/.test(t)&&!/[\u0900-\u097f]/.test(t)&&!/^(\d |Test |Synthetic|synthetic_|Happy|Visit|#|dealer:|company$|English|Facebook|Instagram|v\d)|@example|\.(png|jpg)$|PNG|JPEG|\{\{|</.test(t))leaks.add(name+': '+t.slice(0,60));
   check(k+' '+name,!o.length&&!keys.length,[...o,...keys].join('; '));await p.shot('p9-'+dev+'-'+lang+(dark?'-dark':'')+'-'+name.replace(/ /g,'-'))};
  const shut=async()=>{await p.click('Close drawer');await p.drawerClosed()};
  await p.go(B+'/social-posts');check(k+' theme and language',await p.ev("document.documentElement.classList.contains('dark')")===dark&&(await p.text()).includes(S.newPost));await look('posts');
  await p.until("!!document.querySelector('[data-account]')",'accounts');await p.ev("document.querySelector('[data-account]').scrollIntoView({block:'center'})");await look('accounts');
  await p.fill(M.library.status,'APPROVED');await p.idle();await p.clickEl("document.querySelector('tbody button')",'post');await p.until("__root().querySelector('[data-preview] img')?.naturalWidth>0",'details');await look('post details');
  await p.ev("__root().querySelector('[data-preview]').scrollIntoView({block:'center'})");await look('post preview');await shut();
  await p.click(S.newPost);await p.until("__root().querySelector('[data-media] img')?.naturalWidth>0",'pictures');await look('post form');await p.ev("__root().querySelector('[data-media]').scrollIntoView({block:'center'})");await look('post form pictures');await shut();
  await p.go(B+'/settings');await look('settings');
 }
}catch(e){check(dev+' run',false,e.stack)}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,'external',external,'UNTRANSLATED',[...leaks],'LOW CONTRAST',[...low],[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
