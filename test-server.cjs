const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),{Readable}=require('node:stream');
function memory(){
 const stores={};const match=(r,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(r,x)):k==='_id'&&!(v&&v.$ne!==undefined)?String(r[k])===String(v):v&&typeof v==='object'&&!(v instanceof Date)?Object.entries(v).every(([op,n])=>op==='$type'?typeof r[k]===n:op==='$exists'?(r[k]!==undefined)===n:op==='$ne'?r[k]!==n:op==='$gt'?r[k]>n:op==='$lt'?r[k]<n:op==='$lte'?r[k]<=n:false):r[k]===v);
 return {stores,collection(name){const rows=stores[name]||(stores[name]=[]);const apply=(r,u,fresh)=>{if(fresh)Object.assign(r,u.$setOnInsert);Object.assign(r,u.$set||{});for(const k of Object.keys(u.$unset||{}))delete r[k];for(const [k,n]of Object.entries(u.$inc||{}))r[k]=(r[k]||0)+n;};return {
  async createIndex(){},
  async findOneAndDelete(q){const i=rows.findIndex(r=>match(r,q));return i<0?null:rows.splice(i,1)[0];},
  async deleteOne(q){const i=rows.findIndex(r=>match(r,q));if(i>=0)rows.splice(i,1);return{};},
  async deleteMany(q){let count=0;for(let i=rows.length-1;i>=0;i--)if(match(rows[i],q)){rows.splice(i,1);count++;}return{deletedCount:count};},
  async insertOne(r){const d={_id:(rows.length+1).toString(16).padStart(24,'0'),...r};rows.push(d);return {insertedId:d._id};},
  async findOne(q){return rows.find(r=>match(r,q))||null;},
  async updateOne(q,u,opt={}){let r=rows.find(x=>match(x,q));const fresh=!r;if(!r){if(!opt.upsert)return {acknowledged:true,matchedCount:0,modifiedCount:0,upsertedCount:0,upsertedId:null};r={_id:(rows.length+1).toString(16).padStart(24,'0'),...q};rows.push(r);}const before=JSON.stringify(r);apply(r,u,fresh);return{acknowledged:true,matchedCount:fresh?0:1,modifiedCount:!fresh&&before!==JSON.stringify(r)?1:0,upsertedCount:fresh?1:0,upsertedId:fresh?r._id:null};},
  async findOneAndUpdate(q,u,opt={}){let r=rows.find(x=>match(x,q));const fresh=!r;if(!r){if(!opt.upsert)return null;r={...q};rows.push(r);}apply(r,u,fresh);return {...r};},
  find(q={}){const c={sort(){return c;},project(){return c;},limit(){return c;},async toArray(){return rows.filter(r=>match(r,q));}};return c;}
 };}};
}
function res(){return {headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(status,headers){this.status=status;Object.assign(this.headers,headers);},end(body){this.body=body;this.done?.();}};}
async function app(sharedDb,fetchImpl){
 const db=sharedDb||memory(),notices=[],mailbox=[];let mailDown=false;let handler;let payment={status:'success',paymentStatus:'SUCCESS',paymentId:'p-1',fraudStatus:1,price:'1500.00',paidPrice:'1500.00',currency:'TRY',basketId:'test-basket'};let initialization,initializationReply;const providerLookups=[];
 const context={__dirname,console:{log(){},error(){}},Buffer,URL,URLSearchParams,fetch:fetchImpl||(()=>{throw Error('No external mail in tests');}),process:{env:{MONGO_URI:'test',KH_MEMBER_MFA_KEY:'37'.repeat(32),ADMIN_SIFRE:'test-admin',IYZICO_API_KEY:'test',IYZICO_SECRET:'test'}},setTimeout,clearTimeout,setInterval:()=>({unref(){}}),require(name){
  if(name==='./verify-email')return {...require('./verify-email'),sendCode:(email,code)=>require('./verify-email').sendCode(email,code,'fixture',async(_url,init)=>{
   if(mailDown)throw Error('mail offline');
   const message=JSON.parse(init.body);
   mailbox.push({email:message.to[0],code:message.text.match(/\b\d{6}\b/)?.[0],subject:message.subject});
   return {ok:true,json:async()=>({id:'simulated'})};
  })};
  if(name==='http')return {createServer(h){handler=h;return {listen(){}};}};
  if(name==='mongodb')return {ObjectId:class {constructor(v){this.v=v;}toString(){return this.v;}static isValid(v){return /^[a-f0-9]{24}$/.test(v);}},MongoClient:{connect:async()=>({db:()=>db})}};
  if(name==='iyzipay')return function(){this.checkoutForm={retrieve(p,cb){providerLookups.push({type:'checkoutForm',...p});cb(null,payment);}};this.payment={retrieve(p,cb){providerLookups.push({type:'payment',...p});cb(null,payment);}};this.checkoutFormInitialize={create(p,cb){initialization=p;payment.basketId=p.basketId;payment.conversationId=p.conversationId;cb(null,initializationReply||{status:'success',token:'test-checkout-token',checkoutFormContent:'<div>Test payment form</div>'});}};};
  if(name==='./member-notifications')return {createMemberNotifications:()=>({flush:async()=>{},enqueue:async(...args)=>notices.push(args)})};
  return require(name.startsWith('./')?path.join(__dirname,name):name);
 }};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'server.js'),'utf8'),context);await vm.runInContext('dbReady',context);
 return {db,notices,mailbox,providerLookups,setMailDown(v){mailDown=v},async signup(data,headers={}){
   const start=await this.request('/api/kayit',data,headers);
   if(start.status!==202)return start;
   const {challenge}=JSON.parse(start.body);
   return this.request('/api/kayit/dogrula',{...data,challenge,code:mailbox.at(-1).code},headers);
  },setPayment(p){payment={...payment,...p};},setInitializationReply(reply){initializationReply=reply;},getInitialization(){return initialization;},async request(url,body,headers={},method=body===undefined?'GET':'POST'){const req=Readable.from(body===undefined?[]:[typeof body==='string'?body:JSON.stringify(body)]);Object.assign(req,{url,method,headers,socket:{remoteAddress:'test'}});const r=res(),ended=new Promise(resolve=>r.done=resolve);await handler(req,r);await ended;await new Promise(setImmediate);return r;}};
}
// Synthetic data for the in-memory payment provider only.
const checkoutBuyer={ad:'Örnek Satıcı',faturaTc:'12345678901',faturaTel:'0535 000 00 00',faturaIl:'İzmir',faturaAdres:'Örnek Mahallesi Test Sokak 1'};
module.exports={memory,app,checkoutBuyer};
