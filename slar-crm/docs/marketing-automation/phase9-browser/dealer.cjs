// Creates one approved synthetic dealer post with a finished simulation, for display.cjs on the mobile account.
// Usage: dealer.cjs <suffix>. It calls the built services, because nobody may approve their own request and the fixture has one dealer administrator.
const {PrismaClient}=require('@prisma/client');const {randomUUID}=require('node:crypto'),zlib=require('node:zlib'),db=new PrismaClient(),T=process.argv[2]||'A',X='../../../backend/dist/marketing/services/';
const {authorized}=require(X+'access'),{startConnection,finishSignIn,connectAccounts}=require(X+'social-accounts'),{createPost,submitPost,getPost}=require(X+'social-posts'),{addMedia}=require(X+'social-media'),{dryRunPost}=require(X+'social-publishing'),{decide}=require(X+'approvals');
// A small plain PNG
const png=(w,h)=>{const c=(t,b)=>{const d=Buffer.concat([Buffer.from(t),b]),n=Buffer.alloc(4),k=Buffer.alloc(4);n.writeUInt32BE(b.length);k.writeUInt32BE(zlib.crc32(d));return Buffer.concat([n,d,k])},q=Buffer.alloc(13);q.writeUInt32BE(w,0);q.writeUInt32BE(h,4);q[8]=8;q[9]=2;const raw=Buffer.alloc((1+w*3)*h,120);for(let y=0;y<h;y++)raw[y*(1+w*3)]=0;return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n','latin1'),c('IHDR',q),c('IDAT',zlib.deflateSync(raw)),c('IEND',Buffer.alloc(0))])};
(async()=>{if(!/@127\.0\.0\.1:55439\/rs_crm_phase9_dashboard_test$/.test(process.env.DATABASE_URL??''))throw Error('Isolated Phase 9 environment required');
 const admin=await db.user.findUniqueOrThrow({where:{email:'dealer_admin@example.invalid'}}),{dealerId}=admin,scopeId='dealer:'+dealerId;Object.assign(process.env,{MARKETING_ENABLED:'true',MARKETING_SOCIAL_ENABLED:'true',MARKETING_DRY_RUN:'true',MARKETING_DEALER_IDS:dealerId});
 const second=await db.user.upsert({where:{email:'dealer_reviewer@example.invalid'},update:{},create:{email:'dealer_reviewer@example.invalid',name:'Test DEALER REVIEWER',role:'DEALER_ADMIN',dealerId,password:randomUUID()}});
 await db.marketingScope.upsert({where:{id:scopeId},create:{id:scopeId,dealerId},update:{}});
 const as=u=>f=>authorized({id:u.id,role:u.role,dealerId,name:u.name,zoneId:null},'MARKETING_MANAGE',f),run=as(admin),v=x=>({revision:x.revision,updatedAt:new Date(x.updatedAt).toISOString()});
 const url=new URL((await run(c=>startConnection(c,{}))).authorizationUrl,'http://local'),found=await finishSignIn(run,{state:url.searchParams.get('state'),code:url.searchParams.get('code')}),page=found.accounts.find(a=>a.platform==='FACEBOOK'&&!a.missing.length);
 await run(c=>connectAccounts(c,{attemptId:found.attemptId,accounts:[{platform:page.platform,providerAccountId:page.providerAccountId}]}));
 const account=await db.marketingSocialAccount.findFirstOrThrow({where:{scopeId,platform:'FACEBOOK',status:'CONNECTED'}}),pic=await addMedia(run,{buffer:png(640,400),mimetype:'image/png',originalname:'dealer.png'},{altText:'Synthetic picture '+T});
 const row=await run(c=>createPost(c,{name:'9 dealer post '+T,platform:'FACEBOOK',accountId:account.id,language:'hi',caption:'{{companyName}} की ओर से शुभकामनाएँ',hashtags:['#सौर'],mediaId:pic.id}));
 const sent=await run(c=>submitPost(c,row.id,v(row)));for(const [a,revision] of [[sent.approvals.campaign,sent.revision],[sent.approvals.content,sent.content.revision]])await as(second)(c=>decide(c,a.id,{revision,action:'approve'}));
 const ok=await run(c=>getPost(c,row.id));console.log(ok.stage,JSON.stringify((await dryRunPost(run,row.id,{...v(ok),simulate:'SUCCESS'})).post.dryRun));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.$disconnect().then(()=>process.exit()));
