import { assertMemoryBackendReady } from "../../../../lib/sonica-cutover";
export const runtime="nodejs";
export async function GET(request){
 try{await assertMemoryBackendReady(request)}catch{return Response.json({error:"Memory service is unavailable."},{status:503})}
 const clientId=process.env.PAYPAL_CLIENT_ID;
 if(!clientId) return Response.json({error:"PayPal is not configured."},{status:500});
 return Response.json({clientId});
}