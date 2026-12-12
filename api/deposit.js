const crypto = require("crypto");

function verifyTelegram(initData) {
  if (!initData || !process.env.TELEGRAM_BOT_TOKEN) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;

  params.delete("hash");

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (!authDate || now - authDate > 3600 || authDate > now + 60) {
    return null;
  }

  const data = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secret = crypto
    .createHmac("sha256", "WebAppData")
    .update(process.env.TELEGRAM_BOT_TOKEN)
    .digest();

  const expected = crypto
    .createHmac("sha256", secret)
    .update(data)
    .digest("hex");

  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expected, "hex");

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

    const wallet = process.env.TONBAY_WALLET_ADDRESS;
    const supabase = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!wallet || !supabase || !serviceKey) {
      return res.status(500).json({ error: "Server configuration missing" });
    }

    const amountNano = Math.round(amount * 1e9);

    // Unique payment reference for this deposit.
    const memo = "TONBAY-" + crypto.randomBytes(16).toString("hex");

    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json"
    };

    const userResponse = await fetch(
      `${supabase}/rest/v1/tonbay_users?on_conflict=telegram_id`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "resolution=merge-duplicates,return=minimal"
        },
        body: JSON.stringify({
          telegram_id: user.id,
          username: user.username || null
        })
      }
    );

    if (!userResponse.ok) {
      throw new Error("Could not create user account");
    }

    const depositResponse = await fetch(
      `${supabase}/rest/v1/tonbay_deposits`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "return=representation"
        },
        body: JSON.stringify({
          telegram_id: user.id,
          amount_nano: amountNano,
          wallet_address: wallet,
          memo,
          status: "pending"
        })
      }
    );

    const deposits = await depositResponse.json();

    if (!depositResponse.ok || !deposits?.[0]?.id) {
      throw new Error("Could not create deposit request");
    }

    return res.status(200).json({
      success: true,
      depositId: deposits[0].id,
      amountNano,
      receivingWallet: wallet,
      memo,
      status: "pending",
      message: "Deposit request created. Payment is not yet verified."
    });

  } catch (error) {
    console.error("Deposit error:", error);
    return res.status(500).json({
      error: "Could not create deposit"
    });
  }
};
