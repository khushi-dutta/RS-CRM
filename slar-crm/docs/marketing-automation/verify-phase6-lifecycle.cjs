// Run from slar-crm against the isolated Phase 6 dashboard API with a
// process-scoped DATABASE_URL and PHASE6_FIXTURE_PASSWORD. Synthetic data only.
const { PrismaClient } = require('@prisma/client');
const assert = require('node:assert/strict');
const prisma = new PrismaClient();
const port = process.env.BROWSER_API_PORT || '4001';
assert.match(port,/^\d{4,5}$/);
const base = 'http://127.0.0.1:' + port + '/api/';
const tokens = new Map();
async function call(role, method, path, body, expected = 200) {
  const response = await fetch(base + path, { method, headers: {
    'Content-Type': 'application/json', ...(tokens.has(role) ? { Authorization: 'Bearer ' + tokens.get(role) } : {}),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json();
  console.log(role, method, path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi,'ID'), response.status, result.error?.code || '');
  assert.equal(response.status, expected);
  return result.data ?? result.error ?? result;
}
async function main() {
  assert.match(process.env.DATABASE_URL ?? '',/@127\.0\.0\.1:55439\/rs_crm_phase(?:[6789]|12b?)_dashboard_test$/);
  assert.ok(process.env.PHASE6_FIXTURE_PASSWORD);
  const roles = ['ADMIN','CALLING_STAFF','SALESPERSON','PROJECT_HEAD','DOCUMENTATION','WAREHOUSE','INSTALLATION','ACCOUNTANT','DEALER_ADMIN','DEALER_STAFF'];
  const users = {};
  for (const role of roles) {
    const email = role.toLowerCase() + '@example.invalid';
    users[role] = await prisma.user.findUniqueOrThrow({ where:{ email } });
    const login = await call(role,'POST','auth/login',{ email,password:process.env.PHASE6_FIXTURE_PASSWORD });
    tokens.set(role,login.accessToken);
  }
  // Required initial company configuration is synthetic fixture data.
  await prisma.systemSetting.upsert({ where:{key:'COMPANY_PROFILE'}, update:{}, create:{
    key:'COMPANY_PROFILE',value:JSON.stringify({name:'Phase 6 fixture company',address:'Synthetic address',
      gstin:'00AAAAA0000A0Z0',pan:'AAAAA0000A',phone:'0000000000',email:'company@example.invalid',
      bankName:'Fixture bank',accountNo:'000000000000',ifsc:'TEST0000000',upiId:'fixture@invalid'}),
  } });
  const suffix = String(process.env.PHASE6_RUN_SUFFIX || '01');
  assert.match(suffix,/^[0-9]{2}$/);
  const sku = (/phase12b?_/.test(process.env.DATABASE_URL) ? 'PHASE12-PANEL-' + suffix : 'PHASE6-PANEL');
  const fixture = { name:'Phase 6 synthetic lead',phone:'99999006' + suffix,city:'New Delhi',address:'Synthetic site' };
  const raw = await call('CALLING_STAFF','POST','raw-leads',fixture,201);
  await call('CALLING_STAFF','POST','raw-leads',fixture,409);
  await call('DEALER_ADMIN','GET','raw-leads/' + raw.id,undefined,404);
  await call('CALLING_STAFF','POST','raw-leads/' + raw.id + '/call-log',{ callType:'OUTBOUND',disposition:'INTERESTED',notes:'Fixture' },201);
  const lead = await call('CALLING_STAFF','POST','raw-leads/' + raw.id + '/convert',{
    assignedSalesperson:users.SALESPERSON.id,zoneId:users.SALESPERSON.zoneId,notes:'Fixture',
  },201);
  const visit = await call('SALESPERSON','POST','visits',{ leadId:lead.id,visitType:'SALES_VISIT',
    scheduledAt:new Date(Date.now()+3600000).toISOString(),address:fixture.address },201);
  await call('SALESPERSON','POST','visits/' + visit.id + '/outcome',{ outcome:'AGREED',notes:'Fixture' });
  const proposal = await call('SALESPERSON','POST','proposals',{ leadId:lead.id,systemSizeKw:5.5,
    panelBrand:'Fixture',panelModel:'550',panelCount:10,panelWattage:550,inverterBrand:'Fixture',
    inverterModel:'5kW',inverterCapacity:5,totalCost:278000,subsidyAmount:78000,netCost:200000,subsidyScheme:'PM_SURYA_GHAR' },201);
  const closed = await call('SALESPERSON','POST','invoices/close-deal',{ leadId:lead.id,proposalId:proposal.id },201);
  const customerId = closed.customer.id, invoiceId = closed.invoice.id;
  for (const [roleType,role] of [['assignedDocumentation','DOCUMENTATION'],['assignedInstallation','INSTALLATION'],['assignedAccountant','ACCOUNTANT']]) {
    await call('ADMIN','POST','project-head/reassign',{ customerId,roleType,newUserId:users[role].id });
  }
  const survey = { customerId,roofType:'RCC',roofDimensions:{length:12,width:8,shadowArea:0,condition:'GOOD'},
    panelCount:10,inverterCount:1,inverterModel:'Fixture',items:[{sku,itemName:'Fixture panel',category:'PANEL',quantity:10,unit:'Nos'}] };
  await call('INSTALLATION','POST','site-surveys',survey,409);
  await call('DOCUMENTATION','PATCH','documentation/checklist/' + customerId,{pmSuryaStatus:'APPROVED',netMeteringStatus:'APPROVED'});
  await call('INSTALLATION','POST','site-surveys',survey);
  await call('WAREHOUSE','GET','bom/' + customerId);
  await call('WAREHOUSE','POST','warehouse/stock',{name:'Invalid',sku:'INVALID',category:'PANEL',unit:'Nos',quantity:-1},400);
  await call('WAREHOUSE','POST','warehouse/stock',{name:'Fixture panel',sku,category:'PANEL',unit:'Nos',quantity:20},201);
  await call('DOCUMENTATION','POST','warehouse/dispatch/' + customerId,undefined,403);
  const dispatch = await call('WAREHOUSE','POST','warehouse/dispatch/' + customerId);
  await call('INSTALLATION','POST','installation/dispatches/' + dispatch.id + '/confirm',{delivered:true,notes:'Fixture'});
  await call('INSTALLATION','POST','installation/' + customerId + '/complete',{notes:'Fixture',checks:['structures','panels','wiring','inverter','testing','demo']});
  await call('ACCOUNTANT','POST','payments',{customerId,invoiceId,amount:200000,mode:'NEFT',milestone:'FINAL'},201);
  const invoice = await prisma.invoice.findUniqueOrThrow({where:{id:invoiceId}});
  const customer = await prisma.customer.findUniqueOrThrow({where:{id:customerId}});
  const storedProposal = await prisma.solarProposal.findUniqueOrThrow({where:{id:proposal.id}});
  const stock = await prisma.stockItem.findFirstOrThrow({where:{sku}});
  assert.equal(storedProposal.systemSizeKw,5.5);
  assert.equal(storedProposal.totalCost,278000);
  assert.equal(storedProposal.subsidyAmount,78000);
  assert.equal(storedProposal.netCost,200000);
  assert.equal(invoice.status,'PAID');
  assert.equal(invoice.totalAmount,200000);
  assert.equal(invoice.paidAmount,200000);
  assert.equal(customer.status,'COMPLETED');
  assert.equal(stock.quantity,10);
  console.log('Verified proposal',storedProposal.systemSizeKw,storedProposal.totalCost,storedProposal.subsidyAmount,storedProposal.netCost);
  console.log('Final',invoice.status,customer.status,stock.quantity);
  console.log('Verified invoice total and paid',invoice.totalAmount,invoice.paidAmount);
  const template = await call('ADMIN','POST','templates',{name:'Phase 6 template',type:'EMAIL',body:'Synthetic',variables:[]},201);
  await call('ADMIN','PUT','templates/' + template.id,{name:'Updated synthetic template',body:'Synthetic edited'});
  const campaign = await call('ADMIN','POST','campaigns',{name:'Phase 6 draft',type:'EMAIL',templateId:template.id},201);
  for (const status of ['RUNNING','SCHEDULED']) {
    const error = await call('ADMIN','PATCH','campaigns/' + campaign.id + '/status',{status},503);
    assert.equal(error.code,'COMING_SOON');
  }
  const persisted = await prisma.campaign.findUniqueOrThrow({where:{id:campaign.id}});
  assert.equal(persisted.status,'DRAFT');
  assert.equal(persisted.sent,0);
  console.log('Legacy draft verified',persisted.status,persisted.sent);
}
main().catch(error => { console.error(error.message);process.exitCode=1; }).finally(()=>prisma.$disconnect());
