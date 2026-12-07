
const { Address } = require("@ton/core");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const address = String(req.query.address || "").trim();

  if (!address) {
    return res.status(400).json({
      error: "Wallet address is required"
    });
  }

  if (!process.env.TONAPI_KEY) {
    console.error("TONAPI_KEY is missing");

    return res.status(500).json({
      error: "NFT service is not configured"
    });
  }

  try {
    // Parse and validate friendly or raw TON addresses.
    const rawAddress = Address.parse(address).toRawString();

    const response = await fetch(
      `https://tonapi.io/v2/accounts/${encodeURIComponent(rawAddress)}/nfts?limit=50&indirect_ownership=true`,
      {
        headers: {
          Authorization: `Bearer ${process.env.TONAPI_KEY}`
        }
      }
    );

    if (!response.ok) {
      console.error("TonAPI NFT error:", response.status);

      return res.status(502).json({
        error: "Could not load wallet NFTs"
      });
    }

    const data = await response.json();

    return res.status(200).json(data);

  } catch (error) {
    console.error("NFT endpoint error:", error.message);

    return res.status(400).json({
      error: "Invalid TON wallet address or NFT request failed"
    });
  }
};
