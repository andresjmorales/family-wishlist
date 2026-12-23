import type { Metadata } from "next";

/** What shows up when someone texts a link to the site. */
export const preview = (title: string, description: string): Metadata => ({
  title,
  description,
  openGraph: { type: "website", siteName: "Hushlist", title, description, images: [{ url: "/preview.png", width: 1200, height: 630, alt: "Six presents in a row, one of them missing" }] },
  twitter: { card: "summary_large_image" },
});
