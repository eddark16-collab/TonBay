
module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (
    !secret ||
    req.headers["x-telegram-bot-api-secret-token"] !== secret
  ) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const update = req.body || {};

  if (update.business_connection) {
    const connection = update.business_connection;

    const dbResponse = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_business_connections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
          Prefer: "resolution=merge-duplicates"
        },
        body: JSON.stringify({
          id: connection.id,
          telegram_user_id: connection.user.id,
          is_enabled: connection.is_enabled,
          rights: connection.rights || {},
          updated_at: new Date().toISOString()
        })
      }
    );

    if (!dbResponse.ok) {
      console.error("TONBAY: Failed to save business connection",
        await dbResponse.text()
      );
      return res.status(500).json({ error: "Database save failed" });
    }

    console.log("TONBAY: Business connection saved");
  }

  if (update.business_message) {
    const message = update.business_message;
    console.log("TONBAY: Business message received", {
      hasGift: Boolean(message.gift),
      hasUniqueGift: Boolean(message.unique_gift)
    });
  }

  return res.status(200).json({ ok: true });
};
