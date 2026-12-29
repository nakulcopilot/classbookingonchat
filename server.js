
const express=require('express');const path=require('path');
let Pool; try{Pool=require('pg').Pool}catch{}
const app=express();app.use(express.json({limit:'1mb'}));app.use(express.static(path.join(__dirname,'public')));
const mem={studios:[{id:1,name:'Pilates With Neelam (Demo)',slug:'demo',timezone:'Asia/Kolkata',plan:'growth',status:'trial',trial_ends:'2027-01-12'}],
students:[{id:1,studio_id:1,name:'Priya Sharma',phone:'+919876543210',plan:'Plan A',credits:7,status:'active'},{id:2,studio_id:1,name:'Nakul Raut',phone:'+917702199979',plan:'Plan A',credits:7,status:'active'}],
classes:[{id:1,studio_id:1,title:'Mat Pilates',starts_at:new Date(Date.now()+864e5).toISOString(),capacity:6,booked:2},{id:2,studio_id:1,title:'Reformer',starts_at:new Date(Date.now()+900e5).toISOString(),capacity:6,booked:1}],
bookings:[{id:1,studio_id:1,student:'Priya Sharma',class_title:'Mat Pilates',status:'booked'}],
payments:[{id:1,studio_id:1,student:'Priya Sharma',amount:3000,status:'paid',method:'UPI'}],
messages:[{id:1,studio_id:1,direction:'in',body:'book tomorrow 5pm',created_at:new Date().toISOString()}],
settings:{demo_price:0,cancel_cutoff_hours:1,carryforward_max:3}};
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
console.log('Postgres migrated + demo seeded');}
const api=(name)=>async(req,res)=>{if(pool){try{const r=await pool.query(`SELECT * FROM ${name} ORDER BY id DESC LIMIT 100`);return res.json(r.rows)}catch(e){}}res.json(mem[name]||[])};
app.get('/api/health',(req,res)=>res.json({ok:true,db:pool?'postgres':'memory',time:new Date().toISOString()}));
app.get('/api/overview',(req,res)=>res.json({studio:mem.studios[0],students:mem.students.length,classes:mem.classes.length,bookings:mem.bookings.length,revenue:mem.payments.reduce((a,p)=>a+p.amount,0)}));
['studios','students','classes','bookings','payments','messages'].forEach(n=>app.get('/api/'+n,api(n)));
app.get('/api/settings',(req,res)=>res.json(mem.settings));
app.post('/api/students',(req,res)=>{const s={id:Date.now(),studio_id:1,credits:8,status:'active',...req.body};mem.students.push(s);res.status(201).json(s)});
app.post('/api/bookings',(req,res)=>{const c=mem.classes.find(x=>x.id==req.body.class_id);if(!c||c.booked>=c.capacity)return res.status(409).json({error:'Class full'});c.booked++;const b={id:Date.now(),studio_id:1,status:'booked',...req.body};mem.bookings.push(b);res.status(201).json(b)});
app.post('/api/leads',(req,res)=>res.status(201).json({ok:true,ref:'CB-'+Math.random().toString(36).slice(2,8).toUpperCase(),lead:req.body}));
// WhatsApp webhook: verify + subscription gate stub
app.get('/webhook/whatsapp',(req,res)=>{if(req.query['hub.verify_token']===(process.env.WA_VERIFY_TOKEN||'classbooking-verify'))return res.send(req.query['hub.challenge']);res.sendStatus(403)});
app.post('/webhook/whatsapp',(req,res)=>{const studio=mem.studios[0];if(['paused','cancelled'].includes(studio.status))return res.json({ok:true,gated:true,reply:'Studio booking is temporarily unavailable. Please contact the studio.'});mem.messages.push({id:Date.now(),direction:'in',body:JSON.stringify(req.body).slice(0,500),created_at:new Date().toISOString()});res.json({ok:true,reply:'Hi! Reply BOOK to see classes, CREDITS for balance.'})});
// Razorpay stub (replace with SDK + signature verify when keys added)
app.post('/api/billing/razorpay/order',(req,res)=>res.json({stub:true,amount:(req.body.amount||999)*100,currency:'INR',note:'Add RAZORPAY_KEY_ID/SECRET to go live'}));
app.post('/webhook/razorpay',(req,res)=>res.json({ok:true,stub:true,event:req.body.event||null}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const port=process.env.PORT||3000;migrate().then(()=>app.listen(port,()=>console.log('ClassBookingOnChat on '+port)));
