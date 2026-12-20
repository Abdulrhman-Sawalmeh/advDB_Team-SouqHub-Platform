import { z } from "zod";

// Only browser-rendered HTTPS URLs are accepted; the server never fetches them.
export const mediaUrl = z.string().trim().max(2048).pipe(z.url({ protocol: /^https$/ }))
  .refine((value) => { const url = new URL(value); return !url.username && !url.password; })
  .nullable().optional();
