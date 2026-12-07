
const crypto = require("crypto");

function verifyTelegram(initData) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return null;

  const params = new URLSearchParams(initData || "");
  const hash = params.get("hash");

  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null;

  params.delete("hash");

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (!authDate || authDate > now + 30 || now - authDate > 300) {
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

    if (!user?.id) {
      return res.status(401).json({ error: "Telegram verification failed" });
    }

    const headers = {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
    };

    const url = new URL(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_listings`
    );

    url.searchParams.set("seller_telegram_id", `eq.${user.id}`);
    url.searchParams.set("select", "*");
    url.searchParams.set("order", "created_at.desc");

    const response = await fetch(url.toString(), { headers });

    if (!response.ok) {
      console.error("My listings database error:", await response.text());
      return res.status(500).json({ error: "Could not load your listings" });
    }

    const listings = await response.json();

    return res.status(200).json({
      success: true,
      listings
    });

  } catch (error) {
    console.error("My listings error:", error);
    return res.status(500).json({ error: "Could not load your listings" });
  }
};
