const {db}=require('../lib/ton');
const {uuid}=require('../lib/community');
const {configure,dispatch}=require('../lib/bot-jobs');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 const secret=process.env.TONBAY_SETUP_SECRET;
 const setup=secret&&req.headers.authorization==='Bearer '+secret;
 const job=setup?'configure':req.body?.job;
 try{
   if(!setup&&(!['configure','dispatch'].includes(job)||!uuid(req.body?.ticket)||
    !await db('rpc/gb_take','POST',{job,token_id:req.body.ticket})))
     return res.status(401).json({error:'Unauthorized'});
   const result=job==='configure'?await configure():await dispatch();
   return res.status(result.ok?200:502).json(result);
 }catch{return res.status(503).json({error:'Bot operation unavailable.'})}
};
