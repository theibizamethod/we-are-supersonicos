import { assertStudioIdentity, studioOperation } from "../../../../lib/studio-paypal.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request) {
  if(process.env.VERCEL_ENV!=="production")return json({error:"Disabled"},503);
  try {await assertStudioIdentity(request.headers.get("authorization"));}
  catch{return json({error:"Unauthorized"},401);}
  try{
    if(!(request.headers.get("content-type")||"").startsWith("application/json"))return json({error:"Invalid request"},400);
    const raw=await request.text();if(raw.length>1600)return json({error:"Invalid request"},400);
    const body=JSON.parse(raw);
    return json(await studioOperation(body));
  }catch(e){
    const code=typeof e?.message==="string"?e.message:"";
    if(["INVALID_ACTION","INVALID_EXPECTED_PAYMENT"].includes(code))return json({error:"Invalid request"},400);
    if(["STUDIO_PAYMENTS_DISABLED","STUDIO_MERCHANT_NOT_CONFIGURED","PAYPAL_NOT_CONFIGURED"].includes(code))return json({error:"Disabled or not configured"},503);
    return json({error:"Payment provider unavailable or order requires review"},502);
  }
}
