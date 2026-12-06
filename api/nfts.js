
export default async function handler(req, res) {
  const address = req.query.address;

  if (!address) {
    return res.status(400).json({ error: "Wallet address is required" });
  }

  try {
    const response = await fetch(
      `https://tonapi.io/v2/accounts/${encodeURIComponent(address)}/nfts?limit=50`,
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
