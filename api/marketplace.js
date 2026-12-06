
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const response = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/tonbay_listings?status=active&select=id,nft_address,seller_wallet_address,price_nano,created_at&order=created_at.desc`,
      {
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`
        }
      }
    );

    const listings = await response.json();

    if (!response.ok) {
      throw new Error("Could not load listings");
    }

    return res.status(200).json({
      success: true,
      listings
    });

  } catch (error) {
    console.error("Marketplace error:", error);

    return res.status(500).json({
      error: "Could not load marketplace"
    });
  }
};
