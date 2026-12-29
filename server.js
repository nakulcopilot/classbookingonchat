
const express=require('express');const path=require('path');const crypto=require('crypto');
let Pool; try{Pool=require('pg').Pool}catch{}
const app=express();app.use(express.json({limit:'1mb'}));app.use(express.static(path.join(__dirname,'public')));
const mem={studios:[{id:1,name:'Pilates With Neelam (Demo)',slug:'demo',timezone:'Asia/Kolkata',plan:'growth',status:'trial',trial_ends:'2027-01-12'}],
students:[{id:1,studio_id:1,name:'Priya Sharma',phone:'+919876543210',plan:'Plan A',credits:7,status:'active'},{id:2,studio_id:1,name:'Nakul Raut',phone:'+917702199979',plan:'Plan A',credits:7,status:'active'}],
classes:[{id:1,studio_id:1,title:'Mat Pilates',starts_at:new Date(Date.now()+864e5).toISOString(),capacity:6,booked:2},{id:2,studio_id:1,title:'Reformer',starts_at:new Date(Date.now()+900e5).toISOString(),capacity:6,booked:1}],
bookings:[{id:1,studio_id:1,student:'Priya Sharma',class_title:'Mat Pilates',status:'booked'}],
payments:[{id:1,studio_id:1,student:'Priya Sharma',amount:3000,status:'paid',method:'UPI'}],
messages:[{id:1,studio_id:1,direction:'in',body:'book tomorrow 5pm',created_at:new Date().toISOString()}],
settings:{demo_price:0,demo_prevent_duplicates:true,cancel_cutoff_hours:1,carryforward_max:3,student_reminder_evening_time:'19:00',student_reminder_hours_before:2,teacher_alert_hours_before:1,class_capacity:6,plan_ab_days:[1,3,5],plan_c_days:[1,2,3,4,5],allow_data_export:true},setupSettings:{},leads:[]};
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
CREATE TABLE IF NOT EXISTS settings(studio_id INT PRIMARY KEY,data JSONB DEFAULT '{}');`);
await pool.query(`INSERT INTO studios(name,slug,timezone,plan,status,trial_ends) VALUES('Pilates With Neelam (Demo)','demo','Asia/Kolkata','growth','trial',CURRENT_DATE+14) ON CONFLICT(slug) DO NOTHING`);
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
CREATE INDEX IF NOT EXISTS idx_studios_setup_ref ON studios(setup_ref);`);
console.log('Postgres migrated + demo seeded');}
const api=(name)=>async(req,res)=>{if(pool){try{const r=await pool.query(`SELECT * FROM ${name} ORDER BY id DESC LIMIT 100`);return res.json(r.rows)}catch(e){}}res.json(mem[name]||[])};
app.get('/api/health',(req,res)=>res.json({ok:true,db:pool?'postgres':'memory',time:new Date().toISOString()}));
app.get('/api/overview',(req,res)=>res.json({studio:mem.studios[0],students:mem.students.length,classes:mem.classes.length,bookings:mem.bookings.length,revenue:mem.payments.reduce((a,p)=>a+p.amount,0)}));
['studios','students','classes','bookings','payments','messages'].forEach(n=>app.get('/api/'+n,api(n)));
// Editable studio settings (demo console gear ⚙). Whitelisted + clamped; persists to Postgres when available.
const SETTING_KEYS=['demo_price','demo_prevent_duplicates','cancel_cutoff_hours','carryforward_max','student_reminder_evening_time','student_reminder_hours_before','teacher_alert_hours_before','class_capacity','plan_ab_days','plan_c_days','allow_data_export'];
const clampSetting=(v,d,min,max)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d};
function sanitizeSettings(body={},base=mem.settings){
  const out={...base};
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
  return Object.fromEntries(SETTING_KEYS.map(k=>[k,out[k]]));}
app.get('/api/settings',async(req,res)=>{
  if(pool){try{const r=await pool.query('SELECT data FROM settings WHERE studio_id=1');
    if(r.rows[0]?.data)mem.settings=sanitizeSettings(r.rows[0].data);}catch(e){}}
  res.json(mem.settings);});
app.patch('/api/settings',async(req,res)=>{
  try{mem.settings=sanitizeSettings(req.body||{});
    if(pool)await pool.query(`INSERT INTO settings(studio_id,data) VALUES(1,$1)
      ON CONFLICT(studio_id) DO UPDATE SET data=settings.data||EXCLUDED.data`,[JSON.stringify(mem.settings)]);
    res.json(mem.settings);}
  catch(e){console.error('settings patch',e);res.status(500).json({error:'Could not save settings'})}});
app.post('/api/students',(req,res)=>{const s={id:Date.now(),studio_id:1,credits:8,status:'active',...req.body};mem.students.push(s);res.status(201).json(s)});
app.post('/api/bookings',(req,res)=>{const c=mem.classes.find(x=>x.id==req.body.class_id);if(!c||c.booked>=c.capacity)return res.status(409).json({error:'Class full'});c.booked++;const b={id:Date.now(),studio_id:1,status:'booked',...req.body};mem.bookings.push(b);res.status(201).json(b)});
app.post('/api/leads',(req,res)=>{const lead={id:Date.now(),...req.body};mem.leads.push(lead);res.status(201).json({ok:true,ref:makeRef(),lead})});

// ---------- Active self-serve setup flow ----------
const BILLING_PLANS={starter:{name:'Starter',inr:499,usd:29},growth:{name:'Growth',inr:999,usd:59},pro:{name:'Pro',inr:1999,usd:99}};
const COUNTRY_DEFAULTS={India:{timezone:'Asia/Kolkata',language:'en',currency:'INR',dial:'+91'},France:{timezone:'Europe/Paris',language:'fr',currency:'EUR',dial:'+33'},UAE:{timezone:'Asia/Dubai',language:'en',currency:'AED',dial:'+971'},'United States':{timezone:'America/New_York',language:'en',currency:'USD',dial:'+1'},'United Kingdom':{timezone:'Europe/London',language:'en',currency:'GBP',dial:'+44'},Other:{timezone:'UTC',language:'en',currency:'USD',dial:''}};
const clean=(v,max=160)=>String(v??'').trim().slice(0,max);
const slugify=v=>clean(v,80).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'studio';
const normPhone=v=>{let p=clean(v,24).replace(/[\s()-]/g,'');if(p.startsWith('00'))p='+'+p.slice(2);return p};
const validPhone=p=>/^\+?\d{8,15}$/.test(p||'');
const num=(v,d,min,max)=>{const n=Number(v);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):d};
function makeRef(){return 'CB-'+crypto.randomBytes(4).toString('hex').toUpperCase().slice(0,6)}
function normalizeSetup(body={}){
  const studio=body.studio||{},wa=body.whatsapp||{},tt=body.timetable||{},billing=body.billing||{};
  const country=clean(studio.country||body.country||'India',60);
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
  const billingPlan=clean(billing.plan||body.billing_plan||body.plan||'growth',20).toLowerCase();
  const currency=clean(billing.currency||studio.currency||body.currency||defaults.currency,3).toUpperCase();
  const cycle=clean(billing.cycle||'monthly',20).toLowerCase()==='annual'?'annual':'monthly';
  const price=BILLING_PLANS[billingPlan]?(currency==='INR'?BILLING_PLANS[billingPlan].inr:BILLING_PLANS[billingPlan].usd):null;
  return {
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
      teacher_number:normPhone(wa.teacher_number||body.teacher_phone||wa.number||body.whatsapp_number||body.phone),
      display_name:clean(wa.display_name||studio.name||body.studio_name||body.name,120),
      dedicated_number:!!(wa.dedicated_number??body.dedicated_number),
      meta_ready:!!(wa.meta_ready??body.meta_ready),
      status:'pending_connection'
    },
    timetable:{days,slots,capacity:num(tt.capacity??body.capacity,6,1,50),generate_days:num(tt.generate_days,14,1,31)},
    student_plans:studentPlans,
    billing:{plan:billingPlan,plan_name:BILLING_PLANS[billingPlan]?.name||null,cycle,currency,price,cycle_price:price==null?null:(cycle==='annual'?price*10:price),trial_days:14,status:'trial'},
    rules:{
      demo_price:num(body.rules?.demo_price,0,0,100000),
      cancel_cutoff_hours:num(body.rules?.cancel_cutoff_hours,1,0,72),
      carryforward_max:num(body.rules?.carryforward_max,3,0,30)
    },
    checklist_overrides:(body.checklist&&typeof body.checklist==='object')?body.checklist:{}
  };
}
function validateSetup(d){
  const fields={};
  if(d.studio.name.length<2)fields['studio.name']='Studio name is required';
  if(d.studio.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.studio.email))fields['studio.email']='Enter a valid email';
  if(!validPhone(d.whatsapp.number))fields['whatsapp.number']='Enter WhatsApp number with country code';
  if(d.whatsapp.teacher_number&&!validPhone(d.whatsapp.teacher_number))fields['whatsapp.teacher_number']='Enter a valid teacher number';
  if(!d.timetable.slots.length)fields['timetable.slots']='Add at least one class slot';
  if(!d.student_plans.length)fields['student_plans']='Add at least one student plan';
  if(!BILLING_PLANS[d.billing.plan])fields['billing.plan']='Choose Starter, Growth or Pro';
  return fields;
}
function buildChecklist(d,overrides={}){
  const item=(done,label,next)=>({done:!!done,status:done?'done':'pending',label,next:done?null:next});
  const c={
    studio_details:item(d.studio.name,'Studio details','Add studio name and location'),
    whatsapp_number:item(validPhone(d.whatsapp.number),'WhatsApp number added','Add your dedicated WhatsApp Business number'),
    whatsapp_connected:item(false,'Connect WhatsApp (Meta Embedded Signup)','Connect in Meta — OTP + display-name approval'),
    timetable:item(d.timetable.slots.length,'Timetable & classes generated','Add class slots'),
    student_plans:item(d.student_plans.length,'Student plans & pricing','Add Plan A/B/C pricing'),
    billing_trial:item(!!BILLING_PLANS[d.billing.plan],'14-day trial & billing plan','Choose a billing plan'),
    test_booking:item(false,'Send a test “hi” & book','Message your studio number and book a test class'),
    go_live:item(false,'Go live & share booking number','Share on Instagram / Google / studio door')
  };
  for(const [k,v] of Object.entries(overrides||{}))if(c[k]){const done=typeof v==='object'?!!v.done:!!v;c[k]={...c[k],done,status:done?'done':'pending',next:done?null:c[k].next}}
  return c;
}
function setupStep(checklist){
  if(!checklist.studio_details.done)return 1;
  if(!checklist.whatsapp_number.done)return 2;
  if(!checklist.timetable.done||!checklist.student_plans.done)return 3;
  if(!checklist.billing_trial.done)return 4;
  return 5;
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
function setupResponse(studio,settings,classes,checklist){
  return {ok:true,ref:studio.setup_ref,setup_ref:studio.setup_ref,studio_id:studio.id,
    status:studio.setup_status||'in_progress',setup_step:studio.setup_step||setupStep(checklist),
    studio,settings,classes_created:classes.length,classes:classes.slice(0,20),checklist,
    resume_url:`/?setup=${encodeURIComponent(studio.setup_ref)}#setup`,
    next_steps:Object.values(checklist).filter(c=>!c.done).map(c=>c.next).filter(Boolean)};
}
async function saveSetup(d){
  const checklist=buildChecklist(d,d.checklist_overrides);
  const step=setupStep(checklist);
  const status=checklist.go_live.done?'live':(step>=5?'ready_to_connect':'in_progress');
  const settings={...d.rules,student_plans:d.student_plans,timetable:d.timetable,whatsapp:d.whatsapp,billing:d.billing,setup_ref:d.ref};
  if(!pool){
    let studio=d.ref?mem.studios.find(s=>s.setup_ref===d.ref):null;
    const isNew=!studio;
    if(!studio){studio={id:Math.max(0,...mem.studios.map(s=>+s.id||0))+1};mem.studios.push(studio)}
    Object.assign(studio,{name:d.studio.name,slug:slugify(d.studio.name)+'-'+d.ref.toLowerCase(),timezone:d.studio.timezone,plan:d.billing.plan,status:'trial',
      trial_ends:new Date(Date.now()+14*864e5).toISOString().slice(0,10),setup_ref:d.ref,owner_name:d.studio.owner_name,email:d.studio.email,
      city:d.studio.city,country:d.studio.country,language:d.studio.language,studio_type:d.studio.type,wa_number:d.whatsapp.number,
      teacher_phone:d.whatsapp.teacher_number,currency:d.billing.currency,setup_step:step,setup_status:status,checklist,setup_data:d,updated_at:new Date().toISOString()});
    mem.setupSettings[studio.id]=settings;
    mem.classes=mem.classes.filter(c=>!(c.studio_id===studio.id&&c.source==='setup'));
    const classes=generateClasses(d,studio.id).map((c,i)=>({id:Date.now()+i,...c}));
    mem.classes.push(...classes);
    return {studio,settings,classes,checklist,isNew};
  }
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    let existing=null;
    if(d.ref){const r=await client.query('SELECT * FROM studios WHERE setup_ref=$1 FOR UPDATE',[d.ref]);existing=r.rows[0]||null}
    const slug=slugify(d.studio.name)+'-'+d.ref.toLowerCase();
    const vals=[d.studio.name,slug,d.studio.timezone,d.billing.plan,'trial',d.ref,d.studio.owner_name,d.studio.email,d.studio.city,d.studio.country,
      d.studio.language,d.studio.type,d.whatsapp.number,d.whatsapp.teacher_number,d.billing.currency,step,status,JSON.stringify(checklist),JSON.stringify(d)];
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
    await client.query('COMMIT');
    return {studio,settings,classes,checklist,isNew:!existing};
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
app.post('/api/setup',async(req,res)=>{
  try{
    const d=normalizeSetup(req.body||{});
    const fields=validateSetup(d);
    if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
    if(!d.ref)d.ref=makeRef();
    const saved=await saveSetup(d);
    res.status(saved.isNew?201:200).json(setupResponse(saved.studio,saved.settings,saved.classes,saved.checklist));
  }catch(e){console.error('setup',e);res.status(500).json({ok:false,error:'Could not save setup — please retry'})}
});
app.get('/api/setup/:ref',async(req,res)=>{
  try{const out=await loadSetup(req.params.ref);if(!out)return res.status(404).json({ok:false,error:'Setup reference not found'});res.json(out)}
  catch(e){console.error('setup get',e);res.status(500).json({ok:false,error:'Could not load setup'})}
});
app.patch('/api/setup/:ref',async(req,res)=>{
  try{
    const current=await loadSetup(req.params.ref);if(!current)return res.status(404).json({ok:false,error:'Setup reference not found'});
    const base=(current.studio.setup_data&&typeof current.studio.setup_data==='object')?current.studio.setup_data:{};
    const merged={...base,...(req.body||{}),ref:current.ref,
      studio:{...(base.studio||{}),...(req.body?.studio||{})},
      whatsapp:{...(base.whatsapp||{}),...(req.body?.whatsapp||{})},
      timetable:{...(base.timetable||{}),...(req.body?.timetable||{})},
      billing:{...(base.billing||{}),...(req.body?.billing||{})},
      checklist:{...(current.checklist||{}),...(req.body?.checklist||{})}};
    const d=normalizeSetup(merged);d.ref=current.ref;
    const fields=validateSetup(d);if(Object.keys(fields).length)return res.status(400).json({ok:false,error:'Please fix the highlighted fields',fields});
    const saved=await saveSetup(d);
    res.json(setupResponse(saved.studio,saved.settings,saved.classes,saved.checklist));
  }catch(e){console.error('setup patch',e);res.status(500).json({ok:false,error:'Could not update setup'})}
});

// WhatsApp webhook: verify + subscription gate stub
app.get('/webhook/whatsapp',(req,res)=>{if(req.query['hub.verify_token']===(process.env.WA_VERIFY_TOKEN||'classbooking-verify'))return res.send(req.query['hub.challenge']);res.sendStatus(403)});
app.post('/webhook/whatsapp',(req,res)=>{const studio=mem.studios[0];if(['paused','cancelled'].includes(studio.status))return res.json({ok:true,gated:true,reply:'Studio booking is temporarily unavailable. Please contact the studio.'});mem.messages.push({id:Date.now(),direction:'in',body:JSON.stringify(req.body).slice(0,500),created_at:new Date().toISOString()});res.json({ok:true,reply:'Hi! Reply BOOK to see classes, CREDITS for balance.'})});
// Razorpay stub (replace with SDK + signature verify when keys added)
app.post('/api/billing/razorpay/order',(req,res)=>res.json({stub:true,amount:(req.body.amount||999)*100,currency:'INR',note:'Add RAZORPAY_KEY_ID/SECRET to go live'}));
app.post('/webhook/razorpay',(req,res)=>res.json({ok:true,stub:true,event:req.body.event||null}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const port=process.env.PORT||3000;migrate().then(()=>app.listen(port,()=>console.log('ClassBookingOnChat on '+port)));
