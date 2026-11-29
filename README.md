# turmericandtomato.com

One-page site for Turmeric & Tomato, Boyds, Maryland. Plain HTML, no build step.
Served by GitHub Pages on the custom domain in `CNAME`.

- Turmeric photos in `img/` are the family's own.
- Tomato photos are hotlinked from Unsplash as stand-ins until real ones arrive.
- The hero (`img/turmeric-root-cutout.webp`) is the family's photo of the root in the green jar,
  extended with an image model so the fingers the camera cut off are whole, then cut out.
  The tips at the top and right and the base of the jar are filled in, not photographed.

## Selling (2026-11-29)

- The page takes no payment. Its only call to action is the message form (`#message`).
- The form posts to the Cloudflare Worker in `_worker/` (`turmericandtomato-message`). Each message is saved
  in KV first, then emailed to hello@turmericandtomato.com through Resend (sent from a copia.co address,
  reply-to set to the visitor). List saved messages with `cd _worker && npm run messages`.
- hello@turmericandtomato.com is Namecheap email forwarding (Domain tab, Redirect Email) to two family inboxes.
- Dried and ground turmeric are marked "coming soon" on purpose: Maryland does not allow home-dried herbs
  or vegetables under its cottage food rules. They go on sale once the on-farm home processing licence is in hand.
