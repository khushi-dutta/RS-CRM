// Synthetic approved campaigns for the Phase 10 browser checks, made with the real services. Loopback database only.
const dist='../../../backend/dist/marketing/services/';
const {prisma:db}=require('../../../backend/dist/lib/clients'),{authorized}=require(dist+'access'),{decide}=require(dist+'approvals'),emails=require(dist+'emails'),posts=require(dist+'social-posts'),social=require(dist+'social-accounts');
const {toInstant,localTime}=require(dist+'business-time');
const {randomUUID}=require('node:crypto');
const day=86400000,iso=n=>new Date(Date.now()+n*day).toISOString().slice(0,10),scopeId='company';
const v=r=>({revision:r.revision,updatedAt:new Date(r.updatedAt).toISOString()});
async function user(name){const u=await db.user.findUniqueOrThrow({where:{email:name+'@example.invalid'}});return{id:u.id,role:u.role,dealerId:u.dealerId,name:u.name,zoneId:u.zoneId}}
// Both parts seed at the same time, so a conflict is repeated.
const as=async(u,work)=>{for(let i=0;;i++)try{return await authorized(u,'MARKETING_MANAGE',work)}catch(e){if(e.code!=='DATABASE_CONFLICT'||i>8)throw e;await new Promise(r=>setTimeout(r,50+Math.random()*150))}};
async function make(who,second){
 const [me,other]=[await user(who),await user(second)];
 await db.marketingScope.upsert({where:{id:scopeId},create:{id:scopeId},update:{}});
 const approve=async(get,id)=>{const s=await as(me,c=>get(c,id));await as(other,c=>decide(c,s.approvals.campaign.id,{revision:s.revision,action:'approve'}));await as(other,c=>decide(c,s.approvals.content.id,{revision:s.content.revision,action:'approve'}));return as(me,c=>get(c,id))};
 const event=(name,date,more={})=>db.marketingEvent.create({data:{scopeId,createdBy:me.id,name,category:'COMPANY',year:+date.slice(0,4),eventDate:new Date(date),status:'VERIFIED',dateSource:'Synthetic',...more}});
 const email=async(name,people,more={})=>{const city=name+' city';
  for(const p of people){const address=p+'.'+name.replace(/\W/g,'').toLowerCase()+'@example.invalid';await db.rawLead.create({data:{name:'Synthetic '+p,phone:'0000000000',email:address,city,source:'MANUAL',status:'NEW'}});
   await db.marketingConsent.create({data:{scopeId,email:address,status:'GRANTED',source:'SYNTHETIC',grantedAt:new Date(Date.now()-day)}})}
  const audience=await db.marketingAudience.create({data:{scopeId,name:city,sources:['RAW_LEAD'],locations:[city],createdBy:me.id}});
  const row=await as(me,c=>emails.createEmail(c,{name,audienceId:audience.id,content:{language:'en',subject:'Hello {{customerName}}',body:'<p>Synthetic</p>'},...more}));
  await as(me,c=>emails.prepareRecipients(c,row.id,v(row)));await as(me,c=>emails.submitEmail(c,row.id,v(row)));return approve(emails.getEmail,row.id)};
 const account=async platform=>{const find=()=>db.marketingSocialAccount.findFirst({where:{scopeId,platform,status:'CONNECTED',NOT:{accountType:null}}});let a=await find();if(a)return a.id;
  const q=new URL((await as(me,c=>social.startConnection(c,{}))).authorizationUrl,'https://x.invalid').searchParams,t=await social.finishSignIn(w=>as(me,w),{state:q.get('state'),code:q.get('code')});
  await as(me,c=>social.connectAccounts(c,{attemptId:t.attemptId,accounts:t.accounts.filter(x=>!x.missing.length).map(({platform:p,providerAccountId})=>({platform:p,providerAccountId}))}));return(await find()).id};
 const post=async(name,more={},platform='FACEBOOK')=>{const accountId=await account(platform);
  const media=platform==='INSTAGRAM'?await db.marketingMedia.create({data:{scopeId,createdBy:me.id,objectKey:'marketing-media/'+randomUUID()+'.jpg',originalFilename:'synthetic.jpg',mimeType:'image/jpeg',sizeBytes:1000,width:1080,height:1080,altText:'Synthetic solar panels'}}):null;
  const row=await as(me,c=>posts.createPost(c,{name,platform,accountId,language:'en',caption:'Synthetic post '+name,...(media?{mediaId:media.id}:{}),...more}));
  await as(me,c=>posts.submitPost(c,row.id,v(row)));return approve(posts.getPost,row.id)};
 return{me,other,event,email,post};
}
const inMinutes=n=>localTime(new Date(Date.now()+n*60000),'Asia/Kolkata');
module.exports={db,make,user,as,iso,day,scopeId,inMinutes,toInstant,v};
