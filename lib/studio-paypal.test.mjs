import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {assertStudioIdentity,studioOperation} from "./studio-paypal.mjs";
const now=Date.now(),ts=Math.floor(now/1000);
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"test-key",alg:"RS256",use:"sig"};
const claims={iss:"https://oidc.vercel.com/ibiza-sonica",aud:"https://vercel.com/ibiza-sonica",sub:"owner:ibiza-sonica:project:ibiza-sonica:environment:production",owner:"ibiza-sonica",owner_id:"team_4tEwXY47tCj7AEtrmHvkQfGf",project:"ibiza-sonica",project_id:"prj_eftLmFHUxSSWhun0RQQEbu41n0pz",environment:"production",deployment_id:"dpl_mock",exp:ts+100,nbf:ts-10,iat:ts-10};
const jwt=(change={},head={})=>{const a=Buffer.from(JSON.stringify({alg:"RS256",kid:"test-key",...head})).toString("base64url"),b=Buffer.from(JSON.stringify({...claims,...change})).toString("base64url");return "Bearer "+a+"."+b+"."+sign("RSA-SHA256",Buffer.from(a+"."+b),privateKey).toString("base64url")};
const jwks=async url=>{assert.equal(url,"https://oidc.vercel.com/ibiza-sonica/.well-known/jwks");return Response.json({keys:[jwk]})};
test("allowed production identity, exact signed claims",async()=>assert.equal(await assertStudioIdentity(jwt(),jwks,now),true));
test("reject preview, other project, expired, wrong audience, issuer, algorithm and forged signature",async()=>{
  for(const c of [{environment:"preview"},{project_id:"prj_other"},{owner_id:"team_other"},{aud:"https://example.invalid"},{exp:ts-5},{iss:"https://evil.invalid"}])await assert.rejects(assertStudioIdentity(jwt(c),jwks,now));
  await assert.rejects(assertStudioIdentity(jwt({},{alg:"none"}),jwks,now));
  const parts=jwt().split(".");parts[2]="YWJjZA";await assert.rejects(assertStudioIdentity(parts.join("."),jwks,now));
});
const e={bookingId:"1f4abee1-5121-4ba2-972c-668cf9eb8330",reference:"SS-2027-000001",kind:"initial",amountCents:12500};
const merchant="TESTMERCHANT01",id="ORDER123",expected={...e,orderId:id};
function order(status="APPROVED",change={}){return {id,intent:"CAPTURE",status,purchase_units:[{reference_id:"SS-2027-000001-INITIAL",invoice_id:"SS-2027-000001-INITIAL",custom_id:e.bookingId+":initial",payee:{merchant_id:merchant},amount:{currency_code:"EUR",value:"125.00"},payments:{captures:[{id:"CAPTURE001",status:"COMPLETED",final_capture:true,amount:{currency_code:"EUR",value:"125.00"},create_time:"2027-03-01T10:00:00Z"}]},...change}],links:[{rel:"payer-action",href:"https://www.paypal.com/checkoutnow?token=ORDER123"}]};}
process.env.VERCEL_ENV="production";process.env.PAYPAL_CLIENT_ID="mock-id";process.env.PAYPAL_CLIENT_SECRET="mock-secret";
delete process.env.STUDIO_PAYPAL_LIVE_ENABLED;process.env.STUDIO_PAYPAL_LIVE_MERCHANT_ID=merchant;
test("health only authenticates, payment closed by default, preview denied",async()=>{
  const calls=[];const mock=async(u,o)=>{calls.push(u);assert.equal(o.method,"POST");return Response.json({access_token:"mock-token",expires_in:100})};
  assert.deepEqual(await studioOperation({action:"health"},mock),{connected:true,liveEnabled:false,merchantConfigured:true});
  assert.equal(calls.length,1);await assert.rejects(studioOperation({action:"create",expected:e},mock),/DISABLED/);assert.equal(calls.length,1);
  process.env.VERCEL_ENV="preview";await assert.rejects(studioOperation({action:"health"},mock),/NOT_CONFIGURED/);process.env.VERCEL_ENV="production";
});
test("checkout matches marker, amount, merchant and existing capture; never double captures",async()=>{
  process.env.STUDIO_PAYPAL_LIVE_ENABLED="yes";
  let calls=[];const auth=Response.json;
  const completed=async(u,o)=>{calls.push([u,o.method]);return u.endsWith("/token")?Response.json({access_token:"mock-token"}):Response.json(order("COMPLETED"))};
  const data=await studioOperation({action:"capture",expected},completed);assert.equal(data.captureId,"CAPTURE001");assert.equal(calls.filter(([u])=>u.endsWith("/capture")).length,0);
  for(const change of [{payee:{merchant_id:"WRONGMERCHANT"}},{amount:{currency_code:"EUR",value:"1.00"}},{invoice_id:"supersonicos-memory"}]){
    const f=async(u)=>u.endsWith("/token")?Response.json({access_token:"mock-token"}):Response.json(order("APPROVED",change));
    await assert.rejects(studioOperation({action:"capture",expected},f),/MISMATCH/);
  }
  await assert.rejects(studioOperation({action:"create",expected:{...e,amountCents:100}},completed),/INVALID_EXPECTED/);
  let posted=false;const f=async(u,o)=>{if(u.endsWith("/token"))return Response.json({access_token:"mock-token"});if(u.endsWith("/capture")){assert.equal(o.headers["PayPal-Request-Id"].length,36);posted=true;return Response.json({})}return Response.json(order(posted?"COMPLETED":"APPROVED"))};
  assert.equal((await studioOperation({action:"capture",expected},f)).captureId,"CAPTURE001");
});
test("new booking is a distinct 125 EUR order; approval links verified",async()=>{
  let posted;const f=async(u,o)=>{
    if(u.endsWith("/token"))return Response.json({access_token:"mock-token"});
    if(u.endsWith("/orders")){posted=JSON.parse(o.body);assert.equal(o.headers["PayPal-Request-Id"].length,36);return Response.json(order("CREATED"))}
    return Response.json(order("CREATED"));
  };
  const result=await studioOperation({action:"create",expected:e},f);
  assert.equal(result.orderId,id);assert.equal(posted.purchase_units[0].amount.value,"125.00");assert.equal(posted.purchase_units[0].invoice_id,"SS-2027-000001-INITIAL");
  const x=await studioOperation({action:"inspect",expected},f);assert.equal(x.state,"approval");
  const malicious=async(u)=>u.endsWith("/token")?Response.json({access_token:"mock-token"}):Response.json({...order("CREATED"),links:[{rel:"approve",href:"https://evil.invalid/?token=ORDER123"}]});
  await assert.rejects(studioOperation({action:"inspect",expected},malicious),/APPROVAL_INVALID/);
});
test("merchant resolved only from an exact, completed historical one-euro capture, using read-only GET",async()=>{
  delete process.env.STUDIO_PAYPAL_LIVE_MERCHANT_ID;delete process.env.STUDIO_PAYPAL_LIVE_ENABLED;
  const reference={orderId:"ABCD1234567890123",captureId:"EFGH1234567890123"};
  const calls=[];
  const f=async (u,o)=>{
    calls.push([u,o.method]);
    if(u.endsWith("/token"))return Response.json({access_token:"test"});
    return Response.json({id:reference.orderId,intent:"CAPTURE",status:"COMPLETED",purchase_units:[{payee:{merchant_id:merchant},amount:{currency_code:"EUR",value:"1.00"},payments:{captures:[{id:reference.captureId,status:"COMPLETED",amount:{currency_code:"EUR",value:"1.00"}}]}}]});
  };
  assert.deepEqual(await studioOperation({action:"health",reference},f),{connected:true,liveEnabled:false,merchantConfigured:true});
  assert.equal(calls.length,2);assert.equal(calls[1][1],"GET");
  const wrong={...reference,captureId:"IJKL1234567890123"};
  const wrongF=async(u,o)=>u.endsWith("/token")?Response.json({access_token:"test"}):Response.json({id:reference.orderId,intent:"CAPTURE",status:"COMPLETED",purchase_units:[{payee:{merchant_id:merchant},amount:{currency_code:"EUR",value:"1.00"},payments:{captures:[{id:reference.captureId,status:"COMPLETED",amount:{currency_code:"EUR",value:"1.00"}}]}}]});
  assert.equal((await studioOperation({action:"health",reference:wrong},wrongF)).merchantConfigured,false);
});
