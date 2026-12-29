import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LifeOS",
    short_name: "LifeOS",
    description: "Private planning and application tracker",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0E1015",
    theme_color: "#0E1015",
    icons: [192, 512].map(size => ({
      src: `/lifeos-${size}.png`,
      type: "image/png",
      sizes: `${size}x${size}`,
      purpose: "any",
    })),
  };
}
