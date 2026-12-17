'use strict';
// Public addresses only. No private keys or signing credentials.
// Dedicated V4R2 wallet. Sending also requires explicit database activation.
const HOT_WALLET='UQDQDZz0K5r2aknA5OQNw_vKW0jU4y7ASAjHT5bhc91-UIed';
// Existing manual deployments do not have the new tables. After migrating,
// leave this flag explicitly false to pause sending but retain verification.
const hasAutoSchema=()=>process.env.GB_AUTO_PAYOUTS_ENABLED!==undefined;
const production=()=>process.env.VERCEL_ENV==='production'&&
  (!process.env.VERCEL_PROJECT_ID||process.env.VERCEL_PROJECT_ID==='prj_eHH6cDQCzT4d7P3upE9jknk7nUuA')&&
  process.env.SUPABASE_URL?.replace(/\/$/,'')==='https://mjdalmcebyupiygesibv.supabase.co';
const productionReady=()=>production()&&process.env.GB_AUTO_PAYOUTS_ENABLED==='true'&&
  Boolean(process.env.TURNKEY_API_PUBLIC_KEY&&process.env.TURNKEY_API_PRIVATE_KEY&&
    process.env.TURNKEY_ORGANIZATION_ID&&process.env.TONAPI_KEY);
module.exports={HOT_WALLET,hasAutoSchema,production,productionReady};
