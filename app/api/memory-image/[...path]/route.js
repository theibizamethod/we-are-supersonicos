export const runtime="nodejs";
const BASE="https://tfnhwycwdahoosidqwvv.supabase.co";
const MIME=new Set(["image/jpeg","image/png","image/webp","image/heic","image/heif"]);
export async function GET(request,{params}){
 try{
  const {path}=await params;
  if(!Array.isArray(path)||path.length!==2||path[0]!=="originals"||!/^[A-Za-z0-9._-]{1,180}$/.test(path[1])||path[1].includes(".."))return new Response(null,{status:404});
  const key=process.env.NEXT_PUBLIC_SUPERSONICOS_ANON_KEY;if(!key)return new Response(null,{status:503});
  const r=await fetch(BASE+"/storage/v1/object/authenticated/memories/"+path.map(encodeURIComponent).join("/"),{headers:{apikey:key,Authorization:"Bearer "+key},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!r.ok)return new Response(null,{status:r.status>=500?503:404,headers:{"Cache-Control":"no-store"}});
  const type=(r.headers.get("content-type")||"").split(";")[0];if(!MIME.has(type))return new Response(null,{status:404});
  return new Response(r.body,{headers:{"Content-Type":type,"X-Content-Type-Options":"nosniff","Cache-Control":"public, max-age=60, s-maxage=300"}});
 }catch{return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}})}
}
