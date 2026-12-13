# Puffbuddy

Puffbuddy is a touchscreen product-information and discovery kiosk for retail environments.

## Current application

The Next.js App Router application is under `src/app`. The customer kiosk reads active categories and products from Supabase. Staff tools remain isolated at `/admin`.

The `ui/no-scroll-kiosk-shell` branch introduces the fixed-viewport kiosk experience:
- Full-screen idle welcome and separate age-confirmation step.
- Horizontal brand navigation and swipeable product cards.
- Product details with a single-open information accordion and optional image gallery.
- Side-by-side comparison for 2–4 items.
- Counter selection with a QR handoff.
- Product request submission.
- 45-second inactivity reset to the idle screen.
- Central brand configuration in `src/config/brand.js`.

See [docs/KIOSK-UI.md](docs/KIOSK-UI.md) for the interaction model and implementation notes, and [docs/PROJECT-SETUP.md](docs/PROJECT-SETUP.md) for environment and database setup.

## Development principles

- Keep kiosk browsing fast, touch-first, and free of vertical page scrolling on the kiosk viewport.
- Use source-verified product images and specifications. Do not invent missing details.
- Keep the customer flow account-free; staff access remains separate.
- Never commit API keys, credentials, customer data, or production secrets.
- Age confirmation is a user-interface gate, not legal compliance or identity verification.

## Local development

```bash
npm install
npm run dev
```

Set the Supabase public URL and publishable/anon key in `.env.local` using `.env.example`.

## Deployment

Do not promote this branch to production until the build, Supabase policies, QR handoff, staff workflow, and target iPad landscape/portrait behavior have been tested. Keep the existing production deployment available for rollback.
