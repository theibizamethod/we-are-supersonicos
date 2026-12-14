// Server-only payment gate. Never expose the write token to the browser.
export const MEMORY_ENDPOINT="https://tfnhwycwdahoosidqwvv.supabase.co/functions/v1/supersonicos-create-memory-v2";
export function memoryHeaders(){
 const key=process.env.NEXT_PUBLIC_SUPERSONICOS_ANON_KEY;
 const token=process.env.SUPERSONICOS_WRITE_TOKEN_V1;
 if(!key||!token||token.length<32)throw new Error("Memory backend is not configured.");
 return {apikey:key,Authorization:"Bearer "+key,"x-supersonicos-token":token};
}
export async function assertMemoryBackendReady(){
 if(process.env.SUPERSONICOS_ENABLE_PAYMENTS!=="true")throw new Error("Payments are temporarily unavailable.");
 const r=await fetch(MEMORY_ENDPOINT,{method:"POST",headers:{...memoryHeaders(),"Content-Type":"application/json"},body:JSON.stringify({check:true}),cache:"no-store",signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw new Error("Memory backend is unavailable.");
 const data=await r.json();if(data?.ready!==true)throw new Error("Memory backend is unavailable.");
}
