import { checkMemoryBackend } from "../../../lib/sonica-cutover";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request){
 try{await checkMemoryBackend(request);return Response.json({ready:true},{headers:{"Cache-Control":"no-store"}})}
 catch{return Response.json({ready:false},{status:503,headers:{"Cache-Control":"no-store"}})}
}
