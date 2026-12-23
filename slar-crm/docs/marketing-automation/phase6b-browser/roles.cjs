const {launch,check,results,external,sleep}=require('./lib.cjs');
const R={admin:['/admin/dashboard',9],calling_staff:['/calling-staff/dashboard',6],salesperson:['/salesperson/dashboard',6],project_head:['/project-head/dashboard',5],documentation:['/documentation/dashboard',3],warehouse:['/warehouse/dashboard',5],installation:['/installation/dashboard',4],accountant:['/accountant/dashboard',8],dealer_admin:['/dealer/dashboard',11],dealer_staff:['/dealer/dashboard',3]};
const M=['Marketing Overview','Festival Calendar','Promotions','Discounts','Scheduling','Email Automation','Social Posts','Content Studio','Template Library','Audiences','Approvals','Analytics','Marketing Settings','Audit History'];
const off=process.argv[3]==='off';
(async()=>{const b=await launch();try{await Promise.all(process.argv[2].split(',').map(async role=>{const p=await b.page(role);const [home,n]=R[role];try{
 await p.login(role);check(role+' login and dashboard',await p.ev('location.pathname')===home,await p.ev('location.pathname'));await sleep(1200);await p.idle();
 const main=await p.ev("__n(document.querySelector('main').innerText)");check(role+' dashboard content',main.length>40&&!/something went wrong|could not (be )?load/i.test(main),main.slice(0,130));await p.shot('role-'+role+(off?'-off':''));
 const nav=await p.ev("[...document.querySelectorAll('nav button')].filter(__v).map(e=>e.getAttribute('aria-label'))");const own=nav.filter(x=>!M.includes(x)),mk=nav.length-own.length;
 check(role+' navigation',own.length===n&&(['admin','dealer_admin'].includes(role)&&!off?mk===14:mk===0),own.length+' existing, '+mk+' marketing');
 for(const item of off?own.slice(0,2):own){if(await p.ev("[...document.querySelectorAll('.ant-modal-content')].some(__v)"))await p.go(home);await p.click(item,'doc');await p.idle();const t=await p.ev("__n((document.querySelector('main')||document.body).innerText)");const path=await p.ev('location.pathname');if(t.length<15||/page not found|something went wrong/i.test(t))check(role+' nav '+item,false,path+' '+t.slice(0,100))}
 check(role+' every existing menu page opens',!results.some(r=>!r.ok&&r.name.startsWith(role+' nav ')));
 for(const x of ['/admin/marketing/discounts','/dealer/marketing/approvals']){await p.go(x);const path=await p.ev('location.pathname'),t=await p.ev("__n((document.querySelector('main')||document.body).innerText)");
  const mine=!off&&(role==='admin'&&x.startsWith('/admin')||role==='dealer_admin'&&x.startsWith('/dealer'));const shows=/Create discount|Search discounts|All approval history|Fixture|Solar winter/.test(t);
  check(role+' '+x+(mine?' allowed':' blocked'),mine===shows,path+' '+t.slice(0,60))}
 await p.go(home);await p.logout();await p.go(home);check(role+' logout ends session',await p.ev('location.pathname')==='/login');
}catch(e){check(role+' run',false,e.message)}
 console.log(role,'CONSOLE',JSON.stringify([...new Set(p.console.filter(x=>!/Content Security Policy|EXTERNAL|vite.svg/.test(x)))]),'HTTP',JSON.stringify([...new Set(p.bad)]))}))}finally{await b.close();console.log(results.filter(r=>r.ok).length+'/'+results.length,'blocked external hosts',[...new Set(external)])}})();
