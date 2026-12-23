const {launch,check,results,external,sleep,EN,HI}=require('./lib.cjs');
const V={desktop:[1440,900,false,'reviewer','/admin/marketing'],tablet:[820,1180,true,'admin','/admin/marketing'],mobile:[390,844,true,'dealer_admin','/dealer/marketing']};
(async()=>{const [dev,only]=process.argv[2].split('-');const [w,h,m,who0,B]=V[dev];const who=process.argv[3]||who0;const b=await launch();const p=await b.page(who);const seen={leak:new Set(),low:new Set()};try{
 await p.view(w,h,m);await p.login(who);
 const leak=()=>p.ev("(()=>{const r=__root()===document?document.querySelector('main'):__root();const o=[];const k=document.createTreeWalker(r,4);while(k.nextNode()){const e=k.currentNode.parentElement,t=__n(k.currentNode.data);if(t&&__v(e)&&(e.tagName!=='OPTION'||e.selected)&&/[A-Za-z]{3,}/.test(t)&&!/^(6B|Fixture|Solar winter|Test |FIX6B|REV6B|English|Synthetic|dealer:|company$|INR|Asia)/.test(t))o.push(t.slice(0,50))}return [...new Set(o)]})()");
 const raw=()=>p.ev("(__n((__root()===document?document.querySelector('main'):__root()).innerText).match(/\\b(marketing\\.\\w+|[a-z]{2,}[A-Z][a-z]+[A-Za-z]*)\\b/g)||[])");
 const look=async(name,lang)=>{await sleep(200);const o=await p.overflow(),c=await p.contrast(),x=await raw();check(dev+' '+name+' layout',!o.length&&!x.length,[...o,...x].join('; '));for(const y of c)seen.low.add(name.split(' ').slice(1).join(' ')+': '+y[0]+' '+y[1]);if(lang==='hi')for(const y of await leak())seen.leak.add(name.split(' ').slice(2).join(' ')+': '+y)};
 const theme=async()=>{if(w<1024)await p.click('Open navigation','doc');await p.clickEl("[...document.querySelectorAll('button[aria-label$=\"account menu\"]')].filter(__v).at(-1)",'account menu');await sleep(400);await p.click(await p.ev("document.documentElement.classList.contains('dark')")?'Switch to Light Mode':'Switch to Dark Mode','doc');await sleep(300);if(w<1024){await p.click('Close menu','doc')}};
 let dark=false;
 for(const [lang,want] of [['en',false],['en',true],['hi',true],['hi',false]].filter(c=>c[0]===only)){const D=lang==='hi'?HI:EN;const k=lang+' '+(want?'dark':'light');
  await p.go(B+'/discounts');if(want!==dark){await theme();dark=want;check(dev+' theme switched to '+(want?'dark':'light'),await p.ev("document.documentElement.classList.contains('dark')")===want)}
  const cur=await p.ev("__n(document.querySelector('main').innerText).includes('"+HI.newDiscount+"')")?'hi':'en';if(cur!==lang){await p.fill(cur==='hi'?HI.language:EN.language,lang);await p.idle()}
  check(dev+' '+k+' language applied',(await p.text()).includes(D.newDiscount));
  await look(k+' discounts',lang);await p.shot(dev+'-'+lang+(want?'-dark':'')+'-discounts');
  await p.click(D.newDiscount);await sleep(500);await look(k+' offer form',lang);await p.fill(D.offerName,'x');await p.fill(D.discountValue,'10000');await p.click(D.calculate);await p.until("__n(__root().innerText).includes('"+D.final+"')",'calc');await look(k+' calculator',lang);await p.shot(dev+'-'+lang+(want?'-dark':'')+'-form');
  await p.click(D.saveOffer);await p.until("[...document.querySelectorAll('.ant-modal-content')].some(__v)",'modal');await sleep(300);await look(k+' confirm dialog',lang);await p.click(D.cancel);await sleep(400);await p.click('Close drawer');await p.drawerClosed();
  await p.clickEl("document.querySelector('tbody button')",'first offer');await sleep(500);await look(k+' offer details',lang);await p.click('Close drawer');await p.drawerClosed();
  await p.go(B+'/approvals');await p.fill(D.status,'');await p.idle();await look(k+' approvals',lang);await p.shot(dev+'-'+lang+(want?'-dark':'')+'-approvals');
  await p.clickEl("document.querySelector('tbody button')",'first approval');await sleep(500);await look(k+' approval details',lang);await p.shot(dev+'-'+lang+(want?'-dark':'')+'-approval');await p.click('Close drawer');await p.drawerClosed();
  if(want===(lang==='en')){await p.go(B+'/calendar');await look(k+' calendar',lang);await p.shot(dev+'-'+lang+(want?'-dark':'')+'-calendar');await p.go(B);await look(k+' overview',lang)}
 }
 if(w<1024&&only==='hi'){await p.click('Open navigation','doc');await p.click(HI.approvals,'doc');await p.idle();check(dev+' menu navigation',(await p.ev('location.pathname'))===B+'/approvals')}
}catch(e){check(dev+' run',false,e.stack)}finally{await b.close();console.log(results.filter(x=>x.ok).length+'/'+results.length,external,'LEAK',[...seen.leak],'LOWCONTRAST',[...seen.low],[...new Set(p.console.filter(x=>!/vite.svg/.test(x)))],[...new Set(p.bad)])}})();
