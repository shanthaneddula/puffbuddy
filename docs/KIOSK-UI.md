# Kiosk UI implementation

## Viewport and navigation

The customer kiosk uses a single application viewport sized to `100dvh` with document-level overflow hidden. The product rail is horizontally scrollable; detail content and modal content use their own bounded scroll areas when needed. This keeps the kiosk shell stationary instead of allowing a long page to scroll vertically.

## Customer flow

1. **Idle** — full-screen welcome screen with a 21+ entry action.
2. **Age confirmation** — a separate confirmation step. The confirmation is stored locally to avoid repeating it on every session.
3. **Catalog** — horizontal brand/category navigation, search, and a horizontally swipeable product rail.
4. **Detail** — split image/information stage. The overview, product information, and additional details accordions are mutually exclusive.
5. **Compare** — side-by-side comparison for up to four selected products.
6. **Counter handoff** — selected product IDs and basic labels are encoded into a QR URL. The same kiosk route can read the shared selection after it is opened.
7. **Product request** — submits a request to the existing `product_requests` Supabase table.

A 45-second inactivity timer returns the customer experience to the idle screen and clears the current session selections.

## Catalog data integrity

The kiosk reads the existing `categories` and `products` tables. Product descriptions, highlights, specifications, and image URLs are rendered only when present in the database. Missing values are identified as unavailable; the interface must not infer product characteristics, formulas, strengths, puff counts, or flavor notes.

The brand filters are navigation labels, not a substitute for verified catalog taxonomy. The current filter matcher checks existing brand, product name, series, category, and stored specification text. As the catalog schema is normalized, replace this compatibility matcher with explicit brand, line, formula, and strength fields.

## Configuration

- Kiosk name and catalog navigation labels: `src/config/brand.js`.
- Customer kiosk and state transitions: `src/app/page.jsx`.
- Viewport, touch layout, and visual styles: `src/app/globals.css`.
- Supabase browser client: `src/app/lib/supabase.js`.
- Staff console: `src/app/admin/page.jsx`.

## Safety and operational notes

- The age confirmation is a UX step only; it is not identity or legal-age verification.
- Customer kiosk browsing does not require a customer account.
- The staff console retains its separate Supabase staff authentication and allowlist.
- QR payloads contain selected product IDs and display labels only. They are not durable share tokens and should not be treated as authorization.
- Public Supabase read and insert policies, request abuse controls, and staff-only write policies must be reviewed before production use.
- Use official or authorized product photography and verify that each image matches the exact catalog item before publishing.

## Acceptance checks

- [ ] Kiosk root fits the target iPad viewport without document-level vertical scrolling.
- [ ] Catalog rail can be swiped horizontally and cards remain touch-sized.
- [ ] Age confirmation appears as a separate step when not previously confirmed.
- [ ] Details accordion permits only one open section.
- [ ] Comparison refuses additions beyond four items.
- [ ] Counter selection refuses additions beyond eight items.
- [ ] QR opens a selection on a second device after age confirmation.
- [ ] Inactivity returns to idle after 45 seconds.
- [ ] Product requests submit successfully with production Supabase policies.
- [ ] Existing `/admin` staff authentication and catalog management still work.
- [ ] Production build succeeds and the kiosk is checked on the target iPad.
