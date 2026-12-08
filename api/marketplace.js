
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error("Marketplace: Missing Supabase environment variables");
    return res.status(500).json({
      error: "Marketplace configuration error"
    });
  }

  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/tonbay_listings?status=eq.active&select=id,nft_address,seller_wallet_address,price_nano,created_at&order=created_at.desc`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`
        }
      }
    );

    const body = await response.text();

    if (!response.ok) {
      console.error("Marketplace Supabase error:", {
        status: response.status,
        body
      });

      return res.status(500).json({
        error: "Could not load marketplace"
      });
    }

    const rawListings = JSON.parse(body);

const listings = await Promise.all(
  rawListings.map(async listing => {
    try {
      const nftResponse = await fetch(
        `https://tonapi.io/v2/nfts/${encodeURIComponent(listing.nft_address)}`,
        {
          headers: {
            Authorization: `Bearer ${process.env.TONAPI_KEY}`
          }
        }
      );

      if (!nftResponse.ok) return listing;

      const nft = await nftResponse.json();

      return {
        ...listing,
        nft_name: nft.metadata?.name || "TON NFT",
        nft_image:
          nft.previews?.find(p => p.resolution === "500x500")?.url ||
          nft.previews?.[0]?.url ||
          nft.metadata?.image ||
          null
      };
    } catch (error) {
      console.error("NFT metadata error:", error.message);
      return listing;
    }
  })
);

    return res.status(200).json({
      success: true,
      listings
    });

  } catch (error) {
    console.error("Marketplace error:", error.message);

    return res.status(500).json({
      error: "Could not load marketplace"
    });
  }
};
