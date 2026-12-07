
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

  console.log("TONBAY: Telegram update types", Object.keys(update));

  if (update.business_connection) {
    console.log("TONBAY: Business connection update received");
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
