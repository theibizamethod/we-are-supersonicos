// Request-bound Vercel OIDC identity; never sent to client code.
export const MEMORY_ENDPOINT="https://tfnhwycwdahoosidqwvv.supabase.co/functions/v1/supersonicos-create-memory-v2";
export function memoryHeaders(request){
 const key=process.env.NEXT_PUBLIC_SUPERSONICOS_ANON_KEY;
 const identity=request.headers.get("x-vercel-oidc-token");
 if(!key||!identity)throw new Error("Memory backend is not configured.");
 return {apikey:key,Authorization:"Bearer "+key,"x-supersonicos-oidc":identity};
}
export async function checkMemoryBackend(request){
 const r=await fetch(MEMORY_ENDPOINT,{method:"POST",headers:{...memoryHeaders(request),"Content-Type":"application/json"},body:JSON.stringify({check:true}),cache:"no-store",signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw new Error("Memory backend is unavailable.");
 const data=await r.json();if(data?.ready!==true)throw new Error("Memory backend is unavailable.");
}
export async function assertMemoryBackendReady(request){
 if(process.env.SUPERSONICOS_ENABLE_PAYMENTS!=="true"||!process.env.PAYPAL_CLIENT_ID||!process.env.PAYPAL_CLIENT_SECRET)throw new Error("Payments are temporarily unavailable.");
 await checkMemoryBackend(request);
}
