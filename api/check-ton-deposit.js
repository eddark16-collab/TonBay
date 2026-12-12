
const crypto = require("crypto");
const { Address } = require("@ton/core");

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
    .map(([k, v]) => `${k}=${v}`)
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

function rawAddress(value) {
  try {
    return Address.parse(value).toRawString();
  } catch {
    return null;
  }
}

function getComment(message) {
  if (!message) return null;

  if (typeof message.message === "string") {
    return message.message;
  }

  if (typeof message.comment === "string") {
    return message.comment;
  }

  const body = message.decoded_body;

  if (body && typeof body.text === "string") return body.text;
  if (body && typeof body.comment === "string") return body.comment;

  return null;
}

  const body = message.decoded_body;

  if (body && typeof body.text === "string") return body.text;
  if (body && typeof body.comment === "string") return body.comment;

  return null;
}
  if (!message) return null;

  if (typeof message.comment === "string") {
    return message.comment;
  }

  const body = message.decoded_body;

  if (body && typeof body.text === "string") {
    return body.text;
  }

  if (body && typeof body.comment === "string") {
    return body.comment;
  }

  return null;
}

function traceSucceeded(node) {
  if (!node || typeof node !== "object") return false;

  const success =
    node.success === true ||
    node.transaction?.success === true;

  if (!success) return false;

  if (!Array.isArray(node.children)) return false;

  return node.children.every(traceSucceeded);
}

function traceFinalized(node) {
  if (!node || typeof node !== "object") return false;
  if (node.emulated === true) return false;

  if (!Array.isArray(node.out_msgs)) return false;
  if (!Array.isArray(node.children)) return false;

  const hasPendingInternalMessage = node.out_msgs.some(
    msg => msg.msg_type === "int_msg"
  );

  if (hasPendingInternalMessage) return false;

  return node.children.every(traceFinalized);
}

async function tonapi(path, apiKey) {
  const response = await fetch(
    `https://tonapi.io${path}`,
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      }
    }
  );

  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error(`TONAPI error: ${response.status}`);
  }

  return response.json();
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const user = verifyTelegram(req.body?.initData);
    const depositId = req.body?.depositId;

    if (!user?.id) {
      return res.status(401).json({
        error: "Telegram verification failed"
      });
    }

    if (
      typeof depositId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(depositId)
    ) {
      return res.status(400).json({
        error: "Invalid deposit ID"
      });
    }

    const base = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const apiKey = process.env.TONAPI_KEY;
    const wallet = process.env.TONBAY_WALLET_ADDRESS;

    if (!base || !key || !apiKey || !wallet) {
      return res.status(500).json({
        error: "Server configuration missing"
      });
    }

    const receivingAddress = rawAddress(wallet);

    if (!receivingAddress) {
      throw new Error("Invalid TONBAY wallet address");
    }

    const headers = {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json"
    };

    const depositResponse = await fetch(
      `${base}/rest/v1/tonbay_deposits?id=eq.${encodeURIComponent(depositId)}&telegram_id=eq.${user.id}&select=id,status,amount_nano,wallet_address,memo`,
      { headers }
    );

    if (!depositResponse.ok) {
      throw new Error("Deposit lookup failed");
    }

    const deposits = await depositResponse.json();

    if (!deposits.length) {
      return res.status(404).json({
        error: "Deposit not found"
      });
    }

    const deposit = deposits[0];

    if (deposit.status === "confirmed") {
      return res.status(200).json({
        success: true,
        status: "confirmed"
      });
    }

    if (
      deposit.status !== "pending" ||
      !deposit.memo ||
      !deposit.amount_nano ||
      rawAddress(deposit.wallet_address) !== receivingAddress
    ) {
      return res.status(400).json({
        error: "Invalid deposit state"
      });
    }

    const amountNano = BigInt(deposit.amount_nano);

    if (amountNano <= 0n) {
      return res.status(400).json({
        error: "Invalid deposit amount"
      });
    }

    // Read recent transactions of the TONBAY receiving wallet.
    const history = await tonapi(
      `/v2/blockchain/accounts/${encodeURIComponent(receivingAddress)}/transactions?limit=1000`,
      apiKey
    );

    const transactions = history?.transactions;

    if (!Array.isArray(transactions)) {
      throw new Error("Invalid TONAPI transaction response");
    }

    const matches = transactions.filter(tx => {
      const msg = tx.in_msg;

      if (!msg || msg.bounced === true) return false;

      if (rawAddress(msg.destination) !== receivingAddress) {
        return false;
      }

      if (BigInt(msg.value || 0) !== amountNano) {
        return false;
      }

      if (getComment(msg) !== deposit.memo) {
        return false;
      }

      return Boolean(tx.hash);
    });

    if (matches.length === 0) {
      return res.status(200).json({
        success: true,
        status: "pending",
        message: "Payment not found yet"
      });
    }

    // More than one matching payment must be investigated manually.
    if (matches.length !== 1) {
      return res.status(409).json({
        error: "Multiple matching payments require review"
      });
    }

    const transaction = matches[0];

    // Retrieve the complete execution trace.
    const trace = await tonapi(
      `/v2/traces/${encodeURIComponent(transaction.hash)}`,
      apiKey
    );

    if (!trace) {
      return res.status(200).json({
        success: true,
        status: "pending",
        message: "Transaction trace is not available yet"
      });
    }

    if (!traceSucceeded(trace) || !traceFinalized(trace)) {
      return res.status(200).json({
        success: true,
        status: "pending",
        message: "Transaction is not fully finalized"
      });
    }

    // Credit the internal balance only after blockchain verification.
    const creditResponse = await fetch(
      `${base}/rest/v1/rpc/credit_tonbay_deposit`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          p_deposit_id: deposit.id,
          p_telegram_id: user.id,
          p_tx_hash: transaction.hash
        })
      }
    );

    if (!creditResponse.ok) {
      const errorText = await creditResponse.text();
      console.error("Deposit credit failed:", errorText);

      throw new Error("Deposit credit failed");
    }

    return res.status(200).json({
      success: true,
      status: "confirmed"
    });

  } catch (error) {
    console.error("TON deposit verification error:", error);

    return res.status(500).json({
      error: "Deposit verification failed"
    });
  }
};
