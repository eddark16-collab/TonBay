
export default async function handler(req, res) {
  const address = req.query.address;

  if (!address) {
    return res.status(400).json({ error: "Wallet address is required" });
  }

  try {
    const base64 = address.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Buffer.from(base64, "base64");

    if (bytes.length !== 36) {
      return res.status(400).json({ error: "Invalid TON wallet address" });
    }

    const workchain = bytes.readInt8(1);
    const account = bytes.subarray(2, 34).toString("hex");
    const rawAddress = `${workchain}:${account}`;

    const response = await fetch(
      `https://tonapi.io/v2/accounts/${encodeURIComponent(rawAddress)}/nfts?limit=50&indirect_ownership=true`,
      {
        headers: {
          Authorization: `Bearer ${process.env.TONAPI_KEY}`
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json(data);
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: "Unable to load NFTs" });
  }
}
