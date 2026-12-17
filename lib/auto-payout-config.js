'use strict';
// Public addresses only. No private keys or signing credentials.
// Proposed dedicated hot wallet; auto payouts remain disabled until reviewed.
const HOT_WALLET='UQDQDZz0K5r2aknA5OQNw_vKW0jU4y7ASAjHT5bhc91-UIed';
// Existing manual deployments do not have the new tables. After migrating,
// leave this flag explicitly false to pause sending but retain verification.
const hasAutoSchema=()=>process.env.GB_AUTO_PAYOUTS_ENABLED!==undefined;
module.exports={HOT_WALLET,hasAutoSchema};
