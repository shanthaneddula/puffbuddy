"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { getSupabase } from "./lib/supabase";
import { BRAND, CATALOG_FILTERS } from "../config/brand";

const SESSION_MS = 45_000;
const MAX_COMPARE = 4;
const MAX_COUNTER = 8;

function encodeShare(items) {
  const bytes = new TextEncoder().encode(JSON.stringify(items));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function productImages(product) {
  const images = product?.specs?.images;
  const valid = Array.isArray(images) ? images.filter((x) => typeof x === "string" && /^https?:\/\//i.test(x)) : [];
  return [...new Set([product?.image_url, ...valid].filter((x) => typeof x === "string" && /^https?:\/\//i.test(x)))].slice(0, 3);
}

function productSpecs(product) {
  return product?.specs && typeof product.specs === "object" && !Array.isArray(product.specs)
    ? Object.entries(product.specs).filter(([key, value]) => key !== "images" && value != null && String(value).trim())
    : [];
}

function matchesFilter(product, filter) {
  if (filter === "All") return true;
  const brand = String(product.brand || "").toLowerCase();
  const name = String(product.name || "").toLowerCase();
  const category = String(product.categories?.name || "").toLowerCase();
  if (filter === "0% / 2%") return /0%|2%|zero nicotine|low nicotine/i.test([brand, name, category].join(" "));
  if (filter === "Nixodine") return /nixodine/i.test([brand, name, category].join(" "));
  if (filter === "Hookah DTL") return /hookah|dtl|starbuzz|olit/i.test([brand, name, category].join(" "));
  return [brand, name, category].some((value) => value.includes(filter.toLowerCase()));
}

export default function Kiosk() {
  const supabase = useMemo(() => getSupabase(), []);
  const [screen, setScreen] = useState("idle");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [openAccordion, setOpenAccordion] = useState("overview");
  const [compareIds, setCompareIds] = useState([]);
  const [counterIds, setCounterIds] = useState([]);
  const [requestOpen, setRequestOpen] = useState(false);
  const [request, setRequest] = useState({ product_name: "", brand: "", customer_note: "" });
  const [qr, setQr] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const activityTimer = useRef(null);
  const touchStart = useRef(null);

  const resetSession = useCallback(() => {
    setScreen("idle");
    setSelected(null);
    setCompareIds([]);
    setCounterIds([]);
    setQr("");
    setRequestOpen(false);
    setSearch("");
    setFilter("All");
  }, []);

  const recordActivity = useCallback(() => {
    if (screen === "idle" || screen === "age") return;
    window.clearTimeout(activityTimer.current);
    activityTimer.current = window.setTimeout(resetSession, SESSION_MS);
  }, [resetSession, screen]);

  useEffect(() => {
    setAgeConfirmed(localStorage.getItem("puffbuddy-age-confirmed") === "yes");
    const events = ["pointerdown", "pointermove", "keydown", "touchstart"];
    const onActivity = () => recordActivity();
    events.forEach((event) => window.addEventListener(event, onActivity, { passive: true }));
    return () => {
      events.forEach((event) => window.removeEventListener(event, onActivity));
      window.clearTimeout(activityTimer.current);
    };
  }, [recordActivity]);

  useEffect(() => {
    if (!products.length) return;
    const share = new URLSearchParams(window.location.search).get("share");
    if (!share) return;
    try {
      const binary = atob(share);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const sharedItems = JSON.parse(new TextDecoder().decode(bytes));
      const ids = Array.isArray(sharedItems) ? sharedItems.map((item) => item?.id).filter((id) => products.some((product) => product.id === id)).slice(0, MAX_COUNTER) : [];
      if (ids.length) setCounterIds(ids);
    } catch {
      setNotice("This shared selection could not be opened.");
    }
  }, [products]);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    let active = true;
    (async () => {
      const [catResult, productResult] = await Promise.all([
        supabase.from("categories").select("id,name,sort_order").eq("is_active", true).order("sort_order"),
        supabase.from("products").select("*, categories(name)").eq("is_active", true).order("sort_order").order("created_at", { ascending: false })
      ]);
      if (!active) return;
      if (catResult.error || productResult.error) setNotice("The catalog is temporarily unavailable. Please ask a team member for help.");
      setCategories(catResult.data || []);
      setProducts(productResult.data || []);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [supabase]);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      if (!matchesFilter(product, filter)) return false;
      if (!term) return true;
      return [product.name, product.brand, product.series, product.description, product.categories?.name]
        .some((value) => String(value || "").toLowerCase().includes(term));
    });
  }, [products, filter, search]);

  const compareProducts = useMemo(
    () => compareIds.map((id) => products.find((product) => product.id === id)).filter(Boolean),
    [compareIds, products]
  );
  const counterProducts = useMemo(
    () => counterIds.map((id) => products.find((product) => product.id === id)).filter(Boolean),
    [counterIds, products]
  );

  function toggleId(id, current, setter, limit) {
    setter((items) => items.includes(id) ? items.filter((item) => item !== id) : items.length < limit ? [...items, id] : items);
    if (!current.includes(id) && current.length >= limit) setNotice(`Choose up to ${limit} items.`);
  }

  function openProduct(product) {
    setSelected(product);
    setGalleryIndex(0);
    setOpenAccordion("overview");
    setScreen("detail");
  }

  function goCatalog() {
    if (!ageConfirmed) { setScreen("age"); return; }
    setScreen("catalog");
    window.clearTimeout(activityTimer.current);
    activityTimer.current = window.setTimeout(resetSession, SESSION_MS);
  }

  async function makeQr() {
    if (!counterProducts.length) return;
    const payload = encodeShare(counterProducts.map(({ id, name, brand }) => ({ id, name, brand })));
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("share", payload);
    if (url.href.length > 1800) { setNotice("This selection is too large to share as a QR code."); return; }
    try { setQr(await QRCode.toDataURL(url.href, { width: 320, margin: 2, errorCorrectionLevel: "M" })); }
    catch { setNotice("Could not create the QR code. Please try again."); }
  }

  async function submitRequest(event) {
    event.preventDefault();
    if (!supabase) { setNotice("The request service is not configured."); return; }
    const { error } = await supabase.from("product_requests").insert({
      product_name: request.product_name.trim(),
      brand: request.brand.trim() || null,
      customer_note: request.customer_note.trim() || null,
      source: "kiosk"
    });
    if (error) setNotice("Your request could not be sent. Please ask a team member.");
    else {
      setNotice("Your request has been sent to the team.");
      setRequestOpen(false);
      setRequest({ product_name: "", brand: "", customer_note: "" });
    }
  }

  if (screen === "idle") return (
    <main className="kiosk-idle">
      <div className="idle-grain" aria-hidden="true" />
      <header className="idle-header"><span className="brand-mark">{BRAND.name}</span><span className="idle-label">IN-STORE PRODUCT GUIDE</span></header>
      <section className="idle-center">
        <p className="eyebrow">WELCOME</p>
        <h1>Take a closer<br /><i>look around.</i></h1>
        <p className="idle-subtitle">Browse the in-store catalog and explore verified product information.</p>
        <button className="idle-cta" onClick={goCatalog}>21+ · Tap to explore <span>↗</span></button>
        <p className="idle-legal">For adults of legal age only. Age confirmation is required to continue.</p>
      </section>
      <footer className="idle-footer"><span>{BRAND.name}</span><span>DISCOVER · COMPARE · ASK</span></footer>
    </main>
  );

  if (screen === "age") return (
    <main className="age-gate">
      <div className="age-panel">
        <span className="brand-mark">{BRAND.name}</span>
        <p className="eyebrow">AGE CONFIRMATION</p>
        <h1>Are you 21<br />or older?</h1>
        <p>This in-store product information experience is intended for adults of legal age. This confirmation is not identity verification.</p>
        <button className="button button-dark button-full" onClick={() => {
          localStorage.setItem("puffbuddy-age-confirmed", "yes");
          setAgeConfirmed(true);
          setScreen("catalog");
          window.clearTimeout(activityTimer.current);
          activityTimer.current = window.setTimeout(resetSession, SESSION_MS);
        }}>Yes, I am 21 or older <span>→</span></button>
        <button className="button button-quiet button-full" onClick={() => setScreen("idle")}>No, go back</button>
      </div>
    </main>
  );

  return (
    <main className="kiosk-app" onTouchStart={(event) => { touchStart.current = event.touches[0]?.clientX ?? null; }}>
      <header className="kiosk-topbar">
        <button className="brand-button" onClick={resetSession} aria-label="Start over"><span className="brand-mark">{BRAND.name}</span><span className="brand-caption">PRODUCT DISCOVERY</span></button>
        <nav className="brand-nav" aria-label="Product brands">
          {CATALOG_FILTERS.map((item) => <button key={item} className={filter === item ? "nav-chip active" : "nav-chip"} onClick={() => { setFilter(item); setScreen("catalog"); }}>{item}</button>)}
        </nav>
        <div className="topbar-actions">
          <button className="quiet-action" onClick={() => setRequestOpen(true)}>Request item <span>↗</span></button>
          <button className="start-over" onClick={resetSession}>Start over</button>
        </div>
      </header>

      {notice && <button className="notice-toast" onClick={() => setNotice("")}>{notice}<span>×</span></button>}

      {screen === "catalog" && (
        <section className="catalog-screen">
          <div className="catalog-heading">
            <div><p className="eyebrow">THE IN-STORE COLLECTION</p><h1>Explore the catalog<span>.</span></h1></div>
            <label className="catalog-search"><span>⌕</span><input aria-label="Search catalog" placeholder="Search brand, model or name" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
          </div>
          <div className="catalog-meta"><span>{visibleProducts.length} ITEMS</span><span>Swipe to explore <b>→</b></span></div>
          {loading ? <div className="catalog-empty">Loading the in-store catalog…</div> : !supabase ? <div className="catalog-empty">Catalog connection is not configured. Please ask a team member.</div> : visibleProducts.length === 0 ? <div className="catalog-empty">No matching items. Try another filter or request a product.</div> : (
            <div className="product-rail" onTouchEnd={(event) => {
              if (touchStart.current == null) return;
              const delta = event.changedTouches[0]?.clientX - touchStart.current;
              if (Math.abs(delta) > 60) event.currentTarget.scrollBy({ left: delta < 0 ? 340 : -340, behavior: "smooth" });
              touchStart.current = null;
            }}>
              {visibleProducts.map((product) => (
                <article className="catalog-card" key={product.id}>
                  <button className="card-visual" onClick={() => openProduct(product)} aria-label={`View details for ${product.name}`}>
                    <img src={product.image_url || "/product-placeholder.svg"} alt={product.name} loading="lazy" />
                    <span className="visual-open">VIEW DETAILS ↗</span>
                  </button>
                  <div className="card-copy">
                    <p className="eyebrow">{product.brand || product.categories?.name || "IN STORE"}</p>
                    <h2>{product.name}</h2>
                    {product.series && <p className="card-series">{product.series}</p>}
                    <div className="card-actions">
                      <button onClick={() => openProduct(product)}>Explore details <span>↗</span></button>
                      <button className={counterIds.includes(product.id) ? "round-select selected" : "round-select"} onClick={() => toggleId(product.id, counterIds, setCounterIds, MAX_COUNTER)} aria-label="Select for counter" aria-pressed={counterIds.includes(product.id)}>{counterIds.includes(product.id) ? "✓" : "+"}</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          <div className="catalog-footnote"><span>Product details shown are supplied by the store.</span><span>Ask a team member if you need help.</span></div>
        </section>
      )}

      {screen === "detail" && selected && (
        <section className="detail-screen">
          <div className="detail-left">
            <button className="back-to-catalog" onClick={() => setScreen("catalog")}>← Back to collection</button>
            <p className="eyebrow">{selected.brand || selected.categories?.name || "PRODUCT DETAILS"}</p>
            <h1>{selected.name}</h1>
            {selected.series && <p className="detail-series">{selected.series}</p>}
            <div className="detail-accordions">
              <section className={openAccordion === "overview" ? "accordion open" : "accordion"}>
                <button onClick={() => setOpenAccordion(openAccordion === "overview" ? "" : "overview")}><span>Overview</span><b>{openAccordion === "overview" ? "−" : "+"}</b></button>
                {openAccordion === "overview" && <p>{selected.description || "No verified description has been added. Ask a team member for current product information."}</p>}
              </section>
              <section className={openAccordion === "specs" ? "accordion open" : "accordion"}>
                <button onClick={() => setOpenAccordion(openAccordion === "specs" ? "" : "specs")}><span>Product information</span><b>{openAccordion === "specs" ? "−" : "+"}</b></button>
                {openAccordion === "specs" && (productSpecs(selected).length ? <dl className="spec-list">{productSpecs(selected).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></div>)}</dl> : <p>No verified specifications have been added yet.</p>)}
              </section>
              <section className={openAccordion === "highlights" ? "accordion open" : "accordion"}>
                <button onClick={() => setOpenAccordion(openAccordion === "highlights" ? "" : "highlights")}><span>Additional details</span><b>{openAccordion === "highlights" ? "−" : "+"}</b></button>
                {openAccordion === "highlights" && <ul className="highlight-list">{(selected.highlights || []).length ? selected.highlights.map((item, index) => <li key={index}>{item}</li>) : <li>No additional verified details available.</li>}</ul>}
              </section>
            </div>
            <div className="detail-cta-row">
              <button className="button button-dark" onClick={() => toggleId(selected.id, counterIds, setCounterIds, MAX_COUNTER)}>{counterIds.includes(selected.id) ? "Remove from counter list" : "Select for counter"} <span>→</span></button>
              <button className="button button-light" onClick={() => toggleId(selected.id, compareIds, setCompareIds, MAX_COMPARE)}>{compareIds.includes(selected.id) ? "Remove comparison" : "Add to compare"}</button>
            </div>
          </div>
          <div className="detail-right">
            <div className="detail-image-stage">
              {productImages(selected).length ? <img key={productImages(selected)[galleryIndex]} src={productImages(selected)[galleryIndex]} alt={selected.name} /> : <img src="/product-placeholder.svg" alt="Product image unavailable" />}
              <span className="image-index">{String(galleryIndex + 1).padStart(2, "0")} / {String(Math.max(productImages(selected).length, 1)).padStart(2, "0")}</span>
            </div>
            {productImages(selected).length > 1 && <div className="gallery-controls">{productImages(selected).map((image, index) => <button key={image} className={galleryIndex === index ? "gallery-dot active" : "gallery-dot"} onClick={() => setGalleryIndex(index)} aria-label={`Show image ${index + 1}`} />)}</div>}
            <p className="image-caption">STORE-SUPPLIED PRODUCT PHOTOGRAPHY</p>
          </div>
        </section>
      )}

      {(counterProducts.length > 0 || compareProducts.length > 0) && (
        <aside className="floating-dock">
          <div className="dock-group"><span className="dock-label">FOR THE COUNTER</span><b>{counterProducts.length} selected</b><button className="dock-button" onClick={makeQr} disabled={!counterProducts.length}>Show to staff ↗</button></div>
          <div className="dock-divider" />
          <div className="dock-group"><span className="dock-label">COMPARE</span><b>{compareProducts.length} / {MAX_COMPARE}</b><button className="dock-button" onClick={() => setScreen("compare")} disabled={compareProducts.length < 2}>Compare items ↗</button></div>
          <button className="dock-clear" onClick={() => { setCounterIds([]); setCompareIds([]); setQr(""); }}>Clear</button>
        </aside>
      )}

      {screen === "compare" && (
        <div className="modal-backdrop" onClick={() => setScreen("catalog")}>
          <section className="compare-sheet" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setScreen("catalog")}>×</button>
            <p className="eyebrow">SIDE BY SIDE</p><h2>Compare selected items</h2>
            <div className="compare-grid">{compareProducts.map((product) => <article key={product.id}><img src={product.image_url || "/product-placeholder.svg"} alt="" /><h3>{product.name}</h3><p>{product.brand || "—"}</p>{productSpecs(product).map(([key, value]) => <div className="compare-row" key={key}><span>{key}</span><b>{String(value)}</b></div>)}</article>)}</div>
          </section>
        </div>
      )}

      {qr && <div className="modal-backdrop" onClick={() => setQr("")}><section className="qr-sheet" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setQr("")}>×</button><p className="eyebrow">YOUR SELECTION</p><h2>Show this to a team member</h2><img src={qr} alt="QR code for selected items" /><p>Scan to open this selection on a phone, or show this screen at the counter.</p><button className="button button-dark button-full" onClick={() => setQr("")}>Done</button></section></div>}

      {requestOpen && <div className="modal-backdrop" onClick={() => setRequestOpen(false)}><form className="request-sheet" onSubmit={submitRequest} onClick={(event) => event.stopPropagation()}><button type="button" className="modal-close" onClick={() => setRequestOpen(false)}>×</button><p className="eyebrow">NOT IN THE COLLECTION?</p><h2>Request an item</h2><label>Product or model<input required maxLength={120} value={request.product_name} onChange={(event) => setRequest({ ...request, product_name: event.target.value })} /></label><label>Brand, if known<input maxLength={120} value={request.brand} onChange={(event) => setRequest({ ...request, brand: event.target.value })} /></label><label>Additional details<textarea rows={3} maxLength={500} value={request.customer_note} onChange={(event) => setRequest({ ...request, customer_note: event.target.value })} /></label><button className="button button-dark button-full">Send request</button></form></div>}
    </main>
  );
}
