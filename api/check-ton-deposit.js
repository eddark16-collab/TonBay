const crypto = require("crypto");

function verifyTelegram(initData) {
  if (!initData || !process.env.TELEGRAM_BOT_TOKEN) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!authDate || now - authDate > 3600 || authDate > now + 60) return null;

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

    const base = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiKey = process.env.TONAPI_KEY;

    if (!base || !key || !apiKey || !process.env.TONBAY_WALLET_ADDRESS) {
      return res.status(500).json({ error: "Server configuration missing" });
    }

    const headers = {
      apikey: key,
      Authorization: `Bearer ${key}`
    };

    const response = await fetch(
      `${base}/rest/v1/tonbay_deposits?id=eq.${encodeURIComponent(depositId)}&telegram_id=eq.${user.id}&select=id,status,amount_nano,wallet_address,memo`,
      { headers }
    );

    if (!response.ok) throw new Error("Deposit lookup failed");

    const rows = await response.json();
    if (!rows.length) return res.status(404).json({ error: "Deposit not found" });

    const deposit = rows[0];

    if (deposit.status === "confirmed") {
      return res.status(200).json({ success: true, status: "confirmed" });
    }

    if (deposit.status !== "pending" || !deposit.memo) {
      return res.status(400).json({ error: "Invalid deposit state" });
    }

    // Blockchain verification is intentionally not enabled yet.
    // Never credit a balance based on an unverified transaction.

    return res.status(200).json({
      success: true,
      status: "pending",
      message: "Deposit is awaiting secure blockchain verification."
    });

  } catch (error) {
    console.error("TON deposit check error:", error);
    return res.status(500).json({ error: "Deposit check failed" });
  }
};
