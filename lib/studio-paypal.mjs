import { createHash, createPublicKey, verify } from "node:crypto";

const issuer = "https://oidc.vercel.com/ibiza-sonica";
const audience = "https://vercel.com/ibiza-sonica";
const subject = "owner:ibiza-sonica:project:ibiza-sonica:environment:production";
const ownerId = "team_4tEwXY47tCj7AEtrmHvkQfGf";
const projectId = "prj_eftLmFHUxSSWhun0RQQEbu41n0pz";
const paypal = "https://api-m.paypal.com";
const returnOrigin = "https://www.ibizasonica.com";
const statuses = new Set(["CREATED","PAYER_ACTION_REQUIRED","SAVED"]);
const amounts = new Set([12500,19500,27450,25000,39000,54900]);
const balanceAmounts = new Set([12500,19500,27450]);
let jwksCache, oauthCache, merchantCache;
const err = (code) => new Error(code);
function parse64(s) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw err("UNAUTHORIZED");
  return JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
}
export async function assertStudioIdentity(header, fetcher=fetch, now=Date.now()) {
  if (typeof header !== "string" || header.length > 12000 || !header.startsWith("Bearer ")) throw err("UNAUTHORIZED");
  const parts=header.slice(7).split(".");
  if (parts.length!==3 || !/^[A-Za-z0-9_-]+$/.test(parts[2])) throw err("UNAUTHORIZED");
  const h=parse64(parts[0]), p=parse64(parts[1]);
  // Use only fixed trusted issuers; incoming JWT cannot choose an arbitrary JWKS URL.
  if (h.alg!=="RS256" || typeof h.kid!=="string" || h.kid.length>128 || h.jku || h.jwk || h.x5u || h.crit ||
      ![issuer,"https://oidc.vercel.com"].includes(p.iss) || p.aud!==audience || p.sub!==subject ||
      p.owner!=="ibiza-sonica" || p.owner_id!==ownerId || p.project!=="ibiza-sonica" || p.project_id!==projectId ||
      p.environment!=="production" || typeof p.deployment_id!=="string" ||
      !Number.isInteger(p.exp)||!Number.isInteger(p.nbf)||!Number.isInteger(p.iat)||
      p.exp<=now/1000 || p.nbf>now/1000+15 || p.iat>now/1000+15 || p.exp-p.iat>7500) throw err("UNAUTHORIZED");
  const uri=p.iss+"/.well-known/jwks";
  let keys;
  if (fetcher===fetch&&jwksCache?.uri===uri&&jwksCache.until>now) keys=jwksCache.keys;
  if (!keys?.some(k=>k.kid===h.kid)) {
    const response=await fetcher(uri,{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(7000)});
    if (!response.ok) throw err("IDENTITY_UNAVAILABLE");
    const j=await response.json(); if(!Array.isArray(j.keys))throw err("IDENTITY_UNAVAILABLE");
    keys=j.keys;
    if(fetcher===fetch)jwksCache={uri,keys,until:now+120000};
  }
  const matches=keys.filter(k=>k.kid===h.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig"));
  if(matches.length!==1)throw err("UNAUTHORIZED");
  const key=createPublicKey({key:matches[0],format:"jwk"});
  if(!verify("RSA-SHA256",Buffer.from(parts[0]+"."+parts[1]),key,Buffer.from(parts[2],"base64url")))throw err("UNAUTHORIZED");
  return true;
}
function credentials() {
  if(process.env.VERCEL_ENV!=="production"||!process.env.PAYPAL_CLIENT_ID||!process.env.PAYPAL_CLIENT_SECRET)throw err("PAYPAL_NOT_CONFIGURED");
  return {id:process.env.PAYPAL_CLIENT_ID,secret:process.env.PAYPAL_CLIENT_SECRET};
}
async function token(fetcher) {
  const c=credentials(),now=Date.now();
  if(fetcher===fetch&&oauthCache?.until>now)return oauthCache.token;
  const r=await fetcher(paypal+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(c.id+":"+c.secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw err("PAYPAL_AUTH_FAILED");
  const j=await r.json();if(typeof j.access_token!=="string"||!j.access_token)throw err("PAYPAL_AUTH_FAILED");
  if(fetcher===fetch)oauthCache={token:j.access_token,until:now+Math.min(300,Math.max(0,Number(j.expires_in)-60)||0)*1000};
  return j.access_token;
}
async function resolveMerchant(t, reference, fetcher) {
  const pinned=process.env.STUDIO_PAYPAL_LIVE_MERCHANT_ID;
  if(pinned){if(!/^[A-Z0-9]{10,30}$/.test(pinned))throw err("STUDIO_MERCHANT_NOT_CONFIGURED");return pinned;}
  if(!reference || !/^[A-Z0-9]{17}$/.test(reference.orderId)||! /^[A-Z0-9]{17}$/.test(reference.captureId))return null;
  const cacheKey=reference.orderId+":"+reference.captureId;
  if(fetcher===fetch&&merchantCache?.key===cacheKey&&merchantCache.until>Date.now())return merchantCache.id;
  // Read ONLY a previously recorded memory purchase, using the existing app's own OAuth identity.
  // Never send purchase details or this account identifier to the public site.
  const order=await api(fetcher,t,"/v2/checkout/orders/"+encodeURIComponent(reference.orderId));
  if(order?.id!==reference.orderId||order.status!=="COMPLETED"||order.intent!=="CAPTURE"||order.purchase_units?.length!==1)throw err("REFERENCE_PAYMENT_MISMATCH");
  const u=order.purchase_units[0], capture=u.payments?.captures;
  if(!/^[A-Z0-9]{10,30}$/.test(u.payee?.merchant_id||"") || cents(u.amount)!==100 ||
     !Array.isArray(capture)||capture.length!==1||capture[0].id!==reference.captureId||capture[0].status!=="COMPLETED"||cents(capture[0].amount)!==100)
    throw err("REFERENCE_PAYMENT_MISMATCH");
  const id=u.payee.merchant_id;
  if(fetcher===fetch)merchantCache={key:cacheKey,id,until:Date.now()+300000};
  return id;
}
const safeId=(v)=>typeof v==="string"&&/^[A-Za-z0-9-]{1,128}$/.test(v);
function expected(e, needOrder) {
  if(!e||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(e.bookingId)||
      !/^SS-[0-9]{4}-[0-9]{6,}$/.test(e.reference)||!["initial","balance"].includes(e.kind)||
      !(e.kind==="balance"?balanceAmounts:amounts).has(e.amountCents) || (needOrder?!safeId(e.orderId):e.orderId!==undefined))
    throw err("INVALID_EXPECTED_PAYMENT");
  return e;
}
const invoice=e=>e.reference+"-"+e.kind.toUpperCase();
const marker=e=>e.bookingId+":"+e.kind;
const requestId=(e,action)=>createHash("sha256").update("sonica-studio:"+marker(e)+":"+action).digest("hex").slice(0,36);
function cents(a) {
  if(a?.currency_code!=="EUR"||typeof a.value!=="string"||!/^\d{1,8}\.\d{2}$/.test(a.value))throw err("PAYPAL_AMOUNT_INVALID");
  const [whole,fraction]=a.value.split("."); return Number(whole)*100+Number(fraction);
}
function validated(order,e,m) {
  if(!safeId(order?.id)||(e.orderId&&order.id!==e.orderId)||order.intent!=="CAPTURE"||order.purchase_units?.length!==1)throw err("PAYPAL_ORDER_MISMATCH");
  const u=order.purchase_units[0];
  if(u.reference_id!==invoice(e)||u.invoice_id!==invoice(e)||u.custom_id!==marker(e)||u.payee?.merchant_id!==m||cents(u.amount)!==e.amountCents)throw err("PAYPAL_ORDER_MISMATCH");
  return u;
}
function captureRecord(order,e,m) {
  const u=validated(order,e,m), c=u.payments?.captures;
  if(order.status!=="COMPLETED"||!Array.isArray(c)||c.length!==1||!safeId(c[0].id)||c[0].status!=="COMPLETED"||c[0].final_capture!==true||cents(c[0].amount)!==e.amountCents||!Number.isFinite(Date.parse(c[0].create_time)))throw err("PAYPAL_CAPTURE_INCOMPLETE");
  return {orderId:order.id,captureId:c[0].id,amountCents:e.amountCents,currency:"EUR",capturedAt:new Date(c[0].create_time).toISOString()};
}
function approval(order, id) {
  const url=order.links?.find(l=>l.rel==="payer-action"||l.rel==="approve")?.href;
  if(typeof url!=="string")throw err("PAYPAL_APPROVAL_MISSING");
  const u=new URL(url);
  if(u.protocol!=="https:"||u.hostname!=="www.paypal.com"||u.username||u.password||u.searchParams.get("token")!==id)throw err("PAYPAL_APPROVAL_INVALID");
  return u.href;
}
async function api(fetcher,t,path,body,id) {
  const headers={Authorization:"Bearer "+t,Accept:"application/json","Content-Type":"application/json"};
  if(id)headers["PayPal-Request-Id"]=id;
  if(body!==undefined)headers.Prefer="return=representation";
  const r=await fetcher(paypal+path,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw err("PAYPAL_REQUEST_FAILED");
  return r.json();
}
export async function studioOperation(body, fetcher=fetch) {
  // Health validates OAuth only. It never creates or captures an order, nor returns access tokens.
  if(body?.action==="health"){
    const t=await token(fetcher);
    const merchantConfigured=Boolean(await resolveMerchant(t,body.reference,fetcher).catch(()=>null));
    return {connected:true,liveEnabled:process.env.STUDIO_PAYPAL_LIVE_ENABLED==="yes",merchantConfigured};
  }
  if(!["create","inspect","capture","read"].includes(body?.action))throw err("INVALID_ACTION");
  if(process.env.STUDIO_PAYPAL_LIVE_ENABLED!=="yes")throw err("STUDIO_PAYMENTS_DISABLED");
  const e=expected(body.expected,body.action!=="create"),t=await token(fetcher);
  const m=await resolveMerchant(t,body.reference,fetcher);if(!m)throw err("STUDIO_MERCHANT_NOT_CONFIGURED");
  if(body.action==="create"){
    const created=await api(fetcher,t,"/v2/checkout/orders",{intent:"CAPTURE",purchase_units:[{reference_id:invoice(e),invoice_id:invoice(e),custom_id:marker(e),payee:{merchant_id:m},description:"IBIZA SONICA · Studio booking",amount:{currency_code:"EUR",value:(e.amountCents/100).toFixed(2)}}],payment_source:{paypal:{experience_context:{brand_name:"IBIZA SONICA",shipping_preference:"NO_SHIPPING",user_action:"PAY_NOW",return_url:returnOrigin+"/studio-bookings/my-bookings",cancel_url:returnOrigin+"/studio-bookings/my-bookings"}}}},requestId(e,"create"));
    if(!safeId(created?.id))throw err("PAYPAL_ORDER_MISMATCH");
    const order=await api(fetcher,t,"/v2/checkout/orders/"+encodeURIComponent(created.id));
    validated(order,{...e,orderId:created.id},m);
    return {orderId:created.id,approvalUrl:approval(created,created.id)};
  }
  const path="/v2/checkout/orders/"+encodeURIComponent(e.orderId);
  let order=await api(fetcher,t,path);
  validated(order,e,m);
  if(body.action==="inspect"){
    if(order.status==="APPROVED"||order.status==="COMPLETED")return {state:"capture_ready"};
    if(!statuses.has(order.status))throw err("PAYPAL_ORDER_REVIEW_REQUIRED");
    return {state:"approval",approvalUrl:approval(order,e.orderId)};
  }
  if(body.action==="read")return captureRecord(order,e,m);
  if(order.status==="COMPLETED")return captureRecord(order,e,m);
  if(order.status!=="APPROVED")throw err("PAYPAL_ORDER_NOT_APPROVED");
  await api(fetcher,t,path+"/capture",{},requestId(e,"capture"));
  return captureRecord(await api(fetcher,t,path),e,m);
}
