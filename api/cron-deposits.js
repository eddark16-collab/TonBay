// Beta: real payment and custody endpoints intentionally disabled.
module.exports = async (req,res) => res.status(403).json({error:'Real transfers are disabled in TonBay Beta.'});
