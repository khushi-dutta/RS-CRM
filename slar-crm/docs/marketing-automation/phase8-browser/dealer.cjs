// Creates one approved synthetic dealer campaign with a finished dry run, for display.cjs on the mobile account.
// Usage: dealer.cjs <suffix>, with a new suffix for each run. It calls the built services, because the fixture has only one dealer administrator and nobody may approve their own request.
const {PrismaClient}=require('@prisma/client');const {randomUUID}=require('node:crypto'),db=new PrismaClient(),T=process.argv[2]||'A',M='../../../backend/dist/marketing/services/';
const {authorized}=require(M+'access'),{createEmail,prepareRecipients,submitEmail,dryRunEmail,getEmail}=require(M+'emails'),{decide}=require(M+'approvals');
(async()=>{if(!/@127\.0\.0\.1:55439\/rs_crm_phase[89]_dashboard_test$/.test(process.env.DATABASE_URL??''))throw Error('Isolated test environment required');
 const admin=await db.user.findUniqueOrThrow({where:{email:'dealer_admin@example.invalid'}}),{dealerId}=admin,scopeId='dealer:'+dealerId;Object.assign(process.env,{MARKETING_ENABLED:'true',MARKETING_EMAIL_ENABLED:'true',MARKETING_DRY_RUN:'true',MARKETING_DEALER_IDS:dealerId});
 const second=await db.user.upsert({where:{email:'dealer_reviewer@example.invalid'},update:{},create:{email:'dealer_reviewer@example.invalid',name:'Test DEALER REVIEWER',role:'DEALER_ADMIN',dealerId,password:randomUUID()}});
 await db.marketingScope.upsert({where:{id:scopeId},create:{id:scopeId,dealerId},update:{}});
 for(const n of ['meera','kiran']){const email=n+'.dealer8'+T.toLowerCase()+'@example.invalid';await db.rawLead.create({data:{name:'Test '+n,phone:'0000000000',email,city:'Dealerpur'+T,source:'MANUAL',status:'NEW',dealerId}});await db.marketingConsent.create({data:{scopeId,email,status:'GRANTED',source:'MANUAL:SIGNED_FORM',grantedAt:new Date()}})}
 const audience=await db.marketingAudience.create({data:{scopeId,createdBy:admin.id,name:'8 dealer audience '+T,sources:['RAW_LEAD'],locations:['Dealerpur'+T]}});
 const as=u=>f=>authorized({id:u.id,role:u.role,dealerId,name:u.name,zoneId:null},'MARKETING_MANAGE',f),run=as(admin),v=x=>({revision:x.revision,updatedAt:new Date(x.updatedAt).toISOString()});
 const row=await run(c=>createEmail(c,{name:'8 dealer campaign '+T,audienceId:audience.id,content:{language:'hi',subject:'नमस्ते {{customerName}}',body:'<p>{{companyName}} की ओर से शुभकामनाएँ</p>'}}));
 await run(c=>prepareRecipients(c,row.id,v(row)));const sent=await run(c=>submitEmail(c,row.id,v(row)));for(const a of Object.values(sent.approvals))await as(second)(c=>decide(c,a.id,{revision:1,action:'approve'}));
 const ok=await run(c=>getEmail(c,row.id));console.log(ok.stage,JSON.stringify((await dryRunEmail(run,row.id,v(ok))).deliveries));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect().then(()=>process.exit()));
