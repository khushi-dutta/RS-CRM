// Isolated Phase 6 dashboard API checks. No external provider calls.
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const port = process.env.BROWSER_API_PORT || '4001';
assert.match(port,/^\d{4,5}$/);
const base = 'http://127.0.0.1:' + port + '/api/';
const sessions = new Map();
async function call(user, method, path, body, expected = 200) {
  const response = await fetch(base + path, { method, headers:{
    'Content-Type':'application/json', ...(sessions.has(user) ? { Authorization:'Bearer ' + sessions.get(user).accessToken } : {}),
  }, body:body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  console.log(user,method,path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi,'ID'),response.status,result.error?.code || '');
  assert.equal(response.status,expected);
  return result.data ?? result.error ?? result;
}
async function main() {
  assert.match(process.env.DATABASE_URL ?? '',/@127\.0\.0\.1:55439\/rs_crm_phase(?:[6789]|12b?)_dashboard_test$/);
  const endpoints = { admin:'admin/dashboard',calling_staff:'raw-leads/dashboard-stats',salesperson:'visits/dashboard-stats',
    project_head:'project-head/kanban',documentation:'documentation/my-customers',warehouse:'warehouse/pipeline',
    installation:'installation/my-customers',accountant:'accounts/summary',dealer_admin:'dealer/dashboard',dealer_staff:'dealer/dashboard' };
  for (const [user,endpoint] of Object.entries(endpoints)) {
    sessions.set(user,await call(user,'POST','auth/login',{email:user+'@example.invalid',password:process.env.PHASE6_FIXTURE_PASSWORD}));
    await call(user,'GET',endpoint);
  }
  sessions.set('reviewer',await call('reviewer','POST','auth/login',{email:'reviewer@example.invalid',password:process.env.PHASE6_FIXTURE_PASSWORD}));
  const company = '?scopeId=company';
  const dealer = await prisma.user.findUniqueOrThrow({where:{email:'dealer_admin@example.invalid'}});
  const dealerScope = '?scopeId=dealer:' + dealer.dealerId;
  await call('calling_staff','GET','marketing/discounts'+company,undefined,403);
  await call('dealer_admin','GET','marketing/discounts'+company,undefined,403);
  if (!await prisma.marketingScope.findUnique({where:{id:'dealer:'+dealer.dealerId}})) await call('dealer_admin','POST','marketing/scopes',{},201);
  if (!await prisma.marketingScope.findUnique({where:{id:'company'}})) await call('admin','POST','marketing/scopes',{},201);
  const snapshot = async () => ({
    proposals:await prisma.solarProposal.findMany({orderBy:{id:'asc'},select:{id:true,systemSizeKw:true,totalCost:true,subsidyAmount:true,netCost:true}}),
    invoices:await prisma.invoice.findMany({orderBy:{id:'asc'},select:{id:true,totalAmount:true,paidAmount:true,status:true}}),
  });
  const before = await snapshot(), deliveries = await prisma.marketingDelivery.count();
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date());
  const end = new Date(Date.parse(today)+7*86400000).toISOString().slice(0,10);
  const event = await call('admin','POST','marketing/events'+company,{name:'Fixture solar showcase',category:'PROMOTION',eventDate:today},201);
  const annual = await call('admin','POST','marketing/events'+company,{name:'Fixture company anniversary',category:'COMPANY',eventDate:today,fixedAnnual:true},201);
  const edited = await call('admin','PATCH','marketing/events/'+event.id+company,{updatedAt:event.updatedAt,name:'Fixture showcase'});
  const archived = await call('admin','POST','marketing/events/'+event.id+'/archive'+company,{updatedAt:edited.updatedAt});
  await call('admin','POST','marketing/events/'+event.id+'/restore'+company,{updatedAt:archived.updatedAt});
  const next = String(Number(today.slice(0,4))+1)+today.slice(4);
  const range = await call('admin','GET','marketing/calendar'+company+'&from='+next+'&to='+next);
  assert.ok(range.items.some(row=>row.id===annual.id));
  const upcoming = await call('admin','GET','marketing/events/upcoming'+company);
  assert.ok(upcoming.items.some(row=>row.id===event.id));
  const offer = { name:'Fixture percentage cap',discountType:'PERCENTAGE',discountValue:'5',maxDiscount:'10000',
    startsAt:today+'T00:00:00+05:30',expiresAt:end+'T00:00:00+05:30',eventId:event.id };
  const draft = await call('admin','POST','marketing/discounts'+company,offer,201);
  const preview = await call('admin','POST','marketing/discounts/'+draft.id+'/preview'+company,{customer:{price:'300000'}});
  assert.deepEqual([preview.discount,preview.final,preview.eligible],['10000.00','290000.00',false]);
  const sub = await call('admin','POST','marketing/discounts/'+draft.id+'/submit'+company,{revision:draft.revision,updatedAt:draft.updatedAt});
  await call('admin','POST','marketing/approvals/'+sub.id+'/decision'+company,{revision:sub.revision,action:'approve'},403);
  await call('reviewer','POST','marketing/approvals/'+sub.id+'/decision'+company,{revision:sub.revision+1,action:'approve'},409);
  await call('reviewer','POST','marketing/approvals/'+sub.id+'/decision'+company,{revision:sub.revision,action:'reject'},400);
  await call('reviewer','POST','marketing/approvals/'+sub.id+'/decision'+company,{revision:sub.revision,action:'reject',comments:'Synthetic review'});
  const rejected = await call('admin','GET','marketing/discounts/'+draft.id+company);
  assert.equal(rejected.effectiveStatus,'REJECTED');
  const replacement = await call('admin','POST','marketing/discounts/'+draft.id+'/replace'+company,
    {revision:rejected.revision,updatedAt:rejected.updatedAt,offer:{...offer,name:'Fixture revised offer'}},201);
  const nextSub = await call('admin','POST','marketing/discounts/'+replacement.id+'/submit'+company,
    {revision:replacement.revision,updatedAt:replacement.updatedAt});
  await call('reviewer','POST','marketing/approvals/'+nextSub.id+'/decision'+company,{revision:nextSub.revision,action:'approve'});
  const approved = await call('admin','POST','marketing/discounts/'+replacement.id+'/preview'+company,{customer:{price:'300000'}});
  assert.deepEqual([approved.discount,approved.final,approved.eligible],['10000.00','290000.00',true]);
  await call('dealer_admin','GET','marketing/discounts/'+replacement.id+dealerScope,undefined,404);
  const history = await call('admin','GET','marketing/approvals'+company);
  assert.ok(history.items.some(item=>item.id===sub.id&&item.status==='REJECTED'));
  const metrics = await call('admin','GET','marketing/discounts/metrics'+company);
  assert.ok(metrics.active>=1);
  console.log('Scoped metrics',metrics.active,metrics.pending);
  assert.deepEqual(await snapshot(),before);
  console.log('Financial snapshot unchanged');
  assert.equal(await prisma.marketingDelivery.count(),deliveries);
  for(const [user,session] of sessions) await call(user,'POST','auth/logout',{refreshToken:session.refreshToken});
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>prisma.$disconnect());
