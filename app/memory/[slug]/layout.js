const SUPABASE_URL="https://tfnhwycwdahoosidqwvv.supabase.co";
const SUPABASE_KEY=process.env.NEXT_PUBLIC_SUPERSONICOS_ANON_KEY||"";

export async function generateMetadata({params}){
 const {slug}=await params;
 let memory=null;
 try{
  const r=await fetch(SUPABASE_URL+"/rest/v1/memories?select=memory_number,participant_name,memory_year,image_path&public_slug=eq."+encodeURIComponent(slug)+"&publish_status=eq.published&limit=1",{headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY},next:{revalidate:60}});
  if(r.ok){const rows=await r.json();memory=rows[0]||null}
 }catch(e){}
 if(!memory)return {title:"WE ARE SUPERSONICOS",description:"One million memories. One image of Ibiza."};
 const num=String(memory.memory_number).padStart(6,"0");
 const title="MEMORY #"+num+" · "+memory.participant_name+" · WE ARE SUPERSONICOS";
 const description="I WAS HERE. "+memory.participant_name+" · Ibiza · "+memory.memory_year+". One million memories. One image of Ibiza.";
 const image=SUPABASE_URL+"/storage/v1/object/public/supersonicos-public/"+memory.image_path;
 const url="https://supersonicos.ibizasonica.com/memory/"+slug;
 return {
  title,description,
  alternates:{canonical:url},
  openGraph:{title,description,url,type:"website",siteName:"WE ARE SUPERSONICOS",images:[{url:image,alt:"Memory #"+num+" · "+memory.participant_name}]},
  twitter:{card:"summary_large_image",title,description,images:[image]}
 };
}

export default function MemoryLayout({children}){return children}
