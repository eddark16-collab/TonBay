const crypto = require("crypto");

function verifyTelegram(initData) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");

  if (!hash) return null;

  params.delete("hash");

  const authDate = Number(params.get("auth_date"));
  if (!authDate || Date.now() / 1000 - authDate > 86400) {
    return null;
  }

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secret = crypto
    .createHmac("sha256", "WebAppData")
    .update(process.env.TELEGRAM_BOT_TOKEN)
    .digest();

  const expectedHash = crypto
    .createHmac("sha256", secret)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expectedHash, "hex");

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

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
    const amount = Number(req.body?.amount);

    if (!user?.id) {
      return res.status(401).json({ error: "Telegram verification failed" });
    }

    if (!Number.isFinite(amount) || amount < 0.1 || amount > 10000) {
      return res.status(400).json({ error: "Invalid deposit amount" });
    }

    const amountNano = Math.round(amount * 1e9);

    const headers = {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    };

    const userResponse = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_users?on_conflict=telegram_id`,
      {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          telegram_id: user.id,
          username: user.username || null
        })
      }
    );

        if (!userResponse.ok) {
      throw new Error("Could not create user account: " + await userResponse.text());
    }

    const depositResponse = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_deposits`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          telegram_id: user.id,
          amount_nano: amountNano,
          status: "pending"
        })
      }
    );

    const depositText = await depositResponse.text();
let deposits;

try {
  deposits = JSON.parse(depositText);
} catch {
  throw new Error("Supabase deposit error: " + depositText);
}

    if (!depositResponse.ok || !deposits?.[0]?.id) {
      throw new Error("Could not create deposit: " + depositText);
    }

    return res.status(200).json({
      depositId: deposits[0].id,
      amountNano,
      status: "pending"
    });

  } catch (error) {
    console.error("Deposit creation error:", error);
    return res.status(500).json({ error: error.message || "Could not create deposit" });
  }
}
