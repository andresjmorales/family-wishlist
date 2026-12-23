export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return Response.json(
    {
      id: "/",
      name: "Family Wishlist",
      short_name: "Wishlist",
      start_url: `/open/${encodeURIComponent(code)}`,
      scope: "/",
      display: "standalone",
      background_color: "#eef0f7",
      theme_color: "#eef0f7",
      icons: [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
