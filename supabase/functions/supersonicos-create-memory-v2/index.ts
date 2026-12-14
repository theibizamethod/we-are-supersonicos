import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "jsr:@supabase/supabase-js@2";
const bucket="supersonicos-public";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function equal(a:string,b:string){const enc=new TextEncoder();const x=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(a))),y=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(b)));let n=0;for(let i=0;i<x.length;i++)n|=x[i]^y[i];return n===0;}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const expected=Deno.env.get("SUPERSONICOS_WRITE_TOKEN_V1");
 if(!expected||expected.length<32)return json({error:"Service unavailable"},503);
 if(!await equal(req.headers.get("x-supersonicos-token")||"",expected))return json({error:"Unauthorized"},403);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 if(req.headers.get("content-type")?.includes("application/json")){
  try{const body=await req.json();if(body.check!==true)return json({error:"Invalid request"},400);
   const b=await db.storage.getBucket(bucket);const rows=await db.from("memories").select("memory_number",{head:true,count:"exact"});
   if(b.error||!b.data?.public||rows.error)return json({ready:false},503);
   return json({ready:true});
  }catch{return json({ready:false},503);}
 }
 let path:string|undefined;
 try{
  const form=await req.formData(),photo=form.get("photo"),name=String(form.get("name")||"").trim(),year=Number(form.get("year")),email=String(form.get("email")||"").trim().toLowerCase(),order=String(form.get("paypal_order_id")||"").trim(),capture=String(form.get("paypal_capture_id")||"").trim();
  const px=Number(form.get("position_x")),py=Number(form.get("position_y")),gx=Number(form.get("grid_x")),gy=Number(form.get("grid_y"));
  if(!(photo instanceof File)||!name||name.length>80||!Number.isInteger(year)||year<1900||year>new Date().getUTCFullYear()||!/^\S+@\S+\.\S+$/.test(email)||!order||!capture||order.length>100||capture.length>100)return json({error:"Invalid memory or payment details"},400);
  if(!Number.isFinite(px)||!Number.isFinite(py)||!Number.isInteger(gx)||!Number.isInteger(gy)||gx<0||gx>159||gy<0||gy>124)return json({error:"Invalid artwork position"},400);
  const ext:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/heic":"heic","image/heif":"heif"};
  if(!ext[photo.type]||photo.size<1||photo.size>15*1024*1024)return json({error:"Invalid photograph"},400);
  const existing=await db.from("memory_contacts").select("memory_id").eq("paypal_capture_id",capture).maybeSingle();
  if(existing.error)return json({error:"Memory service unavailable"},503);
  if(existing.data)return json({error:"This PayPal payment has already been used."},409);
  path="originals/"+crypto.randomUUID()+"."+ext[photo.type];
  const upload=await db.storage.from(bucket).upload(path,new Uint8Array(await photo.arrayBuffer()),{contentType:photo.type,upsert:false,cacheControl:"86400"});
  if(upload.error)return json({error:"Unable to upload photograph"},503);
  const result=await db.rpc("supersonicos_create_paid_memory",{p_participant_name:name,p_memory_year:year,p_image_path:path,p_position_x:px,p_position_y:py,p_grid_x:gx,p_grid_y:gy,p_email:email,p_paypal_order_id:order,p_paypal_capture_id:capture});
  if(result.error){await db.storage.from(bucket).remove([path]);return json({error:result.error.code==="23505"?"This PayPal payment has already been used.":"Unable to create memory."},result.error.code==="23505"?409:503);}
  const m=Array.isArray(result.data)?result.data[0]:result.data;
  if(!m)return json({error:"Unable to confirm memory"},503);
  return json({memory:{memory_number:m.memory_number,public_slug:m.public_slug,participant_name:m.participant_name,memory_year:m.memory_year,position_x:m.position_x,position_y:m.position_y,image_path:m.image_path,image_url:db.storage.from(bucket).getPublicUrl(path).data.publicUrl}});
 }catch{return json({error:"Unable to create memory"},500);}
});