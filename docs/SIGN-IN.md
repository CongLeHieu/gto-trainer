# Sign-in: state and how to open it to everyone

State on 2027-01-01: email link only, sent by the default mail service of Supabase. It writes only to members of the
project's Supabase team, 2 emails an hour, so nobody else can sign in. No Google, no own domain.

Ready in the code: a "Đăng nhập bằng Google" button that shows by itself once Google is on in Supabase
(`googleSignInEnabled` in `src/lib/db.ts` asks `GET /auth/v1/settings` when the form opens), Vietnamese errors
(`src/lib/signIn.ts`), `public/quyen-rieng-tu.html` and `public/dieu-khoan.html` with links on the start page.
Check: `qa/scripts/sign-in.cjs`.

The new app name is **Inlay** (owner, 2027-01-01); both pages already say it, with the old name beside it until the app is renamed. Google's
branding says Inlay too; the email templates follow with the redesign.

Contact address in both pages: chosen by the owner on 2027-01-01.

## Step 1: Google (free, no domain)
1. Owner, [Google Auth Platform](https://console.cloud.google.com/auth/overview): new project, audience External, support email.
   Branding: home page `https://gto-trainer-hazel.vercel.app`, privacy `/quyen-rieng-tu.html`, terms `/dieu-khoan.html`.
   Scopes: only `openid`, `userinfo.email`, `userinfo.profile`. Then **Publish app** (in Testing, only listed users are meant to sign in).
2. Clients → Web application. JavaScript origin `https://gto-trainer-hazel.vercel.app`, redirect URI
   `https://rohthrfpeualwcmgdkwx.supabase.co/auth/v1/callback`.
3. Supabase → Authentication → Providers → Google: paste the client ID and secret (never in this repo), enable.
4. Supabase → Authentication → URL Configuration: Site URL `https://gto-trainer-hazel.vercel.app`, and the same with `/**` in Redirect URLs.
   That pattern does not match the address without a slash at the end, so the app asks to come back to `<origin>/`; an address that
   matches nothing goes to the Site URL.
5. Check with an account outside the team; the same email as an existing account must open the same data.

Until Google verifies the brand, its page shows the domain `rohthrfpeualwcmgdkwx.supabase.co` instead of the app's name.
Google refuses sign-in inside the built-in browsers of other apps (`disallowed_useragent`): open the site in a real browser.

## Step 2: email for everyone (needs an own domain)
1. The owner buys a domain; add it to Vercel, change the Site URL / redirect URLs, Google branding and origin, `og:url` and the
   image URLs in `index.html` and `supabase/templates/`.
2. Mail service: Amazon SES (from 0.10 USD per 1,000 emails). Not Resend: its
   [acceptable use policy](https://resend.com/legal/acceptable-use) forbids "gambling services or products", it reviews no use case in advance
   and grants no exceptions; a study tool may be fine, but a closed account would stop every sign-in email. The
   [AWS policy](https://aws.amazon.com/aup/) does not name gambling. Still prefer a domain without "poker" in it.
   Owner: AWS account, verify the domain (DNS records), ask for production access (a new account only writes to verified addresses),
   create SMTP credentials.
3. Supabase → Authentication → SMTP: the SES host of the region, port, user and password (never in this repo), sender on the domain.
   The limit becomes 30 emails an hour (can be raised).
4. Paste `supabase/templates/*.html` (B-75a): custom SMTP unlocks the templates.
