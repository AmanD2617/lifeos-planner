import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LifeOS",
    short_name: "LifeOS",
    description: "Private planning and application tracker",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f7f4",
    theme_color: "#133c37",
    icons: [192, 512].map(size => ({
      src: `/lifeos-${size}.png`,
      type: "image/png",
      sizes: `${size}x${size}`,
    })),
  };
}
