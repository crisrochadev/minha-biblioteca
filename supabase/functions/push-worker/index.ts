import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import webpush from "npm:web-push@3.6.7";

// Only the scheduler can authorize this function. All key material stays server-side.
const response = (status:number,data:object) => new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function isPushEndpoint(value:string):boolean {
  try { const url=new URL(value); return url.protocol==="https:" && !url.port && !url.username && !url.password &&
    /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname);
  } catch { return false; }
}
function makeClient() {
  let secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!secret) { const raw=Deno.env.get("SUPABASE_SECRET_KEYS"); if(raw) secret=JSON.parse(raw).default; }
  if(!secret) throw Error("Server configuration missing");
  return createClient(Deno.env.get("SUPABASE_URL")!,secret,{auth:{autoRefreshToken:false,persistSession:false}});
}
Deno.serve(async req=>{
  if(req.method!=="POST") return response(405,{error:"Method not allowed"});
  const token=req.headers.get("X-Library-Worker");
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return response(401,{error:"Unauthorized"});
  try{
    const db=makeClient();
    const authorized=await db.rpc("push_worker_authorize",{p_token:token});
    if(authorized.error || !authorized.data) return response(401,{error:"Unauthorized"});
    const pair=webpush.generateVAPIDKeys();
    const config=await db.rpc("push_worker_config",{p_public:pair.publicKey,p_private:pair.privateKey});
    if(config.error || !config.data?.[0]?.private_key) throw Error("Push configuration unavailable");
    webpush.setVapidDetails("https://crisrochadev.github.io/minha-biblioteca/",config.data[0].public_key,config.data[0].private_key);
    const jobs=await db.rpc("push_worker_claim",{p_limit:30});
    if(jobs.error) throw Error("Job claim failed");
    const rows=jobs.data||[];
    let sent=0,failed=0;
    for(let offset=0;offset<rows.length;offset+=5){
      await Promise.all(rows.slice(offset,offset+5).map(async(job:any)=>{
        let result="failed";
        try{
          if(!isPushEndpoint(job.endpoint)){result="expired";}
          else {
            const subscription={endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth_key}};
            const payload=JSON.stringify({title:job.title,body:job.body,route:job.route,tag:job.event_key});
            await webpush.sendNotification(subscription,payload,{TTL:86400,urgency:"normal",timeout:8000});
            result="sent";sent++;
          }
        }catch(e:any){
          const status=Number(e?.statusCode||0);
          result=[404,410].includes(status)?"expired":(status===0||status===429||status>=500)?"retry":"failed";
        }
        if(result!=="sent")failed++;
        const completion=await db.rpc("push_worker_finish",{p_job_id:job.job_id,p_result:result});
        if(completion.error)console.error("Push job finish failed");
      }));
    }
    return response(200,{ok:true,claimed:rows.length,sent,failed});
  }catch{
    console.error("Push worker failed");
    return response(500,{error:"Push worker unavailable"});
  }
});
