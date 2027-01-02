
const express=require('express');const path=require('path');const crypto=require('crypto');
let Pool; try{Pool=require('pg').Pool}catch{}
const app=express();app.set('trust proxy',1);app.disable('x-powered-by');
app.use(express.json({limit:'1mb',verify:(req,res,buf)=>{req.rawBody=Buffer.from(buf)}}));
app.use((err,req,res,next)=>{if(err&&(err.type==='entity.parse.failed'||err instanceof SyntaxError))
  return res.status(400).json({ok:false,error:'Invalid JSON'});next(err)});
// Same-origin guard for cookie-authenticated mutations (defence in depth with SameSite=Lax).
app.use((req,res,next)=>{if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin){
  try{if(new URL(req.headers.origin).host!==req.headers.host)return res.status(403).json({error:'Cross-origin request blocked'})}catch{return res.status(403).json({error:'Bad origin'})}}
  next()});
// Launch offer: one Standard package only (single teacher, up to 50 students).
// Legacy tier values (starter/growth/pro) are accepted from old clients/data and normalized.
const BILLING_PLANS={standard:{name:'Standard',inr:499,usd:39,eur:35,max_teachers:1,max_students:50}};
const normalizeBillingPlan=()=>'standard';
const mem={studios:[{id:1,name:'Pilates With Neelam (Demo)',slug:'demo',timezone:'Asia/Kolkata',plan:'standard',status:'trial',trial_ends:'2027-01-12'}],
students:[{id:1,studio_id:1,name:'Priya Sharma',phone:'+91 ••••• •••••',plan:'Plan A',credits:7,status:'active'},{id:2,studio_id:1,name:'Emma Wilson',phone:'+44 ••••• •••••',plan:'Plan B',credits:9,status:'active'}],
classes:[{id:1,studio_id:1,title:'Mat Pilates',starts_at:new Date(Date.now()+864e5).toISOString(),capacity:6,booked:2},{id:2,studio_id:1,title:'Reformer',starts_at:new Date(Date.now()+900e5).toISOString(),capacity:6,booked:1}],
bookings:[{id:1,studio_id:1,student:'Priya Sharma',class_title:'Mat Pilates',status:'booked'}],
payments:[{id:1,studio_id:1,student:'Priya Sharma',amount:3000,status:'paid',method:'UPI'}],
messages:[{id:1,studio_id:1,direction:'in',body:'book tomorrow 5pm',created_at:new Date().toISOString()}],
users:[],sessions:new Map(),authTokens:[],emailOutbox:[],subscriptions:[],billingEvents:[],metaConnections:[],settingsByStudio:{},settings:{demo_price:0,demo_prevent_duplicates:true,cancel_cutoff_hours:1,carryforward_max:3,student_reminder_evening_time:'19:00',student_reminder_hours_before:2,teacher_alert_hours_before:1,class_capacity:6,plan_ab_days:[1,3,5],plan_c_days:[1,2,3,4,5],allow_data_export:true},setupSettings:{},leads:[]};
let pool=null;
if(process.env.DATABASE_URL&&Pool) pool=new Pool({connectionString:process.env.DATABASE_URL});
async function migrate(){if(!pool)return console.log('In-memory fallback (no DATABASE_URL)');
await pool.query(`CREATE TABLE IF NOT EXISTS studios(id SERIAL PRIMARY KEY,name TEXT,slug TEXT UNIQUE,timezone TEXT,plan TEXT,status TEXT,trial_ends DATE,wa_phone_id TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS students(id SERIAL PRIMARY KEY,studio_id INT REFERENCES studios(id),name TEXT,phone TEXT,plan TEXT,credits INT DEFAULT 0,status TEXT,created_at TIMESTAMPTZ DEFAULT now(),UNIQUE(studio_id,phone));
CREATE TABLE IF NOT EXISTS classes(id SERIAL PRIMARY KEY,studio_id INT REFERENCES studios(id),title TEXT,starts_at TIMESTAMPTZ,capacity INT DEFAULT 6,booked INT DEFAULT 0,status TEXT DEFAULT 'scheduled');
CREATE TABLE IF NOT EXISTS bookings(id SERIAL PRIMARY KEY,studio_id INT,student_id INT,class_id INT,status TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS payments(id SERIAL PRIMARY KEY,studio_id INT,student_id INT,amount NUMERIC,status TEXT,method TEXT,provider_ref TEXT,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS messages(id SERIAL PRIMARY KEY,studio_id INT,direction TEXT,phone TEXT,body TEXT,wa_message_id TEXT UNIQUE,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS subscriptions(id SERIAL PRIMARY KEY,studio_id INT,plan TEXT,status TEXT,current_period_end TIMESTAMPTZ,provider TEXT,provider_ref TEXT);
CREATE TABLE IF NOT EXISTS settings(studio_id INT PRIMARY KEY,data JSONB DEFAULT '{}');
CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY,studio_id INT REFERENCES studios(id) ON DELETE CASCADE,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT DEFAULT 'owner',created_at TIMESTAMPTZ DEFAULT now(),last_login_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id INT REFERENCES users(id) ON DELETE CASCADE,expires_at TIMESTAMPTZ NOT NULL,created_at TIMESTAMPTZ DEFAULT now(),last_seen_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_users_studio ON users(studio_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS leads(id SERIAL PRIMARY KEY,ref TEXT UNIQUE,name TEXT,phone TEXT,plan TEXT,source TEXT,status TEXT DEFAULT 'new',created_at TIMESTAMPTZ DEFAULT now());`);
await pool.query(`INSERT INTO studios(name,slug,timezone,plan,status,trial_ends) VALUES('Pilates With Neelam (Demo)','demo','Asia/Kolkata','standard','trial',CURRENT_DATE+14) ON CONFLICT(slug) DO NOTHING`);
await pool.query(`ALTER TABLE studios ADD COLUMN IF NOT EXISTS setup_ref TEXT UNIQUE;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS owner_name TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS language TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS studio_type TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS wa_number TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS teacher_phone TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS currency TEXT;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS setup_step INT DEFAULT 1;
ALTER TABLE studios ADD COLUMN IF NOT EXISTS setup_status TEXT DEFAULT 'in_progress';
ALTER TABLE studios ADD COLUMN IF NOT EXISTS checklist JSONB DEFAULT '{}';
ALTER TABLE studios ADD COLUMN IF NOT EXISTS setup_data JSONB DEFAULT '{}';
ALTER TABLE studios ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE classes ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS student TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS class_title TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'WhatsApp';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS student TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users(lower(email));
CREATE INDEX IF NOT EXISTS idx_studios_setup_ref ON studios(setup_ref);`);
await pool.query(`UPDATE studios SET plan='standard' WHERE plan IS DISTINCT FROM 'standard';
UPDATE subscriptions SET plan='standard' WHERE plan IS DISTINCT FROM 'standard';
UPDATE leads SET plan='standard' WHERE plan IS DISTINCT FROM 'standard'`);
await pool.query(`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cycle TEXT DEFAULT 'monthly';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'INR';
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS amount NUMERIC;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS grace_ends TIMESTAMPTZ;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
CREATE TABLE IF NOT EXISTS billing_events(id SERIAL PRIMARY KEY,provider TEXT,event_id TEXT UNIQUE,event_type TEXT,studio_id INT,provider_ref TEXT,status TEXT,payload JSONB,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS meta_connections(studio_id INT PRIMARY KEY,waba_id TEXT,phone_number_id TEXT,display_name TEXT,status TEXT DEFAULT 'pending',updated_at TIMESTAMPTZ DEFAULT now());
ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS business_id TEXT;
ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS access_token_encrypted TEXT;
ALTER TABLE meta_connections ADD COLUMN IF NOT EXISTS connected_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS auth_tokens(token_hash TEXT PRIMARY KEY,user_id INT REFERENCES users(id) ON DELETE CASCADE,purpose TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id,purpose);`);
console.log('Postgres migrated + demo seeded');}

// ---------- Auth: email + scrypt password, httpOnly session cookie ----------
const util=require('util');const scryptAsync=util.promisify(crypto.scrypt);
const SESSION_COOKIE='cb_session';const SESSION_DAYS=30;
const DEFAULT_TIMETABLE={days:[1,2,3,4,5],capacity:6,generate_days:14,slots:[{title:'Mat Pilates',time:'08:00',capacity:6,days:[1,2,3,4,5]},{title:'Reformer',time:'09:30',capacity:6,days:[1,2,3,4,5]},{title:'Mat Pilates',time:'17:00',capacity:6,days:[1,2,3,4,5]},{title:'Reformer',time:'19:00',capacity:6,days:[1,2,3,4,5]}]};
const DEFAULT_STUDENT_PLANS=[{name:'Plan A',classes:8,price:3000},{name:'Plan B',classes:12,price:5000},{name:'Plan C',classes:20,price:8000}];
const DEFAULT_SETTINGS={demo_price:0,demo_prevent_duplicates:true,cancel_cutoff_hours:1,carryforward_max:3,student_reminder_evening_time:'19:00',student_reminder_hours_before:2,teacher_alert_hours_before:1,class_capacity:6,plan_ab_days:[1,3,5],plan_c_days:[1,2,3,4,5],allow_data_export:true,
whatsapp:{number:'',teacher_number:'',display_name:'',status:'pending_connection'},timetable:DEFAULT_TIMETABLE,student_plans:DEFAULT_STUDENT_PLANS,billing:{plan:'standard',plan_name:'Standard',max_teachers:1,max_students:50,cycle:'monthly',currency:'INR',price:499,cycle_price:499,annual_note:'Annual billing: 2 months free (pay 10 months)',meta_fees_included:false,trial_days:14,status:'trial'}};
const cleanEmail=v=>String(v??'').trim().toLowerCase().slice(0,160);
const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v||'');
async function hashPassword(password){
  const salt=crypto.randomBytes(16);const N=16384,r=8,p=1;
  const key=await scryptAsync(String(password),salt,64,{N,r,p});
  return ['scrypt',N,r,p,salt.toString('base64'),key.toString('base64')].join('$');}
async function verifyPassword(password,stored){
  try{const[tag,N,r,p,saltB64,keyB64]=String(stored||'').split('$');if(tag!=='scrypt')return false;
    const expected=Buffer.from(keyB64,'base64');
    const key=await scryptAsync(String(password),Buffer.from(saltB64,'base64'),expected.length,{N:+N,r:+r,p:+p});
    return key.length===expected.length&&crypto.timingSafeEqual(key,expected);}catch{return false}}
const DUMMY_HASH_PROMISE=hashPassword(crypto.randomBytes(18).toString('hex'));
function parseCookies(req){const out={};for(const part of String(req.headers.cookie||'').split(';')){
  const i=part.indexOf('=');if(i>0)out[part.slice(0,i).trim()]=decodeURIComponent(part.slice(i+1).trim())}return out}
const cookieSecure=req=>req.secure||req.headers['x-forwarded-proto']==='https'||
  !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host||'');
function setSessionCookie(req,res,token){
  const secure=cookieSecure(req);
  res.setHeader('Set-Cookie',`${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS*86400}${secure?'; Secure':''}`);}
function clearSessionCookie(req,res){
  const secure=cookieSecure(req);
  res.setHeader('Set-Cookie',`${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure?'; Secure':''}`);}
const tokenHash=t=>crypto.createHash('sha256').update(String(t)).digest('hex');
async function createSession(req,res,userId){
  const token=crypto.randomBytes(32).toString('base64url');const h=tokenHash(token);
  const expires=new Date(Date.now()+SESSION_DAYS*864e5);
  if(pool)await pool.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)',[h,userId,expires]);
  else mem.sessions.set(h,{user_id:userId,expires_at:expires.toISOString()});
  setSessionCookie(req,res,token);return token;}
async function destroySession(req,res){
  const token=parseCookies(req)[SESSION_COOKIE];
  if(token){const h=tokenHash(token);
    if(pool){try{await pool.query('DELETE FROM sessions WHERE token_hash=$1',[h])}catch{}}
    else mem.sessions.delete(h);}
  clearSessionCookie(req,res);}
function publicUser(u){return u?{id:u.id,name:u.name,email:u.email,role:u.role||'owner',studio_id:u.studio_id,email_verified:!!u.email_verified_at}:null}
async function findUserByEmail(email){
  email=cleanEmail(email);
  if(pool){const r=await pool.query('SELECT * FROM users WHERE lower(email)=$1 LIMIT 1',[email]);return r.rows[0]||null}
  return mem.users.find(u=>u.email===email)||null;}
async function findUserById(id){
  if(pool){const r=await pool.query('SELECT * FROM users WHERE id=$1',[id]);return r.rows[0]||null}
  return mem.users.find(u=>+u.id===+id)||null;}
async function getStudioById(id){
  if(pool){const r=await pool.query('SELECT * FROM studios WHERE id=$1',[id]);return r.rows[0]||null}
  return mem.studios.find(x=>+x.id===+id)||null;}
async function demoStudio(){
  if(pool){const r=await pool.query("SELECT * FROM studios WHERE slug='demo' ORDER BY id LIMIT 1");if(r.rows[0])return r.rows[0]}
  return mem.studios.find(x=>x.slug==='demo')||mem.studios[0];}
async function loadAuth(req){
  const token=parseCookies(req)[SESSION_COOKIE];if(!token)return null;
  const h=tokenHash(token);let userId=null;
  if(pool){const r=await pool.query('SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at>now()',[h]);
    if(!r.rows[0])return null;userId=r.rows[0].user_id;
    pool.query('UPDATE sessions SET last_seen_at=now() WHERE token_hash=$1',[h]).catch(()=>{});}
  else{const sess=mem.sessions.get(h);if(!sess||new Date(sess.expires_at)<=new Date()){mem.sessions.delete(h);return null}userId=sess.user_id;}
  const user=await findUserById(userId);if(!user)return null;
  const studio=await getStudioById(user.studio_id);if(!studio)return null;
  return {user,studio};}
async function optionalAuth(req,res,next){try{req.auth=await loadAuth(req)}catch(e){console.error('auth load',e);req.auth=null}next()}
async function requireAuth(req,res,next){
  try{req.auth=req.auth||await loadAuth(req)}catch(e){console.error('auth load',e)}
  if(!req.auth)return res.status(401).json({ok:false,error:'Please log in to view your studio',login_url:'/login'});
  next();}
// Basic per-IP+email throttle for credential endpoints.
const authAttempts=new Map();
function authRateLimit(req,res,next){
  const key=(req.ip||'')+'|'+cleanEmail(req.body?.email||req.body?.account?.email||req.body?.studio?.email);
  const now=Date.now();const hits=(authAttempts.get(key)||[]).filter(t=>now-t<15*6e4);
  if(hits.length>=30)return res.status(429).json({ok:false,error:'Too many attempts — please wait a few minutes'});
  hits.push(now);authAttempts.set(key,hits);next();}
function validateCredentials(body={}){
  const fields={};const email=cleanEmail(body.email);const password=String(body.password||'');
  if(!validEmail(email))fields.email='Enter a valid email';
  if(password.length<8)fields.password='Password must be at least 8 characters';
  if(password.length>200)fields.password='Password is too long';
  return {email,password,fields};}
async function createStudioRecord({name,owner_name='',email='',timezone='Asia/Kolkata',plan='standard',country='',city='',language='en',currency='INR'}){plan=normalizeBillingPlan(plan);
  const slugBase=(String(name||'studio').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'studio').slice(0,50);
  const slug=slugBase+'-'+crypto.randomBytes(3).toString('hex');
  const trialEnds=new Date(Date.now()+14*864e5);
  if(pool){
    const r=await pool.query(`INSERT INTO studios(name,slug,timezone,plan,status,trial_ends,owner_name,email,city,country,language,currency,setup_status)
      VALUES($1,$2,$3,$4,'trial',$5,$6,$7,$8,$9,$10,$11,'in_progress') RETURNING *`,
      [name,slug,timezone,plan,trialEnds.toISOString().slice(0,10),owner_name,email,city,country,language,currency]);
    const studio=r.rows[0];
    await pool.query(`INSERT INTO settings(studio_id,data) VALUES($1,$2) ON CONFLICT(studio_id) DO NOTHING`,[studio.id,JSON.stringify(DEFAULT_SETTINGS)]);
    await pool.query(`INSERT INTO subscriptions(studio_id,plan,status,current_period_end,provider) VALUES($1,$2,'trial',now()+interval '14 days','razorpay')`,[studio.id,plan]);
    return studio;}
  const studio={id:Math.max(0,...mem.studios.map(x=>+x.id||0))+1,name,slug,timezone,plan,status:'trial',
    trial_ends:trialEnds.toISOString().slice(0,10),owner_name,email,city,country,language,currency,setup_status:'in_progress'};
  mem.studios.push(studio);mem.settingsByStudio[studio.id]={...DEFAULT_SETTINGS};
  return studio;}
async function createUserRecord({studio_id,name,email,password_hash}){
  if(pool){const r=await pool.query(`INSERT INTO users(studio_id,name,email,password_hash,role) VALUES($1,$2,$3,$4,'owner') RETURNING *`,
    [studio_id,name,email,password_hash]);return r.rows[0]}
  const user={id:Math.max(0,...mem.users.map(x=>+x.id||0))+1,studio_id,name,email,password_hash,role:'owner',created_at:new Date().toISOString()};
  mem.users.push(user);return user;}


// ---------- Email + one-time auth tokens (password reset / email verification) ----------
// Delivery: Resend if RESEND_API_KEY set, else generic EMAIL_WEBHOOK_URL POST,
// else recorded in-memory only and reported honestly as not delivered.
const emailConfig=()=>({provider:process.env.RESEND_API_KEY?'resend':(process.env.EMAIL_WEBHOOK_URL?'webhook':'none'),
  from:process.env.EMAIL_FROM||'ClassBookingOnChat <support@classbookingonchat.com>',
  baseUrl:(process.env.PUBLIC_BASE_URL||'https://classbookingonchat.com').replace(/\/$/,'')});
async function sendEmail({to,subject,text}){
  const cfg=emailConfig();
  try{
    if(cfg.provider==='resend'){
      const r=await fetch('https://api.resend.com/emails',{method:'POST',
        headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({from:cfg.from,to:[to],subject,text})});
      if(!r.ok)throw new Error('Resend '+r.status);return{delivered:true,provider:'resend'};}
    if(cfg.provider==='webhook'){
      const r=await fetch(process.env.EMAIL_WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json',
        ...(process.env.EMAIL_WEBHOOK_SECRET?{Authorization:'Bearer '+process.env.EMAIL_WEBHOOK_SECRET}:{})},
        body:JSON.stringify({from:cfg.from,to,subject,text})});
      if(!r.ok)throw new Error('Email webhook '+r.status);return{delivered:true,provider:'webhook'};}
  }catch(e){console.error('sendEmail',e.message);return{delivered:false,provider:cfg.provider,error:e.message}}
  mem.emailOutbox.push({to,subject,text,at:new Date().toISOString()});
  return{delivered:false,provider:'none',note:'No email provider configured (set RESEND_API_KEY or EMAIL_WEBHOOK_URL)'};}
async function issueAuthToken(user,purpose){
  const token=crypto.randomBytes(32).toString('base64url');const h=tokenHash(token);
  const hours=purpose==='password_reset'?1:48;const expires=new Date(Date.now()+hours*36e5);
  if(pool){await pool.query('UPDATE auth_tokens SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL',[user.id,purpose]);
    await pool.query('INSERT INTO auth_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,$3,$4)',[h,user.id,purpose,expires]);}
  else{mem.authTokens.forEach(t=>{if(t.user_id===user.id&&t.purpose===purpose&&!t.used_at)t.used_at=new Date().toISOString()});
    mem.authTokens.push({token_hash:h,user_id:user.id,purpose,expires_at:expires.toISOString(),used_at:null});}
  const path=purpose==='password_reset'?'/login?reset_token=':'/login?verify_token=';
  const link=emailConfig().baseUrl+path+encodeURIComponent(token);
  const subject=purpose==='password_reset'?'Reset your ClassBookingOnChat password':'Verify your ClassBookingOnChat email';
  const text=(purpose==='password_reset'
    ?`Hi ${user.name||'there'},\n\nReset your password (link valid 1 hour, single use):\n${link}\n\nIf you did not ask for this, ignore this email. Never share passwords or OTPs.`
    :`Hi ${user.name||'there'},\n\nVerify your email for ClassBookingOnChat (link valid 48 hours):\n${link}\n\nIf you did not create this account, ignore this email.`);
  const sent=await sendEmail({to:user.email,subject,text});
  // Token/link never returned by API; tests read mem.emailOutbox in-memory only.
  return sent;}
async function consumeAuthToken(token,purpose){
  if(!token||String(token).length<20)return null;const h=tokenHash(token);
  if(pool){const r=await pool.query(`UPDATE auth_tokens SET used_at=now() WHERE token_hash=$1 AND purpose=$2
    AND used_at IS NULL AND expires_at>now() RETURNING user_id`,[h,purpose]);
    return r.rows[0]?findUserById(r.rows[0].user_id):null;}
  const t=mem.authTokens.find(x=>x.token_hash===h&&x.purpose===purpose&&!x.used_at&&new Date(x.expires_at)>new Date());
  if(!t)return null;t.used_at=new Date().toISOString();return findUserById(t.user_id);}

app.get('/api/health',(req,res)=>res.json({ok:true,db:pool?'postgres':'memory',time:new Date().toISOString()}));
app.post('/api/auth/signup',authRateLimit,async(req,res)=>{
  try{
    const body=req.body||{};const {email,password,fields}=validateCredentials(body);
    const name=String(body.name||body.owner_name||'').trim().slice(0,120);
    const studioName=String(body.studio_name||body.studioName||'').trim().slice(0,120);
    if(name.length<2)fields.name='Your name is required';
    if(studioName.length<2)fields.studio_name='Studio name is required';
    if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
    if(await findUserByEmail(email))return res.status(409).json({ok:false,error:'An account with this email already exists — please log in',fields:{email:'Already registered'}});
    const studio=await createStudioRecord({name:studioName,owner_name:name,email,
      timezone:String(body.timezone||'Asia/Kolkata').slice(0,60),plan:normalizeBillingPlan(body.plan),
      country:String(body.country||'').slice(0,60),city:String(body.city||'').slice(0,80)});
    let user;
    try{user=await createUserRecord({studio_id:studio.id,name,email,password_hash:await hashPassword(password)});}
    catch(e){if(e.code==='23505')return res.status(409).json({ok:false,error:'An account with this email already exists — please log in'});throw e}
    await createSession(req,res,user.id);issueAuthToken(user,'email_verify').catch(()=>{});
    res.status(201).json({ok:true,user:publicUser(user),studio,app_url:'/app',setup_url:'/#setup'});
  }catch(e){console.error('signup',e);res.status(500).json({ok:false,error:'Could not create account — please retry'})}
});
app.post('/api/auth/login',authRateLimit,async(req,res)=>{
  try{
    const {email,password,fields}=validateCredentials(req.body||{});
    if(!validEmail(email)||!password)return res.status(400).json({ok:false,error:'Enter your email and password',fields});
    const user=await findUserByEmail(email);
    const ok=await verifyPassword(password,user?user.password_hash:await DUMMY_HASH_PROMISE);
    if(!user||!ok)return res.status(401).json({ok:false,error:'Email or password is incorrect'});
    if(pool)pool.query('UPDATE users SET last_login_at=now() WHERE id=$1',[user.id]).catch(()=>{});
    await createSession(req,res,user.id);
    const studio=await getStudioById(user.studio_id);
    res.json({ok:true,user:publicUser(user),studio,app_url:'/app'});
  }catch(e){console.error('login',e);res.status(500).json({ok:false,error:'Could not log in — please retry'})}
});
app.post('/api/auth/logout',async(req,res)=>{await destroySession(req,res);res.json({ok:true})});
app.get('/api/auth/me',optionalAuth,(req,res)=>{
  if(!req.auth)return res.status(401).json({ok:false,error:'Not logged in'});
  res.json({ok:true,user:publicUser(req.auth.user),studio:req.auth.studio});});
app.post('/api/auth/password-reset/request',authRateLimit,async(req,res)=>{
  const email=cleanEmail(req.body?.email);
  // Always same response: no account enumeration.
  try{if(validEmail(email)){const user=await findUserByEmail(email);
    if(user)await issueAuthToken(user,'password_reset');}}catch(e){console.error('reset request',e)}
  res.json({ok:true,message:'If an account exists for that email, a reset link is on its way (valid 1 hour).',
    email_delivery:emailConfig().provider==='none'?'not_configured':'configured'});});
app.post('/api/auth/password-reset/confirm',authRateLimit,async(req,res)=>{
  try{const password=String(req.body?.password||'');
    if(password.length<8||password.length>200)return res.status(400).json({ok:false,error:'Password must be at least 8 characters'});
    const user=await consumeAuthToken(req.body?.token,'password_reset');
    if(!user)return res.status(400).json({ok:false,error:'Reset link is invalid, expired or already used — request a new one'});
    const hash=await hashPassword(password);
    if(pool){await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2',[hash,user.id]);
      await pool.query('DELETE FROM sessions WHERE user_id=$1',[user.id]);}
    else{user.password_hash=hash;for(const[k,v]of mem.sessions)if(v.user_id===user.id)mem.sessions.delete(k);}
    clearSessionCookie(req,res);
    res.json({ok:true,message:'Password updated. Please log in with your new password.',login_url:'/login'});
  }catch(e){console.error('reset confirm',e);res.status(500).json({ok:false,error:'Could not reset password — please retry'})}});
app.post('/api/auth/email-verification/request',requireAuth,async(req,res)=>{
  if(req.auth.user.email_verified_at)return res.json({ok:true,already_verified:true});
  const sent=await issueAuthToken(req.auth.user,'email_verify');
  res.json({ok:true,delivered:sent.delivered,provider:sent.provider,
    message:sent.delivered?'Verification email sent (valid 48 hours).':'Email provider not configured yet — contact support@classbookingonchat.com.'});});
app.post('/api/auth/email-verification/confirm',authRateLimit,async(req,res)=>{
  try{const user=await consumeAuthToken(req.body?.token,'email_verify');
    if(!user)return res.status(400).json({ok:false,error:'Verification link is invalid, expired or already used'});
    if(pool)await pool.query('UPDATE users SET email_verified_at=now() WHERE id=$1',[user.id]);
    else user.email_verified_at=new Date().toISOString();
    res.json({ok:true,email_verified:true,message:'Email verified. Please log in.'});
  }catch(e){console.error('verify confirm',e);res.status(500).json({ok:false,error:'Could not verify email — please retry'})}});


// ---------- Studio-scoped data APIs (private) + labelled public demo APIs ----------
const SETTING_KEYS=['demo_price','demo_prevent_duplicates','cancel_cutoff_hours','carryforward_max','student_reminder_evening_time','student_reminder_hours_before','teacher_alert_hours_before','class_capacity','plan_ab_days','plan_c_days','allow_data_export','whatsapp','timetable','student_plans','billing'];
const clampSetting=(v,d,min,max)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d};
function sanitizeNestedSettings(body,base,out){
  const cleanS=(v,max=160)=>String(v??'').trim().slice(0,max);
  const phone=v=>{let p=cleanS(v,24).replace(/[\s()-]/g,'');if(p.startsWith('00'))p='+'+p.slice(2);return /^\+?\d{8,15}$/.test(p)?p:''};
  const daysOf=(v,d)=>{const a=[...new Set((Array.isArray(v)?v:[]).map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=6))];return a.length?a.sort((x,y)=>((x+6)%7)-((y+6)%7)):d};
  if(body.whatsapp&&typeof body.whatsapp==='object'||base.whatsapp){
    const w={...(base.whatsapp||{}),...(body.whatsapp||{})};
    out.whatsapp={number:phone(w.number),teacher_number:phone(w.teacher_number),display_name:cleanS(w.display_name,120),status:cleanS(w.status||'pending_connection',40)};}
  if(body.timetable&&typeof body.timetable==='object'||base.timetable){
    const t={...(base.timetable||{}),...(body.timetable||{})};const days=daysOf(t.days,DEFAULT_TIMETABLE.days);
    const cap=Math.round(clampSetting(t.capacity??out.class_capacity,6,1,50));
    const slotsIn=Array.isArray(t.slots)&&t.slots.length?t.slots:DEFAULT_TIMETABLE.slots;
    out.timetable={days,capacity:cap,generate_days:Math.round(clampSetting(t.generate_days,14,1,31)),
      slots:slotsIn.slice(0,8).map((sl,i)=>({title:cleanS(sl.title||sl.name||DEFAULT_TIMETABLE.slots[i%4].title,80),
        time:/^\d{1,2}:\d{2}$/.test(cleanS(sl.time,5))?cleanS(sl.time,5).padStart(5,'0'):DEFAULT_TIMETABLE.slots[i%4].time,
        capacity:Math.round(clampSetting(sl.capacity??cap,cap,1,50)),days:daysOf(sl.days,days)}))};}
  const plansIn=Array.isArray(body.student_plans)?body.student_plans:(Array.isArray(base.student_plans)?base.student_plans:null);
  if(plansIn)out.student_plans=(plansIn.length?plansIn:DEFAULT_STUDENT_PLANS).slice(0,6).map((pl,i)=>({
    name:cleanS(pl.name||DEFAULT_STUDENT_PLANS[i]?.name||('Plan '+(i+1)),40),
    classes:Math.round(clampSetting(pl.classes,DEFAULT_STUDENT_PLANS[i]?.classes||8,1,100)),
    price:clampSetting(pl.price,DEFAULT_STUDENT_PLANS[i]?.price||0,0,1000000)}));
  if(body.billing&&typeof body.billing==='object'||base.billing){
    const b={...(base.billing||{}),...(body.billing||{})};
    const bp=normalizeBillingPlan(b.plan);
    const cur=cleanS(b.currency||'INR',3).toUpperCase();const cyc=b.cycle==='annual'?'annual':'monthly';
    const pr=cur==='INR'?BILLING_PLANS[bp].inr:cur==='EUR'?BILLING_PLANS[bp].eur:BILLING_PLANS[bp].usd;
    out.billing={plan:bp,plan_name:BILLING_PLANS[bp].name,max_teachers:BILLING_PLANS[bp].max_teachers,
      max_students:BILLING_PLANS[bp].max_students,
      cycle:cyc,currency:cur,price:pr,cycle_price:pr==null?null:(cyc==='annual'?pr*10:pr),
      annual_note:'Annual billing: 2 months free (pay 10 months)',meta_fees_included:false,
      trial_days:14,status:cleanS(b.status||'trial',40)};}
}
function sanitizeSettings(body={},base=DEFAULT_SETTINGS){
  const out={...DEFAULT_SETTINGS,...base};
  if('demo_price' in body)out.demo_price=clampSetting(body.demo_price,0,0,100000);
  if('demo_prevent_duplicates' in body)out.demo_prevent_duplicates=body.demo_prevent_duplicates!==false&&body.demo_prevent_duplicates!=='false';
  if('cancel_cutoff_hours' in body)out.cancel_cutoff_hours=clampSetting(body.cancel_cutoff_hours,1,0,72);
  if('carryforward_max' in body)out.carryforward_max=Math.round(clampSetting(body.carryforward_max,3,0,30));
  if('student_reminder_evening_time' in body&&/^\d{2}:\d{2}$/.test(String(body.student_reminder_evening_time)))out.student_reminder_evening_time=String(body.student_reminder_evening_time);
  if('student_reminder_hours_before' in body)out.student_reminder_hours_before=clampSetting(body.student_reminder_hours_before,2,0,24);
  if('teacher_alert_hours_before' in body)out.teacher_alert_hours_before=clampSetting(body.teacher_alert_hours_before,1,0,24);
  if('class_capacity' in body||'capacity' in body)out.class_capacity=Math.round(clampSetting(body.class_capacity??body.capacity,6,1,50));
  for(const k of['plan_ab_days','plan_c_days'])if(k in body){
    const days=[...new Set((Array.isArray(body[k])?body[k]:[]).map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=6))];
    if(days.length)out[k]=days.sort((a,b)=>((a+6)%7)-((b+6)%7));}
  if('allow_data_export' in body)out.allow_data_export=body.allow_data_export!==false&&body.allow_data_export!=='false';
  sanitizeNestedSettings(body||{},base||{},out);
  return Object.fromEntries(SETTING_KEYS.map(k=>[k,out[k]]));}
async function getStudioSettings(studioId,isDemo=false){
  if(pool){try{const r=await pool.query('SELECT data FROM settings WHERE studio_id=$1',[studioId]);
    const data=r.rows[0]?.data||{};return sanitizeSettings(data,sanitizeSettings(data));}catch(e){console.error('settings get',e)}}
  if(isDemo)return sanitizeSettings(mem.settings);
  const saved=mem.settingsByStudio[studioId]||mem.setupSettings[studioId]||{};
  return sanitizeSettings(saved,sanitizeSettings(saved));}
async function applySettingsSideEffects(studioId,next,body){
  if(!body||typeof body!=='object')return;
  const studio=await getStudioById(studioId);if(!studio||studio.slug==='demo')return;
  const setupData=(studio.setup_data&&typeof studio.setup_data==='object')?{...studio.setup_data}:{};
  if(body.whatsapp)setupData.whatsapp={...(setupData.whatsapp||{}),...next.whatsapp};
  if(body.timetable)setupData.timetable=next.timetable;
  if(body.student_plans)setupData.student_plans=next.student_plans;
  if(body.billing)setupData.billing={...(setupData.billing||{}),...next.billing};
  if(pool){
    await pool.query(`UPDATE studios SET wa_number=COALESCE(NULLIF($1,''),wa_number),teacher_phone=COALESCE(NULLIF($2,''),teacher_phone),
      plan=$3,currency=$4,setup_data=$5,updated_at=now() WHERE id=$6`,
      [next.whatsapp?.number||'',next.whatsapp?.teacher_number||'',next.billing?.plan||studio.plan,next.billing?.currency||studio.currency||'INR',JSON.stringify(setupData),studioId]);
    if(body.timetable){
      const d=normalizeSetup({...setupData,studio:{...(setupData.studio||{}),name:studio.name,country:studio.country||setupData.studio?.country,timezone:studio.timezone}});
      await pool.query(`DELETE FROM classes WHERE studio_id=$1 AND source='setup'`,[studioId]);
      for(const c of generateClasses(d,studioId))
        await pool.query(`INSERT INTO classes(studio_id,title,starts_at,capacity,booked,status,source) VALUES($1,$2,$3,$4,0,'scheduled','setup')`,[studioId,c.title,c.starts_at,c.capacity]);
    }
  }else{
    if(next.whatsapp?.number)studio.wa_number=next.whatsapp.number;
    if(next.whatsapp?.teacher_number)studio.teacher_phone=next.whatsapp.teacher_number;
    if(next.billing?.plan)studio.plan=next.billing.plan;
    if(next.billing?.currency)studio.currency=next.billing.currency;
    studio.setup_data=setupData;
    if(body.timetable){
      const d=normalizeSetup({...setupData,studio:{...(setupData.studio||{}),name:studio.name,country:studio.country||setupData.studio?.country,timezone:studio.timezone}});
      mem.classes=mem.classes.filter(c=>!(+c.studio_id===+studioId&&c.source==='setup'));
      mem.classes.push(...generateClasses(d,studioId).map((c,i)=>({id:Date.now()+i,...c})));
    }
  }
}
async function saveStudioSettings(studioId,body,isDemo=false){
  const current=await getStudioSettings(studioId,isDemo);
  const next=sanitizeSettings(body||{},current);
  if(pool){
    const r=await pool.query('SELECT data FROM settings WHERE studio_id=$1',[studioId]);
    const merged={...(r.rows[0]?.data||{}),...next};
    await pool.query(`INSERT INTO settings(studio_id,data) VALUES($1,$2) ON CONFLICT(studio_id) DO UPDATE SET data=EXCLUDED.data`,
      [studioId,JSON.stringify(merged)]);}
  else if(isDemo){mem.settings=next}
  else{mem.settingsByStudio[studioId]=next;
    if(mem.setupSettings[studioId])mem.setupSettings[studioId]={...mem.setupSettings[studioId],...next};}
  if(!isDemo)await applySettingsSideEffects(studioId,next,body||{});
  return next;}
async function scopedRows(name,studioId){
  if(pool){
    const queries={
      studios:'SELECT * FROM studios WHERE id=$1',
      students:'SELECT * FROM students WHERE studio_id=$1 ORDER BY id DESC LIMIT 200',
      classes:'SELECT * FROM classes WHERE studio_id=$1 ORDER BY starts_at ASC LIMIT 500',
      bookings:`SELECT b.*,COALESCE(b.student,s.name) AS student,COALESCE(b.class_title,c.title) AS class_title
        FROM bookings b LEFT JOIN students s ON s.id=b.student_id LEFT JOIN classes c ON c.id=b.class_id
        WHERE b.studio_id=$1 ORDER BY b.id DESC LIMIT 200`,
      payments:`SELECT p.*,COALESCE(p.student,s.name) AS student FROM payments p
        LEFT JOIN students s ON s.id=p.student_id WHERE p.studio_id=$1 ORDER BY p.id DESC LIMIT 200`,
      messages:'SELECT * FROM messages WHERE studio_id=$1 ORDER BY id DESC LIMIT 200'};
    const r=await pool.query(queries[name],[studioId]);return r.rows;}
  if(name==='studios')return mem.studios.filter(x=>+x.id===+studioId);
  return (mem[name]||[]).filter(x=>+x.studio_id===+studioId)
    .sort((a,b)=>name==='classes'?String(a.starts_at).localeCompare(String(b.starts_at)):(+b.id||0)-(+a.id||0));}
async function overviewFor(studio){
  const [students,classes,bookings,payments]=await Promise.all(
    ['students','classes','bookings','payments'].map(n=>scopedRows(n,studio.id)));
  return {studio,students:students.length,classes:classes.length,bookings:bookings.length,
    revenue:payments.reduce((a,p)=>a+Number(p.amount||0),0)};}
async function addStudent(studioId,body={}){
  const name=String(body.name||'').trim().slice(0,120);
  const phone=String(body.phone||'').trim().replace(/[\s()-]/g,'').slice(0,24);
  const plan=String(body.plan||'Plan A').trim().slice(0,40);
  const credits=Math.min(100,Math.max(0,Number(body.credits??8)||0));
  if(name.length<2||!/^\+?\d{8,15}$/.test(phone)){const e=new Error('Add student name and a valid WhatsApp number');e.status=400;throw e}
  const activeStudents=pool
    ?Number((await pool.query(`SELECT COUNT(*)::int AS n FROM students WHERE studio_id=$1 AND COALESCE(status,'active')='active' AND phone<>$2`,[studioId,phone])).rows[0].n)
    :mem.students.filter(x=>+x.studio_id===+studioId&&(x.status||'active')==='active'&&x.phone!==phone).length;
  if(activeStudents>=BILLING_PLANS.standard.max_students){const e=new Error('Standard package includes up to 50 students. Please contact support@classbookingonchat.com before adding more.');e.status=409;throw e}
  if(pool){
    try{const r=await pool.query(`INSERT INTO students(studio_id,name,phone,plan,credits,status) VALUES($1,$2,$3,$4,$5,'active') RETURNING *`,
      [studioId,name,phone,plan,credits]);return r.rows[0];}
    catch(e){if(e.code==='23505'){const err=new Error('A student with this WhatsApp number already exists');err.status=409;throw err}throw e}}
  if(mem.students.some(x=>+x.studio_id===+studioId&&x.phone===phone)){const e=new Error('A student with this WhatsApp number already exists');e.status=409;throw e}
  const s={id:Math.max(0,...mem.students.map(x=>+x.id||0))+1,studio_id:studioId,name,phone,plan,credits,status:'active'};
  mem.students.push(s);return s;}
async function addBooking(studioId,body={}){
  const classId=Number(body.class_id);const student=String(body.student||'').trim().slice(0,120);
  if(!classId||student.length<2){const e=new Error('Choose a class and add the student name');e.status=400;throw e}
  if(pool){
    const client=await pool.connect();
    try{await client.query('BEGIN');
      const cr=await client.query('SELECT * FROM classes WHERE id=$1 AND studio_id=$2 FOR UPDATE',[classId,studioId]);
      const c=cr.rows[0];if(!c){await client.query('ROLLBACK');const e=new Error('Class not found in your studio');e.status=404;throw e}
      if((c.booked||0)>=(c.capacity||6)){await client.query('ROLLBACK');const e=new Error('Class full');e.status=409;throw e}
      await client.query('UPDATE classes SET booked=booked+1 WHERE id=$1',[classId]);
      const r=await client.query(`INSERT INTO bookings(studio_id,class_id,student,class_title,status,source)
        VALUES($1,$2,$3,$4,'booked',$5) RETURNING *`,[studioId,classId,student,c.title,String(body.source||'Console').slice(0,40)]);
      await client.query('COMMIT');return r.rows[0];
    }catch(e){try{await client.query('ROLLBACK')}catch{}throw e}finally{client.release()}}
  const c=mem.classes.find(x=>+x.id===classId&&+x.studio_id===+studioId);
  if(!c){const e=new Error('Class not found in your studio');e.status=404;throw e}
  if((c.booked||0)>=(c.capacity||6)){const e=new Error('Class full');e.status=409;throw e}
  c.booked++;const b={id:Math.max(0,...mem.bookings.map(x=>+x.id||0))+1,studio_id:studioId,class_id:classId,
    student,class_title:c.title,status:'booked',source:String(body.source||'Console').slice(0,40),created_at:new Date().toISOString()};
  mem.bookings.push(b);return b;}
const maskPhone=v=>{const d=String(v||'').replace(/\D/g,'');return d?'+'+d.slice(0,2)+' ••••• •••••':v};
function maskDemo(value){
  if(Array.isArray(value))return value.map(maskDemo);
  if(value&&typeof value==='object'){const out={...value};
    for(const k of['phone','teacher_phone','wa_number'])if(out[k])out[k]=maskPhone(out[k]);
    if(out.email)out.email=null;
    if(out.studio)out.studio=maskDemo(out.studio);
    return out}
  return value}

function parseStudentImport(body={}){
  let raw=[];
  if(Array.isArray(body.rows))raw=body.rows.map(r=>[r.name,r.phone,r.plan,r.credits]);
  else String(body.text||body.csv||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
    .forEach(line=>raw.push(line.split(/[,;\t]/).map(x=>x.trim().replace(/^"|"$/g,''))));
  const rows=[],errors=[];
  raw.forEach((parts,i)=>{
    if(i===0&&/name/i.test(String(parts[0]||''))&&/phone|whatsapp|mobile|number/i.test(parts.join(' ')))return;
    const name=String(parts[0]||'').trim().slice(0,120);
    const phone=String(parts[1]||'').trim().replace(/[\s()-]/g,'').slice(0,24);
    const plan=String(parts[2]||'Plan A').trim().slice(0,40)||'Plan A';
    const creditsRaw=parts[3]===undefined||parts[3]===''?8:Number(parts[3]);
    if(name.length<2||!/^\+?\d{8,15}$/.test(phone)){errors.push(`Line ${i+1}: check name + WhatsApp number with country code`);return}
    rows.push({name,phone,plan,credits:Math.min(100,Math.max(0,Number.isFinite(creditsRaw)?creditsRaw:8))});
  });
  return{rows:rows.slice(0,200),errors};
}

function registerStudioApis(prefix,resolveStudio){
  // resolveStudio(req) -> {studio,isDemo} or null (401 handled by middleware for private)
  app.get(prefix+'/overview',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      const data=await overviewFor(studio);res.json(isDemo?maskDemo(data):data)}
    catch(e){console.error('overview',e);res.status(500).json({error:'Could not load overview'})}});
  ['studios','students','classes','bookings','payments','messages'].forEach(name=>
    app.get(prefix+'/'+name,async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
        const rows=await scopedRows(name,studio.id);res.json(isDemo?maskDemo(rows):rows)}
      catch(e){console.error(name,e);res.status(500).json({error:'Could not load '+name})}}));
  app.get(prefix+'/settings',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      res.json(await getStudioSettings(studio.id,isDemo))}
    catch(e){console.error('settings get',e);res.status(500).json({error:'Could not load settings'})}});
  app.patch(prefix+'/settings',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      // Public demo edits are simulated (visitor keeps them in localStorage) so
      // one visitor cannot change the shared demo for everyone else.
      if(isDemo){const current=await getStudioSettings(studio.id,true);
        return res.json({...sanitizeSettings(req.body||{},current),demo_simulated:true})}
      res.json(await saveStudioSettings(studio.id,req.body||{},false))}
    catch(e){console.error('settings patch',e);res.status(500).json({error:'Could not save settings'})}});
  app.post(prefix+'/students',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      if(isDemo){const b=req.body||{};const name=String(b.name||'').trim().slice(0,120);
        const phone=String(b.phone||'').trim().replace(/[\s()-]/g,'');
        if(name.length<2||!/^\+?\d{8,15}$/.test(phone))return res.status(400).json({error:'Add student name and a valid WhatsApp number'});
        return res.status(201).json({id:'demo-'+Date.now(),studio_id:studio.id,name,phone:maskPhone(phone),
          plan:String(b.plan||'Plan A').slice(0,40),credits:Math.min(100,Math.max(0,Number(b.credits??8)||0)),status:'active',demo_simulated:true})}
      res.status(201).json(await addStudent(studio.id,req.body||{}))}
    catch(e){res.status(e.status||500).json({error:e.status?e.message:'Could not add student'})}});

  app.post(prefix+'/students/import',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      const{rows,errors}=parseStudentImport(req.body||{});
      if(!rows.length)return res.status(400).json({error:'No valid students found. Use: Name, WhatsApp number, Plan, Credits — one per line.',errors});
      if(isDemo){const seen=new Set();let added=0,skipped=errors.length;
        rows.forEach(r=>{if(seen.has(r.phone)||added>=BILLING_PLANS.standard.max_students)skipped++;else{seen.add(r.phone);added++}});
        return res.json({ok:true,added,skipped,errors,demo_simulated:true,note:'Demo import simulated — nothing saved.'})}
      let added=0,skipped=errors.length;const seen=new Set();
      for(const row of rows){
        if(seen.has(row.phone)){skipped++;errors.push(row.phone+': duplicate in import, skipped');continue}
        seen.add(row.phone);
        try{await addStudent(studio.id,row);added++}
        catch(e){skipped++;errors.push(row.name+': '+e.message)}
      }
      res.json({ok:true,added,skipped,errors});
    }catch(e){console.error('students import',e);res.status(500).json({error:'Could not import students'})}});
  app.get(prefix+'/export',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      const[students,classes,bookings,payments,messages,settings]=await Promise.all([
        scopedRows('students',studio.id),scopedRows('classes',studio.id),scopedRows('bookings',studio.id),
        scopedRows('payments',studio.id),scopedRows('messages',studio.id),getStudioSettings(studio.id,isDemo)]);
      const data={exported_at:new Date().toISOString(),studio,students,classes,bookings,payments,messages,settings,
        note:isDemo?'Public demo export with masked numbers.':'Your studio data export. Keep this file private.'};
      res.setHeader('Content-Disposition','attachment; filename="classbookingonchat-export.json"');
      res.json(isDemo?maskDemo(data):data);
    }catch(e){console.error('export',e);res.status(500).json({error:'Could not export data'})}});
  app.post(prefix+'/bookings',async(req,res)=>{try{const{studio,isDemo}=await resolveStudio(req);
      if(isDemo){const b=req.body||{};const student=String(b.student||'').trim().slice(0,120);
        if(!Number(b.class_id)||student.length<2)return res.status(400).json({error:'Choose a class and add the student name'});
        return res.status(201).json({id:'demo-'+Date.now(),studio_id:studio.id,class_id:Number(b.class_id),student,
          class_title:String(b.class_title||'Class').slice(0,80),status:'booked',source:'Demo',demo_simulated:true})}
      res.status(201).json(await addBooking(studio.id,req.body||{}))}
    catch(e){res.status(e.status||500).json({error:e.status?e.message:'Could not book seat'})}});
}
// Private: login required, always the signed-in user's own studio (studio_id in body/query is ignored).
app.use('/api',async(req,res,next)=>{
  if(req.path.startsWith('/auth/')||req.path.startsWith('/demo/')||req.path==='/health'||
     req.path==='/leads'||req.path.startsWith('/setup')||req.path.startsWith('/billing/')||req.path.startsWith('/support/')||req.path==='/status'||req.path==='/meta/status'||req.path.startsWith('/meta/'))return next();
  const priv=['/overview','/studios','/students','/students/import','/export','/classes','/bookings','/payments','/messages','/settings'];
  if(!priv.includes(req.path))return next(); // unknown API -> 404 JSON below
  return requireAuth(req,res,next);});
registerStudioApis('/api',async req=>({studio:req.auth.studio,isDemo:false}));
// Public demo: only the seeded demo studio, clearly labelled in the UI. Never a customer studio.
registerStudioApis('/api/demo',async()=>({studio:await demoStudio(),isDemo:true}));
app.post('/api/leads',async(req,res)=>{try{
  const b=req.body||{};
  const name=String(b.name||b.studio_name||b.studio||'').trim().slice(0,120);
  const phone=String(b.phone||b.whatsapp||b.whatsapp_number||'').trim().replace(/[\s()-]/g,'').slice(0,24);
  const plan=normalizeBillingPlan(b.plan);
  const source=String(b.source||'website').trim().slice(0,60);
  const fields={};if(name.length<2)fields.name='Studio name is required';
  if(!/^\+?\d{8,15}$/.test(phone))fields.phone='Enter WhatsApp number with country code';
  if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
  const ref=makeRef();let id=null;
  if(pool){const r=await pool.query('INSERT INTO leads(ref,name,phone,plan,source) VALUES($1,$2,$3,$4,$5) RETURNING id',[ref,name,phone,plan,source]);id=r.rows[0].id}
  else{id=Date.now();mem.leads.push({id,ref,name,phone,plan,source,status:'new',created_at:new Date().toISOString()})}
  res.status(201).json({ok:true,ref,lead:{id,ref,name,plan,source,status:'new'}});
}catch(e){console.error('lead',e);res.status(500).json({ok:false,error:'Could not save your details — please retry'})}});

// ---------- Active self-serve setup flow ----------
const COUNTRY_DEFAULTS={India:{timezone:'Asia/Kolkata',language:'en',currency:'INR',dial:'+91'},France:{timezone:'Europe/Paris',language:'fr',currency:'EUR',dial:'+33'},UAE:{timezone:'Asia/Dubai',language:'en',currency:'AED',dial:'+971'},'United States':{timezone:'America/New_York',language:'en',currency:'USD',dial:'+1'},'United Kingdom':{timezone:'Europe/London',language:'en',currency:'GBP',dial:'+44'},Other:{timezone:'UTC',language:'en',currency:'USD',dial:''}};
const clean=(v,max=160)=>String(v??'').trim().slice(0,max);
const slugify=v=>clean(v,80).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'studio';
const normPhone=v=>{let p=clean(v,24).replace(/[\s()-]/g,'');if(p.startsWith('00'))p='+'+p.slice(2);return p};
const validPhone=p=>/^\+?\d{8,15}$/.test(p||'');
const num=(v,d,min,max)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d};
function makeRef(){return 'CB-'+crypto.randomBytes(4).toString('hex').toUpperCase().slice(0,6)}
function normalizeSetup(body={}){
  const studio=body.studio||{},wa=body.whatsapp||{},tt=body.timetable||{},billing=body.billing||{};
  const phoneForCountry=normPhone(wa.number||body.whatsapp_number||body.phone);
  const tzForCountry=clean(studio.timezone||body.timezone,60);
  const inferredCountry=tzForCountry==='Asia/Kolkata'||phoneForCountry.startsWith('+91')?'India'
    :tzForCountry==='Europe/Paris'||phoneForCountry.startsWith('+33')?'France'
    :tzForCountry==='Asia/Dubai'||phoneForCountry.startsWith('+971')?'UAE'
    :tzForCountry==='Europe/London'||phoneForCountry.startsWith('+44')?'United Kingdom'
    :tzForCountry.startsWith('America/')||phoneForCountry.startsWith('+1')?'United States':'India';
  const country=clean(studio.country||body.country||inferredCountry,60);
  const defaults=COUNTRY_DEFAULTS[country]||COUNTRY_DEFAULTS.Other;
  const slotsIn=Array.isArray(tt.slots)?tt.slots:(Array.isArray(body.slots)?body.slots:null);
  const daysIn=Array.isArray(tt.days)?tt.days:(Array.isArray(body.days)?body.days:[1,2,3,4,5]);
  const days=[...new Set(daysIn.map(Number).filter(d=>d>=0&&d<=6))];
  const defaultSlots=[{title:'Mat Pilates',time:'08:00'},{title:'Reformer',time:'09:30'},{title:'Mat Pilates',time:'17:00'},{title:'Reformer',time:'19:00'}];
  const slots=(slotsIn&&slotsIn.length?slotsIn:defaultSlots).slice(0,8).map((s,i)=>({
    title:clean(s.title||s.name||defaultSlots[i%defaultSlots.length].title,80),
    time:/^\d{1,2}:\d{2}$/.test(clean(s.time,5))?clean(s.time,5).padStart(5,'0'):defaultSlots[i%defaultSlots.length].time,
    capacity:num(s.capacity??tt.capacity??body.capacity,6,1,50),
    days:(Array.isArray(s.days)&&s.days.length?s.days:days).map(Number).filter(d=>d>=0&&d<=6)
  })).filter(s=>s.days.length);
  const plansIn=Array.isArray(body.student_plans)?body.student_plans:(Array.isArray(tt.student_plans)?tt.student_plans:null);
  const studentPlans=(plansIn&&plansIn.length?plansIn:[
    {name:'Plan A',classes:8,price:3000},{name:'Plan B',classes:12,price:5000},{name:'Plan C',classes:20,price:8000}
  ]).slice(0,6).map((p,i)=>({name:clean(p.name||('Plan '+(i+1)),40),classes:num(p.classes,8,1,100),price:num(p.price,0,0,1000000)}));
  const billingPlan=normalizeBillingPlan(billing.plan||body.billing_plan||body.plan);
  const currency=clean(billing.currency||studio.currency||body.currency||defaults.currency,3).toUpperCase();
  const cycle=clean(billing.cycle||'monthly',20).toLowerCase()==='annual'?'annual':'monthly';
  const price=currency==='INR'?BILLING_PLANS[billingPlan].inr:currency==='EUR'?BILLING_PLANS[billingPlan].eur:BILLING_PLANS[billingPlan].usd;
  const accountIn=body.account||{};
  return {
    account:{name:clean(accountIn.name||studio.owner_name||body.owner_name,120),
      email:cleanEmail(accountIn.email||studio.email||body.email),
      password:String(accountIn.password||body.password||'')},
    ref:clean(body.ref||body.setup_ref,24).toUpperCase()||null,
    studio:{
      name:clean(studio.name||body.studio_name||body.name,120),
      owner_name:clean(studio.owner_name||body.owner_name,120),
      email:clean(studio.email||body.email,160).toLowerCase(),
      city:clean(studio.city||body.city,80),country,
      timezone:clean(studio.timezone||body.timezone||defaults.timezone,60),
      language:clean(studio.language||body.language||defaults.language,10),
      type:clean(studio.type||body.studio_type||body.type||'Pilates',60)
    },
    whatsapp:{
      number:normPhone(wa.number||body.whatsapp_number||body.phone),
      teacher_number:normPhone(wa.teacher_number||body.teacher_number||body.teacher_phone),
      display_name:clean(wa.display_name||studio.name||body.studio_name||body.name,120),
      dedicated_number:!!(wa.dedicated_number??body.dedicated_number),
      meta_ready:!!(wa.meta_ready??body.meta_ready),
      status:'pending_connection'
    },
    timetable:{days,slots,capacity:num(tt.capacity??body.capacity,6,1,50),generate_days:num(tt.generate_days,14,1,31)},
    student_plans:studentPlans,
    billing:{plan:billingPlan,plan_name:BILLING_PLANS[billingPlan].name,max_teachers:BILLING_PLANS[billingPlan].max_teachers,max_students:BILLING_PLANS[billingPlan].max_students,cycle,currency,price,cycle_price:cycle==='annual'?price*10:price,annual_note:'Annual billing: 2 months free (pay 10 months)',meta_fees_included:false,trial_days:14,status:'trial'},
    rules:sanitizeSettings(body.rules||{}),
    checklist_overrides:(body.checklist&&typeof body.checklist==='object')?body.checklist:{}
  };
}
function validateSetup(d){
  const fields={};
  if(d.studio.name.length<2)fields['studio.name']='Studio name is required';
  if(d.studio.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.studio.email))fields['studio.email']='Enter a valid email';
  if(!validPhone(d.whatsapp.number))fields['whatsapp.number']='Enter WhatsApp number with country code';
  if(!validPhone(d.whatsapp.teacher_number))fields['whatsapp.teacher_number']='Enter teacher number with country code';
  if(!d.timetable.slots.length)fields['timetable.slots']='Add at least one class slot';
  if(!d.student_plans.length)fields['student_plans']='Add at least one student plan';
  return fields;
}
function buildChecklist(d,overrides={}){
  const item=(done,label,next)=>({done:!!done,status:done?'done':'pending',label,next:done?null:next});
  const c={
    studio_details:item(d.studio.name,'Studio created','Add studio name'),
    whatsapp_number:item(validPhone(d.whatsapp.number),'WhatsApp number added','Add your dedicated WhatsApp Business number'),
    whatsapp_connected:item(false,'Connect WhatsApp (Meta Embedded Signup)','Connect in Meta — OTP + display-name approval'),
    timetable:item(d.timetable.slots.length,'Timetable & classes generated (defaults — edit in ⚙ Settings)','Add class slots in console Settings'),
    student_plans:item(d.student_plans.length,'Student plans & pricing (defaults — edit in ⚙ Settings)','Add Plan A/B/C pricing in console Settings'),
    billing_trial:item(true,'14-day free trial started — Standard package (1 teacher, up to 50 students)',''),
    test_booking:item(false,'Send a test “hi” & book','Message your studio number and book a test class'),
    go_live:item(false,'Go live & share booking number','Share on Instagram / Google / studio door')
  };
  for(const [k,v] of Object.entries(overrides||{}))if(c[k]){const done=typeof v==='object'?!!v.done:!!v;c[k]={...c[k],done,status:done?'done':'pending',next:done?null:c[k].next}}
  return c;
}
function setupStep(checklist){
  if(!checklist.studio_details.done||!checklist.whatsapp_number.done)return 1;
  return 2;
}
function zonedToUtc(dateStr,timeStr,timezone){
  try{
    const guess=new Date(`${dateStr}T${timeStr}:00Z`);
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(guess);
    const m=Object.fromEntries(parts.map(p=>[p.type,p.value]));
    const asUtc=Date.UTC(+m.year,+m.month-1,+m.day,+m.hour,+m.minute,+m.second);
    return new Date(guess.getTime()-(asUtc-guess.getTime()));
  }catch{return new Date(`${dateStr}T${timeStr}:00Z`)}
}
function generateClasses(d,studioId){
  const out=[];const now=new Date();
  // "Today" in the studio timezone
  let base;
  try{base=new Date(new Intl.DateTimeFormat('en-CA',{timeZone:d.studio.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now)+'T12:00:00Z')}
  catch{base=new Date(now.toISOString().slice(0,10)+'T12:00:00Z')}
  for(let i=0;i<d.timetable.generate_days;i++){
    const day=new Date(base.getTime()+i*864e5);
    const dow=day.getUTCDay();const dateStr=day.toISOString().slice(0,10);
    for(const slot of d.timetable.slots){
      if(!slot.days.includes(dow))continue;
      const starts=zonedToUtc(dateStr,slot.time,d.studio.timezone);
      if(starts<=now)continue;
      out.push({studio_id:studioId,title:slot.title,starts_at:starts.toISOString(),capacity:slot.capacity,booked:0,status:'scheduled',source:'setup'});
    }
  }
  return out.sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
}
function setupResponse(studio,settings,classes,checklist,user=null){
  return {ok:true,ref:studio.setup_ref,setup_ref:studio.setup_ref,studio_id:studio.id,
    status:studio.setup_status||'in_progress',setup_step:studio.setup_step||setupStep(checklist),
    studio,settings,classes_created:classes.length,classes:classes.slice(0,20),checklist,
    resume_url:`/?setup=${encodeURIComponent(studio.setup_ref)}#setup`,app_url:'/app',user:publicUser(user),
    next_steps:Object.values(checklist).filter(c=>!c.done).map(c=>c.next).filter(Boolean)};
}
async function saveSetup(d,opts={}){
  const account=d.account||{};const setupData={...d};delete setupData.account;
  const checklist=buildChecklist(d,d.checklist_overrides);
  const step=setupStep(checklist);
  const status=checklist.go_live.done?'live':(step>=2?'ready_to_connect':'in_progress');
  const settings={...sanitizeSettings({...d.rules,whatsapp:d.whatsapp,timetable:d.timetable,student_plans:d.student_plans,billing:d.billing}),setup_ref:d.ref};
  if(!pool){
    let studio=opts.studioId?mem.studios.find(s=>+s.id===+opts.studioId)
      :(d.ref?mem.studios.find(s=>s.setup_ref===d.ref):null);
    if(studio&&studio.setup_ref)d.ref=studio.setup_ref;
    const isNew=!studio;
    if(!studio){studio={id:Math.max(0,...mem.studios.map(s=>+s.id||0))+1};mem.studios.push(studio)}
    Object.assign(studio,{name:d.studio.name,slug:slugify(d.studio.name)+'-'+d.ref.toLowerCase(),timezone:d.studio.timezone,plan:d.billing.plan,status:'trial',
      trial_ends:new Date(Date.now()+14*864e5).toISOString().slice(0,10),setup_ref:d.ref,owner_name:d.studio.owner_name,email:d.studio.email,
      city:d.studio.city,country:d.studio.country,language:d.studio.language,studio_type:d.studio.type,wa_number:d.whatsapp.number,
      teacher_phone:d.whatsapp.teacher_number,currency:d.billing.currency,setup_step:step,setup_status:status,checklist,setup_data:setupData,updated_at:new Date().toISOString()});
    mem.setupSettings[studio.id]=settings;
    mem.classes=mem.classes.filter(c=>!(c.studio_id===studio.id&&c.source==='setup'));
    const classes=generateClasses(d,studio.id).map((c,i)=>({id:Date.now()+i,...c}));
    mem.classes.push(...classes);
    let user=opts.user||null;
    if(!user&&account.email&&account.password){
      user={id:Math.max(0,...mem.users.map(x=>+x.id||0))+1,studio_id:studio.id,
        name:account.name||d.studio.owner_name||'Studio owner',email:account.email,
        password_hash:await hashPassword(account.password),role:'owner',created_at:new Date().toISOString()};
      mem.users.push(user);}
    return {studio,settings,classes,checklist,isNew,user};
  }
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    let existing=null;
    if(opts.studioId){const r=await client.query('SELECT * FROM studios WHERE id=$1 FOR UPDATE',[opts.studioId]);existing=r.rows[0]||null;
      if(existing&&existing.setup_ref)d.ref=existing.setup_ref;}
    else if(d.ref){const r=await client.query('SELECT * FROM studios WHERE setup_ref=$1 FOR UPDATE',[d.ref]);existing=r.rows[0]||null}
    const slug=slugify(d.studio.name)+'-'+d.ref.toLowerCase();
    const vals=[d.studio.name,slug,d.studio.timezone,d.billing.plan,'trial',d.ref,d.studio.owner_name,d.studio.email,d.studio.city,d.studio.country,
      d.studio.language,d.studio.type,d.whatsapp.number,d.whatsapp.teacher_number,d.billing.currency,step,status,JSON.stringify(checklist),JSON.stringify(setupData)];
    let studio;
    if(existing){
      const r=await client.query(`UPDATE studios SET name=$1,slug=$2,timezone=$3,plan=$4,status=$5,setup_ref=$6,owner_name=$7,email=$8,city=$9,country=$10,
        language=$11,studio_type=$12,wa_number=$13,teacher_phone=$14,currency=$15,setup_step=$16,setup_status=$17,checklist=$18,setup_data=$19,updated_at=now()
        WHERE id=$20 RETURNING *`,[...vals,existing.id]);
      studio=r.rows[0];
    }else{
      const r=await client.query(`INSERT INTO studios(name,slug,timezone,plan,status,trial_ends,setup_ref,owner_name,email,city,country,language,studio_type,
        wa_number,teacher_phone,currency,setup_step,setup_status,checklist,setup_data)
        VALUES($1,$2,$3,$4,$5,CURRENT_DATE+14,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,vals);
      studio=r.rows[0];
    }
    await client.query(`INSERT INTO settings(studio_id,data) VALUES($1,$2) ON CONFLICT(studio_id) DO UPDATE SET data=EXCLUDED.data`,[studio.id,JSON.stringify(settings)]);
    await client.query(`DELETE FROM classes WHERE studio_id=$1 AND source='setup'`,[studio.id]);
    const gen=generateClasses(d,studio.id);const classes=[];
    for(const c of gen){
      const r=await client.query(`INSERT INTO classes(studio_id,title,starts_at,capacity,booked,status,source) VALUES($1,$2,$3,$4,0,'scheduled','setup') RETURNING *`,
        [studio.id,c.title,c.starts_at,c.capacity]);
      classes.push(r.rows[0]);
    }
    const sub=await client.query('SELECT id FROM subscriptions WHERE studio_id=$1 ORDER BY id DESC LIMIT 1',[studio.id]);
    if(sub.rows[0])await client.query(`UPDATE subscriptions SET plan=$1,status='trial',current_period_end=now()+interval '14 days',provider='razorpay' WHERE id=$2`,[d.billing.plan,sub.rows[0].id]);
    else await client.query(`INSERT INTO subscriptions(studio_id,plan,status,current_period_end,provider) VALUES($1,$2,'trial',now()+interval '14 days','razorpay')`,[studio.id,d.billing.plan]);
    let user=opts.user||null;
    if(!user&&account.email&&account.password){
      const ur=await client.query(`INSERT INTO users(studio_id,name,email,password_hash,role) VALUES($1,$2,$3,$4,'owner') RETURNING *`,
        [studio.id,account.name||d.studio.owner_name||'Studio owner',account.email,await hashPassword(account.password)]);
      user=ur.rows[0];}
    await client.query('COMMIT');
    return {studio,settings,classes,checklist,isNew:!existing,user};
  }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
async function loadSetup(ref){
  ref=clean(ref,24).toUpperCase();
  if(!pool){
    const studio=mem.studios.find(s=>s.setup_ref===ref);if(!studio)return null;
    const classes=mem.classes.filter(c=>c.studio_id===studio.id&&c.source==='setup');
    return setupResponse(studio,mem.setupSettings[studio.id]||{},classes,studio.checklist||buildChecklist(normalizeSetup(studio.setup_data||{})));
  }
  const r=await pool.query('SELECT * FROM studios WHERE setup_ref=$1',[ref]);const studio=r.rows[0];if(!studio)return null;
  const [s,c]=await Promise.all([
    pool.query('SELECT data FROM settings WHERE studio_id=$1',[studio.id]),
    pool.query(`SELECT * FROM classes WHERE studio_id=$1 AND source='setup' ORDER BY starts_at LIMIT 200`,[studio.id])
  ]);
  const checklist=typeof studio.checklist==='string'?JSON.parse(studio.checklist):(studio.checklist||{});
  return setupResponse(studio,s.rows[0]?.data||{},c.rows,checklist);
}
async function studioOwner(studioId){
  if(pool){const r=await pool.query('SELECT * FROM users WHERE studio_id=$1 ORDER BY id LIMIT 1',[studioId]);return r.rows[0]||null}
  return mem.users.find(u=>+u.studio_id===+studioId)||null;}
async function findStudioByRef(ref){
  ref=clean(ref,24).toUpperCase();if(!ref)return null;
  if(pool){const r=await pool.query('SELECT * FROM studios WHERE setup_ref=$1',[ref]);return r.rows[0]||null}
  return mem.studios.find(s=>s.setup_ref===ref)||null;}
app.post('/api/setup',authRateLimit,optionalAuth,async(req,res)=>{
  try{
    const d=normalizeSetup(req.body||{});
    const fields=validateSetup(d);
    let auth=req.auth||null;
    const existingByRef=d.ref?await findStudioByRef(d.ref):null;
    const existingOwner=existingByRef?await studioOwner(existingByRef.id):null;
    if(existingOwner&&(!auth||+auth.user.id!==+existingOwner.id))
      return res.status(401).json({ok:false,error:'This studio already has an account — please log in to continue setup',login_url:'/login'});
    if(!auth&&d.account.email&&d.account.password){
      const existingUser=await findUserByEmail(d.account.email);
      if(existingUser){
        if(!await verifyPassword(d.account.password,existingUser.password_hash))
          return res.status(401).json({ok:false,error:'An account with this email exists and the password is incorrect — please log in',login_url:'/login'});
        auth={user:existingUser,studio:await getStudioById(existingUser.studio_id)};}
    }
    if(!auth&&!existingByRef){
      // New studio via wizard always creates the owner account too.
      if(!validEmail(d.account.email))fields.email='Email is required to create your login';
      if(!d.account.password||d.account.password.length<8)fields.password='Create a password (at least 8 characters) for your studio login';
    }
    if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
    if(!d.ref)d.ref=(auth&&auth.studio.setup_ref)||makeRef();
    const saved=await saveSetup(d,auth?{studioId:auth.studio.id,user:auth.user}:{});
    if(saved.user&&!auth)await createSession(req,res,saved.user.id);
    else if(auth&&!parseCookies(req)[SESSION_COOKIE])await createSession(req,res,auth.user.id);
    res.status(saved.isNew?201:200).json(setupResponse(saved.studio,saved.settings,saved.classes,saved.checklist,saved.user||auth?.user));
  }catch(e){console.error('setup',e);
    if(e.code==='23505')return res.status(409).json({ok:false,error:'An account with this email already exists — please log in',login_url:'/login'});
    res.status(500).json({ok:false,error:'Could not save setup — please retry'})}
});
app.get('/api/setup/:ref',optionalAuth,async(req,res)=>{
  try{const studio=await findStudioByRef(req.params.ref);if(!studio)return res.status(404).json({ok:false,error:'Setup reference not found'});
    const owner=await studioOwner(studio.id);
    if(owner&&(!req.auth||+req.auth.user.id!==+owner.id))
      return res.status(401).json({ok:false,error:'Please log in to resume your studio setup',login_url:'/login'});
    const out=await loadSetup(req.params.ref);if(!out)return res.status(404).json({ok:false,error:'Setup reference not found'});res.json(out)}
  catch(e){console.error('setup get',e);res.status(500).json({ok:false,error:'Could not load setup'})}
});
app.patch('/api/setup/:ref',optionalAuth,async(req,res)=>{
  try{
    const studioRow=await findStudioByRef(req.params.ref);if(!studioRow)return res.status(404).json({ok:false,error:'Setup reference not found'});
    const owner=await studioOwner(studioRow.id);
    if(owner&&(!req.auth||+req.auth.user.id!==+owner.id))
      return res.status(401).json({ok:false,error:'Please log in to update your studio setup',login_url:'/login'});
    const current=await loadSetup(req.params.ref);if(!current)return res.status(404).json({ok:false,error:'Setup reference not found'});
    const base=(current.studio.setup_data&&typeof current.studio.setup_data==='object')?current.studio.setup_data:{};
    const merged={...base,...(req.body||{}),ref:current.ref,
      studio:{...(base.studio||{}),...(req.body?.studio||{})},
      whatsapp:{...(base.whatsapp||{}),...(req.body?.whatsapp||{})},
      timetable:{...(base.timetable||{}),...(req.body?.timetable||{})},
      billing:{...(base.billing||{}),...(req.body?.billing||{})},
      student_plans:req.body?.student_plans||base.student_plans,
      rules:{...(base.rules||{}),...(req.body?.rules||{})},
      checklist:{...(current.checklist||{}),...(req.body?.checklist||{})}};
    const d=normalizeSetup(merged);d.ref=current.ref;d.account={name:'',email:'',password:''};
    const fields=validateSetup(d);if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
    const saved=await saveSetup(d,{studioId:studioRow.id,user:req.auth?.user||owner||null});
    res.json(setupResponse(saved.studio,saved.settings,saved.classes,saved.checklist,saved.user));
  }catch(e){console.error('setup patch',e);res.status(500).json({ok:false,error:'Could not update setup'})}
});

// ---------- Weakness fixes: billing, Meta prep, support, trust/status ----------
// Honest state: Razorpay KYC + Meta Tech Provider approval are external gates.
// Code below is complete for test mode and switches to live only via env keys.
const razorpayConfig=()=>{const key=process.env.RAZORPAY_KEY_ID||'',secret=process.env.RAZORPAY_KEY_SECRET||'';
  const mode=!key?'test_stub':(key.startsWith('rzp_test_')?'test':'live');
  return {key,secret,webhookSecret:process.env.RAZORPAY_WEBHOOK_SECRET||'',planId:process.env.RAZORPAY_PLAN_ID||'',
    annualPlanId:process.env.RAZORPAY_ANNUAL_PLAN_ID||'',mode,live:mode==='live'&&!!secret,
    kyc_status:process.env.RAZORPAY_KYC_STATUS||(mode==='live'?'approved':'in_progress')}};
const metaConfig=()=>({appId:process.env.META_APP_ID||'',configId:process.env.META_EMBEDDED_SIGNUP_CONFIG_ID||'',
  hasSecret:!!process.env.META_APP_SECRET,verifyTokenSet:!!process.env.WA_VERIFY_TOKEN,
  techProviderStatus:process.env.META_TECH_PROVIDER_STATUS||'pending_approval',
  graphVersion:process.env.META_GRAPH_VERSION||'v23.0',encryptionKeySet:!!process.env.META_TOKEN_ENCRYPTION_KEY,
  ready:!!(process.env.META_APP_ID&&process.env.META_EMBEDDED_SIGNUP_CONFIG_ID&&process.env.META_APP_SECRET&&process.env.META_TOKEN_ENCRYPTION_KEY&&process.env.WA_VERIFY_TOKEN)});
const GRACE_DAYS=5;
async function getSubscription(studioId){
  if(pool){const r=await pool.query('SELECT * FROM subscriptions WHERE studio_id=$1 ORDER BY id DESC LIMIT 1',[studioId]);return r.rows[0]||null}
  return [...mem.subscriptions].reverse().find(x=>+x.studio_id===+studioId)||null;}
async function upsertSubscription(studioId,patch={}){
  const cur=await getSubscription(studioId);
  const next={studio_id:studioId,plan:'standard',status:patch.status||cur?.status||'trial',
    cycle:patch.cycle||cur?.cycle||'monthly',currency:patch.currency||cur?.currency||'INR',
    amount:patch.amount??cur?.amount??499,provider:'razorpay',
    provider_ref:patch.provider_ref||cur?.provider_ref||null,
    current_period_end:patch.current_period_end||cur?.current_period_end||new Date(Date.now()+14*864e5).toISOString(),
    grace_ends:patch.grace_ends===undefined?(cur?.grace_ends||null):patch.grace_ends};
  if(pool){
    if(cur){const r=await pool.query(`UPDATE subscriptions SET plan=$1,status=$2,cycle=$3,currency=$4,amount=$5,provider='razorpay',provider_ref=$6,current_period_end=$7,grace_ends=$8,updated_at=now() WHERE id=$9 RETURNING *`,
      [next.plan,next.status,next.cycle,next.currency,next.amount,next.provider_ref,next.current_period_end,next.grace_ends,cur.id]);return r.rows[0]}
    const r=await pool.query(`INSERT INTO subscriptions(studio_id,plan,status,cycle,currency,amount,provider,provider_ref,current_period_end,grace_ends) VALUES($1,$2,$3,$4,$5,$6,'razorpay',$7,$8,$9) RETURNING *`,
      [studioId,next.plan,next.status,next.cycle,next.currency,next.amount,next.provider_ref,next.current_period_end,next.grace_ends]);return r.rows[0];}
  if(cur){Object.assign(cur,next);return cur}
  const row={id:mem.subscriptions.length+1,...next};mem.subscriptions.push(row);return row;}
async function setStudioBillingStatus(studioId,status){
  if(pool)await pool.query('UPDATE studios SET status=$1,updated_at=now() WHERE id=$2',[status,studioId]);
  else{const st=mem.studios.find(x=>+x.id===+studioId);if(st)st.status=status}}
// Trial/active/grace keep booking; paused/cancelled gate it. Grace auto-pauses after 5 days.
function effectiveBillingStatus(sub,now=new Date()){
  if(!sub)return 'trial';
  if(sub.status==='past_due'&&sub.grace_ends&&new Date(sub.grace_ends)<=now)return 'paused';
  return sub.status||'trial';}
async function applyBillingEvent(studioId,eventType,providerRef=null){
  const now=new Date();let patch=null;
  if(['subscription.activated','subscription.charged','subscription.resumed','payment.captured'].includes(eventType))
    patch={status:'active',provider_ref:providerRef,grace_ends:null,current_period_end:new Date(now.getTime()+30*864e5).toISOString()};
  else if(['subscription.pending','payment.failed','subscription.halted'].includes(eventType))
    patch={status:'past_due',provider_ref:providerRef,grace_ends:new Date(now.getTime()+GRACE_DAYS*864e5).toISOString()};
  else if(eventType==='subscription.paused')patch={status:'paused',provider_ref:providerRef};
  else if(['subscription.cancelled','subscription.completed'].includes(eventType))patch={status:'cancelled',provider_ref:providerRef};
  else return null;
  const sub=await upsertSubscription(studioId,patch);
  await setStudioBillingStatus(studioId,effectiveBillingStatus(sub));
  return sub;}
async function recordBillingEvent(eventId,eventType,studioId,providerRef,payload){
  if(pool){const r=await pool.query(`INSERT INTO billing_events(provider,event_id,event_type,studio_id,provider_ref,status,payload)
    VALUES('razorpay',$1,$2,$3,$4,'processed',$5) ON CONFLICT(event_id) DO NOTHING RETURNING id`,
    [eventId,eventType,studioId,providerRef,JSON.stringify(payload||{})]);return !!r.rows[0]}
  if(mem.billingEvents.some(e=>e.event_id===eventId))return false;
  mem.billingEvents.push({event_id:eventId,event_type:eventType,studio_id:studioId,provider_ref:providerRef});return true;}
async function findStudioBySubscriptionRef(ref){
  if(!ref)return null;
  if(pool){const r=await pool.query('SELECT studio_id FROM subscriptions WHERE provider_ref=$1 ORDER BY id DESC LIMIT 1',[ref]);
    return r.rows[0]?getStudioById(r.rows[0].studio_id):null}
  const sub=[...mem.subscriptions].reverse().find(x=>x.provider_ref===ref);
  return sub?mem.studios.find(x=>+x.id===+sub.studio_id)||null:null;}

app.get('/api/billing/status',requireAuth,async(req,res)=>{
  const cfg=razorpayConfig();const sub=await getSubscription(req.auth.studio.id);
  const eff=effectiveBillingStatus(sub);
  if(sub&&eff!==sub.status){await upsertSubscription(req.auth.studio.id,{status:eff});await setStudioBillingStatus(req.auth.studio.id,eff)}
  res.json({ok:true,mode:cfg.mode,live_payments:cfg.live,kyc_status:cfg.kyc_status,
    plan:{name:'Standard',max_teachers:1,max_students:50,inr:499,usd:39,eur:35,annual:'2 months free',meta_fees_included:false},
    subscription:sub?{...sub,status:eff}:null,studio_status:eff,grace_days:GRACE_DAYS,
    booking_enabled:!['paused','cancelled'].includes(eff),
    note:cfg.live?'Live Razorpay billing.':'Test mode only — no real money is charged until Razorpay KYC is approved and live keys are added.'});});
app.post('/api/billing/razorpay/subscription',requireAuth,async(req,res)=>{
  try{const cfg=razorpayConfig();const cycle=req.body?.cycle==='annual'?'annual':'monthly';
    const amount=cycle==='annual'?4990:499;const studio=req.auth.studio;
    // Real Razorpay API call only when keys + plan id exist; otherwise a clearly-labelled test subscription.
    if(cfg.key&&cfg.secret&&(cycle==='annual'?cfg.annualPlanId:cfg.planId)){
      const r=await fetch('https://api.razorpay.com/v1/subscriptions',{method:'POST',
        headers:{Authorization:'Basic '+Buffer.from(cfg.key+':'+cfg.secret).toString('base64'),'Content-Type':'application/json'},
        body:JSON.stringify({plan_id:cycle==='annual'?cfg.annualPlanId:cfg.planId,total_count:cycle==='annual'?5:60,
          customer_notify:1,notes:{studio_id:String(studio.id),setup_ref:studio.setup_ref||''}})});
      const data=await r.json().catch(()=>({}));
      if(!r.ok)return res.status(502).json({ok:false,error:'Razorpay could not create the subscription',detail:data.error?.description||r.status});
      const sub=await upsertSubscription(studio.id,{status:'created',cycle,amount,provider_ref:data.id});
      return res.status(201).json({ok:true,mode:cfg.mode,live_payments:cfg.live,subscription:sub,checkout:{key_id:cfg.key,subscription_id:data.id}});}
    const ref='sub_test_'+crypto.randomBytes(6).toString('hex');
    const sub=await upsertSubscription(studio.id,{status:'trial',cycle,amount,provider_ref:ref});
    res.status(201).json({ok:true,mode:'test_stub',live_payments:false,test_only:true,subscription:sub,
      note:'Test subscription created. No real payment taken — Razorpay KYC/live keys pending.'});
  }catch(e){console.error('billing subscription',e);res.status(500).json({ok:false,error:'Could not start subscription'})}});
for(const [action,event] of [['pause','subscription.paused'],['resume','subscription.resumed'],['cancel','subscription.cancelled']])
  app.post('/api/billing/'+action,requireAuth,async(req,res)=>{
    const cfg=razorpayConfig();const cur=await getSubscription(req.auth.studio.id);
    // Live pause/resume/cancel go through Razorpay; test mode applies the same state logic locally.
    if(cfg.live&&cur?.provider_ref&&!String(cur.provider_ref).startsWith('sub_test_')){
      const path=action==='cancel'?`/v1/subscriptions/${cur.provider_ref}/cancel`:`/v1/subscriptions/${cur.provider_ref}/${action}`;
      const r=await fetch('https://api.razorpay.com'+path,{method:'POST',
        headers:{Authorization:'Basic '+Buffer.from(cfg.key+':'+cfg.secret).toString('base64'),'Content-Type':'application/json'},
        body:JSON.stringify(action==='pause'?{pause_at:'now'}:action==='resume'?{resume_at:'now'}:{cancel_at_cycle_end:0})});
      if(!r.ok)return res.status(502).json({ok:false,error:'Razorpay could not '+action+' the subscription'});}
    const sub=await applyBillingEvent(req.auth.studio.id,event,cur?.provider_ref||null);
    res.json({ok:true,mode:cfg.mode,test_only:!cfg.live,subscription:sub,booking_enabled:action==='resume'});});
// Test-only simulator so trial→past_due→grace→pause→resume can be proven before KYC.
app.post('/api/billing/simulate',requireAuth,async(req,res)=>{
  const cfg=razorpayConfig();
  if(cfg.live)return res.status(403).json({ok:false,error:'Simulator disabled in live mode'});
  const map={payment_failed:'payment.failed',payment_success:'payment.captured',pause:'subscription.paused',resume:'subscription.resumed',cancel:'subscription.cancelled'};
  const event=map[req.body?.event];if(!event)return res.status(400).json({ok:false,error:'Use payment_failed, payment_success, pause, resume or cancel'});
  const cur=await getSubscription(req.auth.studio.id);
  const sub=await applyBillingEvent(req.auth.studio.id,event,cur?.provider_ref||'sub_test_simulated');
  // Optional test clock: expire grace immediately to prove auto-pause.
  let eff=effectiveBillingStatus(sub);
  if(req.body?.expire_grace&&sub.status==='past_due'){
    const expired=await upsertSubscription(req.auth.studio.id,{status:'past_due',grace_ends:new Date(Date.now()-1000).toISOString()});
    eff=effectiveBillingStatus(expired);
    await upsertSubscription(req.auth.studio.id,{status:eff});await setStudioBillingStatus(req.auth.studio.id,eff);}
  res.json({ok:true,test_only:true,event,subscription:{...sub,status:eff},booking_enabled:!['paused','cancelled'].includes(eff)});});
app.post('/api/billing/razorpay/order',requireAuth,(req,res)=>{
  const cfg=razorpayConfig();
  res.json({ok:true,mode:cfg.mode,live_payments:cfg.live,test_only:!cfg.live,amount:49900,currency:'INR',
    note:cfg.live?'Create orders via subscription checkout.':'Test mode — no real payment. Standard package ₹499/month.'})});
app.post('/webhook/razorpay',async(req,res)=>{
  try{const cfg=razorpayConfig();const sig=req.headers['x-razorpay-signature'];
    let verified=false;
    if(cfg.webhookSecret){
      const expected=crypto.createHmac('sha256',cfg.webhookSecret).update(req.rawBody||Buffer.from(JSON.stringify(req.body||{}))).digest('hex');
      verified=!!sig&&sig.length===expected.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected));
      if(!verified)return res.status(400).json({ok:false,error:'Invalid webhook signature'});}
    const event=req.body?.event||'';const entity=req.body?.payload?.subscription?.entity||req.body?.payload?.payment?.entity||{};
    const providerRef=entity.id||entity.subscription_id||null;
    const studioId=Number(entity.notes?.studio_id)||(await findStudioBySubscriptionRef(providerRef))?.id||null;
    const eventId=req.headers['x-razorpay-event-id']||crypto.createHash('sha256').update(req.rawBody||JSON.stringify(req.body||{})).digest('hex');
    const fresh=await recordBillingEvent(eventId,event,studioId,providerRef,{event,provider_ref:providerRef});
    if(!fresh)return res.json({ok:true,duplicate:true,verified});
    const sub=studioId?await applyBillingEvent(studioId,event,providerRef):null;
    res.json({ok:true,verified,mode:cfg.mode,event,studio_id:studioId,subscription_status:sub?.status||null,
      note:cfg.webhookSecret?undefined:'Unsigned test webhook accepted; set RAZORPAY_WEBHOOK_SECRET before live.'});
  }catch(e){console.error('razorpay webhook',e);res.status(500).json({ok:false,error:'Webhook failed'})}});

// Meta Embedded Signup prep: client only ever does Facebook login + OTP + payment method.
const META_CHECKLIST=[
 {id:'tech_provider',label:'Meta Tech Provider approval for ClassBookingOnChat',owner:'us',status:'pending_approval'},
 {id:'app_review',label:'Meta app review: whatsapp_business_management + whatsapp_business_messaging',owner:'us',status:'pending'},
 {id:'embedded_config',label:'Embedded Signup configuration ID created in Meta app',owner:'us',status:'pending'},
 {id:'business_verification',label:'Business verification (documents if Meta asks)',owner:'studio',status:'when_asked'},
 {id:'display_name',label:'Studio display-name approval',owner:'meta',status:'after_signup'},
 {id:'templates',label:'Reminder / booking / teacher-alert templates approved',owner:'us',status:'after_signup'},
 {id:'payment_method',label:'Studio adds payment method for Meta message fees',owner:'studio',status:'during_signup'},
 {id:'otp',label:'Studio enters OTP sent to the studio number',owner:'studio',status:'during_signup'}];
app.get('/api/meta/status',(req,res)=>{const m=metaConfig();
  res.json({ok:true,embedded_signup_ready:m.ready,tech_provider_status:m.techProviderStatus,
    app_id_configured:!!m.appId,config_id_configured:!!m.configId,app_secret_configured:m.hasSecret,
    client_steps:['Enter studio WhatsApp number','Log in to Facebook and approve','Enter the OTP','Add a payment method for Meta fees'],
    we_automate:['Create the WhatsApp Business account','Connect the number to booking','Submit message templates','Send a test booking'],
    checklist:META_CHECKLIST,
    note:m.ready?'Embedded Signup can launch from setup.':'Prep complete; launch waits for Meta Tech Provider approval + app/config IDs. Guided checklist is available meanwhile.'})});
app.post('/api/meta/embedded-signup/session',requireAuth,(req,res)=>{const m=metaConfig();
  if(!m.ready)return res.status(503).json({ok:false,ready:false,tech_provider_status:m.techProviderStatus,
    error:'Meta Embedded Signup is awaiting Tech Provider approval — use the guided checklist for now',checklist:META_CHECKLIST});
  res.json({ok:true,ready:true,app_id:m.appId,config_id:m.configId,studio_id:req.auth.studio.id,
    extras:{sessionInfoVersion:3},note:'Launch FB.login with this config_id; return code + waba_id + phone_number_id to /complete.'})});
// AES-256-GCM at rest for client business tokens; key only from server env, never returned.
function encryptMetaToken(token){
  const key=Buffer.from(process.env.META_TOKEN_ENCRYPTION_KEY||'','base64');
  if(key.length!==32)throw new Error('META_TOKEN_ENCRYPTION_KEY must be base64 32 bytes');
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  const enc=Buffer.concat([cipher.update(String(token),'utf8'),cipher.final()]);
  return ['v1',iv.toString('base64'),cipher.getAuthTag().toString('base64'),enc.toString('base64')].join('.');}
async function graphCall(m,path,opts={}){
  const r=await fetch(`https://graph.facebook.com/${m.graphVersion}${path}`,opts);
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(data.error?.message||('Meta Graph '+r.status));
  return data;}
app.post('/api/meta/embedded-signup/complete',requireAuth,async(req,res)=>{
  const m=metaConfig();const {code,waba_id,phone_number_id,display_name,business_id}=req.body||{};
  if(!code||!/^\d+$/.test(String(waba_id||''))||!/^\d+$/.test(String(phone_number_id||'')))
    return res.status(400).json({ok:false,error:'code, waba_id and phone_number_id are required'});
  if(!m.ready){ // never claim connected before Tech Provider approval + server config
    const status='pending_tech_provider_approval';
    if(pool)await pool.query(`INSERT INTO meta_connections(studio_id,waba_id,phone_number_id,display_name,business_id,status,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(studio_id) DO UPDATE SET waba_id=EXCLUDED.waba_id,phone_number_id=EXCLUDED.phone_number_id,display_name=EXCLUDED.display_name,business_id=EXCLUDED.business_id,status=EXCLUDED.status,updated_at=now()`,
      [req.auth.studio.id,String(waba_id),String(phone_number_id),String(display_name||'').slice(0,120),String(business_id||''),status]);
    else mem.metaConnections.push({studio_id:req.auth.studio.id,waba_id:String(waba_id),phone_number_id:String(phone_number_id),status});
    return res.status(202).json({ok:true,connected:false,status,
      next_steps:['Meta Tech Provider approval','Exchange code for a business token (server-side)','Subscribe our webhook to the WABA','Register the phone number','Submit templates','Send a test hi + booking']});}
  try{
    // Code is short-lived (~30s): exchange immediately, secret stays server-side.
    const qs=new URLSearchParams({client_id:m.appId,client_secret:process.env.META_APP_SECRET,code:String(code)});
    const tok=await graphCall(m,'/oauth/access_token?'+qs);
    if(!tok.access_token)throw new Error('Meta did not return an access token');
    const auth={Authorization:'Bearer '+tok.access_token,'Content-Type':'application/json'};
    await graphCall(m,`/${waba_id}/subscribed_apps`,{method:'POST',headers:auth});
    // Register for Cloud API unless coexistence already registered it; PIN from env, never client-supplied.
    let registerNote='registered';
    try{await graphCall(m,`/${phone_number_id}/register`,{method:'POST',headers:auth,
      body:JSON.stringify({messaging_product:'whatsapp',pin:process.env.WA_REGISTER_PIN||'000000'})});}
    catch(e){registerNote='register: '+e.message}
    const encrypted=encryptMetaToken(tok.access_token);
    if(pool){await pool.query(`INSERT INTO meta_connections(studio_id,waba_id,phone_number_id,display_name,business_id,access_token_encrypted,status,connected_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,'connected',now(),now()) ON CONFLICT(studio_id) DO UPDATE SET waba_id=EXCLUDED.waba_id,phone_number_id=EXCLUDED.phone_number_id,display_name=EXCLUDED.display_name,business_id=EXCLUDED.business_id,access_token_encrypted=EXCLUDED.access_token_encrypted,status='connected',connected_at=now(),updated_at=now()`,
      [req.auth.studio.id,String(waba_id),String(phone_number_id),String(display_name||'').slice(0,120),String(business_id||''),encrypted]);
      await pool.query('UPDATE studios SET wa_phone_id=$1,updated_at=now() WHERE id=$2',[String(phone_number_id),req.auth.studio.id]);}
    else mem.metaConnections.push({studio_id:req.auth.studio.id,waba_id:String(waba_id),phone_number_id:String(phone_number_id),status:'connected'});
    res.json({ok:true,connected:true,status:'connected',register_note:registerNote,
      next_steps:['Submit reminder/booking/teacher-alert templates','Send a test hi + booking','Share QR poster with students']});
  }catch(e){console.error('meta complete',e.message);
    res.status(502).json({ok:false,connected:false,error:'Meta connection could not be completed: '+e.message});}});

// AI support assistant: instant FAQ answers, honest handoff to email. No invented claims.
const SUPPORT_FAQS=[
 {id:'personal_number',q:'Can I use my personal WhatsApp number?',keys:['personal','my number','same number','existing whatsapp'],
  a:'Please keep your personal number for yourself and use a separate studio SIM/eSIM for bookings. The studio number connects to the booking system and cannot also stay open in the WhatsApp phone app. Your personal number receives teacher alerts.'},
 {id:'new_number',q:'I just got a new mobile number. What do I do first?',keys:['new number','new sim','just got','first step','start'],
  a:'1) Make sure the SIM can receive an OTP. 2) Do not open it in the WhatsApp phone app. 3) Use “Am I ready?” on this page for your personal checklist. 4) Start the free trial with the studio number + your teacher number. Meta approval of the display name/templates can take 1–2 days.'},
 {id:'price',q:'What does it cost?',keys:['price','cost','499','charge','pay','meta fee','fees'],
  a:'One Standard package: 1 teacher, up to 50 students — ₹499/month in India, €35/month in Europe, $39/month elsewhere. Annual billing gives 2 months free. It is not per student. Meta (WhatsApp) message fees are separate and paid to Meta; use the fee estimator in Pricing. No card is taken for the 14-day trial.'},
 {id:'payment_missed',q:'What if I miss a payment?',keys:['miss','late payment','pause','unpaid','grace'],
  a:'We remind you before and after the due date and give 5 extra days (grace). Bookings keep working during grace. If payment is still not received, new bookings pause politely and resume as soon as payment succeeds. Your data is kept.'},
 {id:'students',q:'How do students book?',keys:['student','book','app','download','command'],
  a:'Students need no app, password or commands. They scan your QR poster or tap your WhatsApp link, send “Hi”, and choose a class with buttons. They can see credits, cancel within your cutoff, and get reminders.'},
 {id:'setup_time',q:'How long does setup take?',keys:['setup','how long','difficult','technical','help me'],
  a:'Your part is about 5 minutes: studio name, email/password, studio WhatsApp number and teacher number. Defaults cover timetable, plans and reminders — edit later in ⚙ Settings. Meta display-name/template approval may add 1–2 days of waiting.'},
 {id:'language',q:'Which languages are supported?',keys:['language','hindi','french','spanish','arabic','portuguese'],
  a:'We cover the major languages WhatsApp supports, including English, Hindi, Spanish, Portuguese, French, German, Italian, Arabic and Indonesian. Pick the student-message language in setup; timezone is detected automatically.'},
 {id:'privacy',q:'Is my student data private?',keys:['privacy','data','delete','export','safe','secure'],
  a:'Studios cannot see each other’s students. Students see only their own bookings/credits, demo numbers are masked, and health notes are never sent on WhatsApp. You can export your data anytime and request deletion after identity verification. Never share passwords or OTPs with anyone, including us.'},
 {id:'cancel',q:'Can I cancel and leave?',keys:['cancel','leave','refund','stop'],
  a:'Yes — cancel anytime, export students/bookings/payments, and keep your WhatsApp number. There is no lock-in on the monthly package.'},
 {id:'teacher',q:'I am one teacher. Is this for me?',keys:['one teacher','single','solo','50 students','limit'],
  a:'Yes. The launch Standard package is made for a single teacher with up to 50 students — Pilates, yoga, dance or fitness. If you grow beyond that, email support@classbookingonchat.com before adding more students.'}];
function answerSupport(question){
  const q=String(question||'').toLowerCase().trim();
  if(!q)return null;
  let best=null,bestScore=0;
  for(const f of SUPPORT_FAQS){let score=0;
    for(const k of f.keys)if(q.includes(k))score+=k.length;
    if(score>bestScore){bestScore=score;best=f}}
  return bestScore?best:null;}
app.get('/api/support/faqs',(req,res)=>res.json({ok:true,faqs:SUPPORT_FAQS.map(({id,q,a})=>({id,q,a})),
  support_email:'support@classbookingonchat.com'}));
app.post('/api/support/ask',(req,res)=>{
  const question=String(req.body?.question||'').slice(0,500);
  if(question.trim().length<2)return res.status(400).json({ok:false,error:'Ask a question, e.g. “Can I use my personal number?”'});
  const hit=answerSupport(question);
  if(hit)return res.json({ok:true,matched:true,topic:hit.id,answer:hit.a,
    suggestions:SUPPORT_FAQS.filter(f=>f.id!==hit.id).slice(0,3).map(f=>f.q)});
  res.json({ok:true,matched:false,
    answer:'I do not want to guess on that. Email support@classbookingonchat.com with your studio name and setup reference (if you have one), and we will help. Never send passwords or OTPs.',
    support_email:'support@classbookingonchat.com',suggestions:SUPPORT_FAQS.slice(0,3).map(f=>f.q)});});

// Trust / status: live facts only, external gates labelled as pending.
app.get('/api/status',async(req,res)=>{
  const cfg=razorpayConfig(),m=metaConfig();let dbOk=true;
  if(pool){try{await pool.query('SELECT 1')}catch{dbOk=false}}
  res.json({ok:true,checked_at:new Date().toISOString(),components:[
    {id:'website',label:'Website & studio console',status:'live',detail:'Signup, login, private console, setup and demo are running.'},
    {id:'database',label:'Studio data',status:dbOk?'live':'degraded',detail:pool?'Postgres, one private studio per login.':'In-memory demo mode.'},
    {id:'pilot',label:'Pilates With Neelam pilot',status:'live_tested',detail:'Real WhatsApp booking, student reminder and teacher alert confirmed live; demo/register and teacher menu regression-tested.'},
    {id:'payments',label:'Subscription payments (Razorpay)',status:cfg.live?'live':'test_mode',detail:cfg.live?'Live billing enabled.':'Test subscriptions, webhook, grace, pause/resume built. Live charging waits for Razorpay KYC approval (in progress).'},
    {id:'whatsapp_connect',label:'One-tap WhatsApp connect (Meta)',status:m.ready?'live':'pending_approval',detail:m.ready?'Embedded Signup ready.':'Guided checklist available now; one-tap connect waits for Meta Tech Provider approval.'},
    {id:'auth_email',label:'Password reset & email verification',status:emailConfig().provider==='none'?'pending_config':'live',detail:emailConfig().provider==='none'?'Reset/verify links built and tested; email delivery waits for RESEND_API_KEY or EMAIL_WEBHOOK_URL on the server.':'Reset (1h) and verification (48h) links delivered by email.'},
    {id:'support',label:'Support',status:'live',detail:'AI FAQ assistant on this page + support@classbookingonchat.com.'}],
    security:['Passwords hashed (scrypt), never stored in plain text','Login sessions are httpOnly cookies; studios are isolated per account',
      'Webhook signatures verified when secrets are configured','Demo numbers masked; export anytime; deletion after identity verification',
      'Never share OTPs or passwords — we will never ask for them']});});

// WhatsApp webhook: verify + subscription gate (paused studios cannot take bookings)
app.get('/webhook/whatsapp',(req,res)=>{if(req.query['hub.verify_token']===(process.env.WA_VERIFY_TOKEN||'classbooking-verify'))return res.send(req.query['hub.challenge']);res.sendStatus(403)});
app.post('/webhook/whatsapp',async(req,res)=>{
  if(process.env.META_APP_SECRET){const sig=String(req.headers['x-hub-signature-256']||'');
    const expected='sha256='+crypto.createHmac('sha256',process.env.META_APP_SECRET).update(req.rawBody||Buffer.alloc(0)).digest('hex');
    if(sig.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))
      return res.sendStatus(403);}
  const phoneId=req.body?.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id;
  let studio=null;
  if(pool&&phoneId){const r=await pool.query('SELECT * FROM studios WHERE wa_phone_id=$1 LIMIT 1',[String(phoneId)]);studio=r.rows[0]||null}
  studio=studio||mem.studios[0];
  if(studio&&['paused','cancelled'].includes(studio.status))
    return res.json({ok:true,gated:true,reply:'Studio booking is temporarily unavailable. Please contact the studio directly.'});
  mem.messages.push({id:Date.now(),studio_id:studio?.id,direction:'in',body:JSON.stringify(req.body).slice(0,500),created_at:new Date().toISOString()});
  res.json({ok:true,reply:'Hi! Tap Book a class to see classes, or Classes left for your balance.'})});
app.use('/api',(req,res)=>res.status(404).json({ok:false,error:'Not found'}));
app.use(express.static(path.join(__dirname,'public')));
for(const p of ['privacy','terms','data-deletion'])app.get('/'+p,(req,res)=>res.sendFile(path.join(__dirname,'public',p+'.html')));
app.get(['/login','/signup','/app','/app/*'],(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const port=process.env.PORT||3000;
if(require.main===module)migrate().then(()=>app.listen(port,()=>console.log('ClassBookingOnChat on '+port)));
module.exports={app,migrate,mem,emailConfig,hashPassword,verifyPassword,answerSupport,effectiveBillingStatus,razorpayConfig,metaConfig};
