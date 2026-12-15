const {db,endpoint}=require('../lib/ton');
module.exports=endpoint(async(body,uid,res)=>{
 if(process.env.SUPABASE_URL!=='https://wyedomdyknwvkfylljpf.supabase.co') return res.status(503).json({error:'Beta database required'});
 if(body.action!=='state') return res.status(403).json({error:'Real transfers are disabled in TonBay Beta.'});
 const nano=await db('rpc/tonbay_available','POST',{uid});
 return res.json({nano:String(nano),admin:false,enabled:false,pending:[],beta:true});
});
