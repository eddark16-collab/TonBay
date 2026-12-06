
const crypto = require("crypto");

function verifyTelegram(initData) {
  if (!process.env.TELEGRAM_BOT_TOKEN || !initData) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  params.delete("hash");

  const authDate = Number(params.get("auth_date"));
  if (!authDate || Date.now() / 1000 - authDate > 3600) return null;

  const data = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = crypto.createHmac("sha256", "WebAppData")
    .update(process.env.TELEGRAM_BOT_TOKEN).digest();

  const expected = crypto.createHmac("sha256", secret)
    .update(data).digest("hex");

  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expected, "hex");

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(params.get("user"));
  } catch {
    return null;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const user = verifyTelegram(req.body?.initData);
    const depositId = req.body?.depositId;

    if (!user?.id) {
      return res.status(401).json({ error: "Telegram verification failed" });
    }

    if (!depositId || !/^[0-9a-f-]{36}$/i.test(depositId)) {
      return res.status(400).json({ error: "Invalid deposit ID" });
    }

    // No balance is credited here.
    // Blockchain transaction verification must be completed
    // before a deposit can safely be confirmed.

    const response = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_deposits?id=eq.${encodeURIComponent(depositId)}&telegram_id=eq.${user.id}&select=id,status,amount_nano`,
      {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
        }
      }
    );

    if (!response.ok) {
      throw new Error("Could not check deposit");
    }

    const deposits = await response.json();

    if (!deposits.length) {
      return res.status(404).json({ error: "Deposit not found" });
    }

    return res.status(200).json({
      success: true,
      status: deposits[0].status,
      amountNano: deposits[0].amount_nano,
      message: "Deposit checked. No balance was credited."
    });

  } catch (error) {
    console.error("Deposit verification error:", error);
    return res.status(500).json({ error: "Deposit verification failed" });
  }
};
