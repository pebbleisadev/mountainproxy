# Mountain Proxy

A Cloudflare Workers web proxy for **explicitly authorised domains**. It is not an unrestricted/open proxy and does not bypass network, school, workplace, or account restrictions.

## Features

- URL/search bar and proxied page view
- Multiple tabs
- Local bookmarks and browsing history
- Responsive mobile layout
- Admin page for managing the server-side domain allowlist
- Settings for appearance and browsing preferences
- Cloudflare Worker backend with strict destination validation
- Optional KV persistence for admin-managed allowlist

## Deploy to Cloudflare Workers

Requirements: Node.js 20+ and a Cloudflare account.

1. Install dependencies:
   `npm install`
2. Create a KV namespace:
   `npx wrangler kv namespace create MOUNTAIN_PROXY_KV`
3. Copy the returned namespace ID into `wrangler.jsonc` under `kv_namespaces[0].id`.
4. Set an admin password:
   `npx wrangler secret put ADMIN_PASSWORD`
5. Set the initial allowed domains in `wrangler.jsonc` under `vars.ALLOWED_HOSTS`. Use comma-separated hostnames only, for example:
   `developer.mozilla.org,html.duckduckgo.com,example.com`
6. Test locally:
   `npm run dev`
7. Deploy:
   `npm run deploy`

If you do not want the admin-managed list to persist in KV, remove the KV binding from `wrangler.jsonc`. The Worker will then use `ALLOWED_HOSTS` as a read-only allowlist.

## Admin

Open **Admin** in the app and enter the value configured as the `ADMIN_PASSWORD` Worker secret. Admins can add or remove exact hostnames from the KV-backed allowlist. Use hostnames only, not URLs or wildcard patterns.

## Security model

- Only HTTPS destinations are accepted.
- Destinations must exactly match an allowlisted hostname.
- Localhost, private/reserved IP literals, credentials in URLs, and non-standard ports are rejected.
- Only GET requests are proxied.
- Redirects are checked against the allowlist before they are followed.
- The admin API requires the server-side password.
- Bookmarks, history, tabs, and visual preferences stay in the user's browser.

The allowlist is a security boundary. Only add domains you own or are authorised to access. Do not expose the admin password in client-side code.
