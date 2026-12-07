
module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const setupSecret = process.env.TONBAY_SETUP_SECRET;

  if (
    !setupSecret ||
    req.headers.authorization !== `Bearer ${setupSecret}`
  ) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (!token || !secret) {
    return res.status(500).json({
      error: "Missing Telegram environment variables"
    });
  }

  const webhookUrl =
    "https://tonbay.vercel.app/api/telegram-webhook";

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: secret,
          allowed_updates: [
            "business_connection",
            "business_message"
          ]
        })
      }
    );

    const result = await response.json();

    return res
      .status(response.ok ? 200 : 502)
      .json(result);
  } catch (error) {
    return res.status(500).json({
      error: "Webhook registration failed"
    });
  }
};

