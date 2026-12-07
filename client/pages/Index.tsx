import Layout from "@/components/Layout";
import EnquiryForm, { type EnquiryHouse } from "@/components/EnquiryForm";
import PrivateBeachesSection from "@/components/PrivateBeaches";
import { apiUrl, imageUrl, placeholderImage } from "@/lib/api";
import {
  sortByRoomOrder,
  getUnitDisplayTitleKey,
  getMaxGuestsForUnit,
} from "@/lib/room-display-order";
import { getFromNightlyPrice } from "@/lib/from-prices";
import { CONTACT_EMAIL, CONTACT_PHONE_DISPLAY, mailtoHref, telHref } from "@/lib/contact";
import { ENQUIRY_ANCHOR, useGoToEnquiry } from "@/lib/enquiry-nav";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BadgeEuro,
  BedDouble,
  CalendarCheck,
  Clock,
  Handshake,
  HeartHandshake,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  ShieldCheck,
  Star,
  Users,
  Waves,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage } from "@/hooks/useLanguage";
import formatCurrency from "@/lib/currency";
import FaqAccordion, { FAQ_KEYS } from "@/components/FaqAccordion";
import { CONTACT_ADDRESS_MAP_URL } from "@/lib/api";

// Google Maps embed (no API key) with a pin on the houses.
const MAP_EMBED_URL = "https://maps.google.com/maps?q=37.2269167,22.88575&z=14&hl=el&output=embed";

type HouseCard = {
  propertyId: string;
  propertyName: string;
  name: string;
  image: string;
  bedrooms: number;
  maxGuests: number;
  fromPrice: number | null;
};

export default function Index() {
  const { language, t } = useLanguage();
  const goToEnquiry = useGoToEnquiry();
  const [houses, setHouses] = useState<HouseCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedHouseId, setSelectedHouseId] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(apiUrl("/api/properties"));
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json();
        const cards: HouseCard[] = [];
        for (const p of (json.data ?? []) as any[]) {
          const units = Array.isArray(p.units) ? p.units : [];
          const u = units[0];
          const name = u?.name ?? p.name;
          cards.push({
            propertyId: p.id,
            propertyName: p.name,
            name,
            image: u?.images?.[0] ?? p.mainImage ?? p.main_image ?? "",
            bedrooms: u?.bedrooms ?? 0,
            maxGuests: getMaxGuestsForUnit(name) ?? u?.maxGuests ?? 0,
            fromPrice: getFromNightlyPrice(name, p.name, u?.basePrice ?? p.startingFrom ?? null),
          });
        }
        if (!cancelled) setHouses(sortByRoomOrder(cards));
      } catch (e) {
        console.error("Failed to load houses", e);
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.title = t("seo.homeTitle");
  }, [language, t]);

  const houseTitle = (name: string) => {
    const k = getUnitDisplayTitleKey(name);
    return k ? t(k) : name;
  };

  const enquiryHouses: EnquiryHouse[] = houses.map((h) => ({ id: h.propertyId, name: h.name }));

  const askAbout = (propertyId: string) => {
    setSelectedHouseId(propertyId);
    goToEnquiry();
  };

  const benefits = [
    { icon: BadgeEuro, title: t("landing.why.price.title"), desc: t("landing.why.price.desc") },
    { icon: HeartHandshake, title: t("landing.why.personal.title"), desc: t("landing.why.personal.desc") },
    { icon: Waves, title: t("landing.why.beaches.title"), desc: t("landing.why.beaches.desc") },
    { icon: ShieldCheck, title: t("landing.why.noPrepay.title"), desc: t("landing.why.noPrepay.desc") },
  ];

  const steps = [
    { icon: BedDouble, title: t("landing.steps.1.title"), desc: t("landing.steps.1.desc") },
    { icon: MessageSquare, title: t("landing.steps.2.title"), desc: t("landing.steps.2.desc") },
    { icon: CalendarCheck, title: t("landing.steps.3.title"), desc: t("landing.steps.3.desc") },
  ];


  return (
    <Layout>
      {/* ── Hero ─────────────────────────────────────────── */}
      <section className="relative isolate overflow-hidden text-white min-h-[88svh] flex items-end md:items-center">
        <video
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster="/newbeach.jpg"
          className="absolute inset-0 -z-10 h-full w-full object-cover"
          aria-hidden
        >
          <source src="/viewvideos/herosectionbackground.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/45 to-black/30" />

        <div className="container-max w-full py-14 md:py-24">
          <div className="max-w-3xl">
            <p className="font-cavolini lowercase text-lg md:text-xl text-white/90 mb-3">
              {t("home.hero.brandTitle")} · {t("home.hero.tagline")}
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.08] tracking-tight drop-shadow-sm">
              {t("landing.hero.title")}
            </h1>
            <p className="mt-5 text-lg md:text-xl text-white/90 max-w-2xl leading-relaxed">
              {t("landing.hero.subtitle")}
            </p>

            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={goToEnquiry}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-7 py-4 text-base font-bold text-slate-900 shadow-lg hover:bg-accent/90 transition-colors min-h-12"
              >
                <MessageSquare size={20} aria-hidden />
                {t("cta.requestLong")}
              </button>
              <a
                href={telHref}
                className="inline-flex items-center justify-center gap-2 rounded-lg border-2 border-white/80 px-7 py-4 text-base font-semibold text-white hover:bg-white/10 transition-colors min-h-12"
              >
                <Phone size={20} aria-hidden />
                {t("cta.call")} {CONTACT_PHONE_DISPLAY}
              </a>
            </div>

            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm md:text-base text-white/90">
              {["landing.hero.chip1", "landing.hero.chip2", "landing.hero.chip3"].map((k) => (
                <li key={k} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
                  {t(k)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ── Proof strip ─────────────────────────────────── */}
      <section aria-label={t("landing.proof.label")} className="border-b border-border bg-primary/5">
        <div className="container-max grid grid-cols-2 md:grid-cols-4 gap-6 py-8 text-center">
          {[
            { v: "2011", l: t("landing.proof.since") },
            { v: "6", l: t("landing.proof.houses") },
            { v: "200+", l: t("common.happyGuests") },
            { v: "4.9", l: t("common.averageRating"), star: true },
          ].map((s) => (
            <div key={s.l}>
              <div className="text-3xl md:text-4xl font-bold text-primary inline-flex items-center gap-1">
                {s.v}
                {s.star && <Star size={24} className="fill-accent text-accent" aria-hidden />}
              </div>
              <p className="text-sm md:text-base text-muted-foreground mt-1">{s.l}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Houses ──────────────────────────────────────── */}
      <section id="houses" className="container-max section-padding scroll-mt-20" aria-labelledby="houses-heading">
        <div className="max-w-2xl mb-10">
          <h2 id="houses-heading" className="text-3xl md:text-4xl font-bold text-foreground mb-3">
            {t("landing.houses.title")}
          </h2>
          <p className="text-muted-foreground text-lg">{t("landing.houses.subtitle")}</p>
        </div>

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-border">
                <div className="aspect-[4/3] bg-muted" />
                <div className="p-5 space-y-3">
                  <div className="h-6 w-2/3 bg-muted rounded" />
                  <div className="h-4 w-1/2 bg-muted rounded" />
                  <div className="h-11 w-full bg-muted rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="rounded-2xl border border-border p-8 text-center">
            <p className="text-muted-foreground mb-4">{t("home.featured.loadError")}</p>
            <a href={telHref} className="btn-primary gap-2">
              <Phone size={18} aria-hidden /> {CONTACT_PHONE_DISPLAY}
            </a>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {houses.map((h, idx) => (
              <article
                key={h.propertyId}
                className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-lg"
              >
                <Link to={`/properties/${h.propertyId}`} className="relative block aspect-[4/3] overflow-hidden bg-muted">
                  <img
                    src={h.image ? imageUrl(h.image) : placeholderImage()}
                    alt={houseTitle(h.name)}
                    loading={idx < 3 ? "eager" : "lazy"}
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    onError={(e) => {
                      e.currentTarget.src = placeholderImage();
                    }}
                  />
                  {h.fromPrice != null && (
                    <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1.5 text-sm shadow">
                      <span className="text-muted-foreground">{t("property.priceFrom")} </span>
                      <strong className="text-primary">{formatCurrency(h.fromPrice, language)}</strong>
                      <span className="text-muted-foreground"> {t("common.perNight")}</span>
                    </span>
                  )}
                </Link>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="text-xl font-bold text-foreground">
                    <Link to={`/properties/${h.propertyId}`} className="hover:text-primary transition-colors">
                      {houseTitle(h.name)}
                    </Link>
                  </h3>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Users size={16} className="text-primary" aria-hidden />
                      {t("landing.houses.upTo").replace("{n}", String(h.maxGuests))}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <BedDouble size={16} className="text-primary" aria-hidden />
                      {t("property.quickInfo.bedrooms").replace("{n}", String(h.bedrooms))}
                    </span>
                  </p>
                  <div className="mt-auto pt-5 grid grid-cols-2 gap-2">
                    <Link to={`/properties/${h.propertyId}`} className="btn-secondary px-3 py-2.5 text-sm min-h-11">
                      {t("landing.houses.view")}
                    </Link>
                    <button
                      type="button"
                      onClick={() => askAbout(h.propertyId)}
                      className="btn-primary px-3 py-2.5 text-sm min-h-11"
                    >
                      {t("landing.houses.ask")}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
        <p className="mt-6 text-sm text-muted-foreground">{t("landing.houses.priceNote")}</p>
      </section>

      {/* ── Why book direct ─────────────────────────────── */}
      <section className="section-padding bg-gradient-to-b from-primary/5 to-background" aria-labelledby="why-heading">
        <div className="container-max grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className="relative">
            <div className="overflow-hidden rounded-3xl shadow-2xl aspect-[4/5] sm:aspect-[5/4] lg:aspect-[4/5]">
              <img
                src="/newbeach2.jpg"
                alt={t("landing.why.imageAlt")}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="absolute -bottom-6 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-xs rounded-2xl bg-card p-5 shadow-xl border border-border">
              <p className="text-3xl font-bold text-primary">2011</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("landing.why.badge")}</p>
            </div>
          </div>

          <div className="pt-6 lg:pt-0">
            <p className="text-sm font-semibold uppercase tracking-widest text-accent">{t("landing.why.eyebrow")}</p>
            <h2 id="why-heading" className="mt-2 text-3xl md:text-4xl font-bold text-foreground">
              {t("landing.why.title")}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">{t("landing.why.subtitle")}</p>
            <ul className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card shadow-sm">
              {benefits.map((b) => (
                <li key={b.title} className="flex gap-4 p-5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <b.icon size={22} aria-hidden />
                  </span>
                  <span>
                    <span className="block text-lg font-bold text-foreground">{b.title}</span>
                    <span className="mt-1 block text-muted-foreground leading-relaxed">{b.desc}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ── How it works ────────────────────────────────── */}
      <section className="section-padding bg-background" aria-labelledby="steps-heading">
        <div className="container-max">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-semibold uppercase tracking-widest text-accent">{t("landing.steps.eyebrow")}</p>
            <h2 id="steps-heading" className="mt-2 text-3xl md:text-4xl font-bold text-foreground">
              {t("landing.steps.title")}
            </h2>
          </div>
          <ol className="relative mt-12 grid gap-6 md:grid-cols-3 md:gap-8">
            {/* connecting line (desktop) */}
            <span aria-hidden className="absolute left-[16.66%] right-[16.66%] top-8 hidden h-0.5 bg-gradient-to-r from-primary/20 via-primary/50 to-primary/20 md:block" />
            {steps.map((s, i) => (
              <li key={s.title} className="relative flex gap-4 md:flex-col md:items-center md:text-center">
                {/* connecting line (mobile) */}
                {i < steps.length - 1 && (
                  <span aria-hidden className="absolute left-8 top-16 bottom-[-1.5rem] w-0.5 bg-primary/25 md:hidden" />
                )}
                <span className="relative z-10 flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-background bg-primary text-primary-foreground shadow-lg">
                  <s.icon size={26} aria-hidden />
                </span>
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm md:mt-6 md:w-full">
                  <p className="text-xs font-bold uppercase tracking-wider text-accent">
                    {t("landing.steps.stepLabel").replace("{n}", String(i + 1))}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-foreground">{s.title}</h3>
                  <p className="mt-2 text-muted-foreground leading-relaxed">{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button type="button" onClick={goToEnquiry} className="btn-primary gap-2 min-h-12">
              {t("cta.requestLong")}
              <ArrowRight size={18} aria-hidden />
            </button>
            <a href={telHref} className="btn-secondary gap-2 min-h-12">
              <Phone size={18} aria-hidden /> {CONTACT_PHONE_DISPLAY}
            </a>
          </div>
        </div>
      </section>

      <PrivateBeachesSection />

      {/* ── Enquiry ─────────────────────────────────────── */}
      <section
        id={ENQUIRY_ANCHOR}
        className="scroll-mt-20 bg-gradient-to-br from-primary to-[hsl(198_60%_26%)] text-white section-padding"
        aria-labelledby="enquiry-heading"
      >
        <div className="container-max grid lg:grid-cols-5 gap-10 items-start">
          <div className="lg:col-span-2">
            <h2 id="enquiry-heading" className="text-3xl md:text-4xl font-bold mb-4">
              {t("landing.enquiry.title")}
            </h2>
            <p className="text-white/90 text-lg leading-relaxed mb-8">{t("landing.enquiry.subtitle")}</p>

            <div className="space-y-3">
              <a
                href={telHref}
                className="flex items-center gap-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/20 p-4 transition-colors"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-slate-900">
                  <Phone size={22} aria-hidden />
                </span>
                <span>
                  <span className="block text-sm text-white/80">{t("landing.enquiry.callLabel")}</span>
                  <span className="block text-xl font-bold">{CONTACT_PHONE_DISPLAY}</span>
                </span>
              </a>
              <a
                href={mailtoHref(t("enquiry.mailSubject"))}
                className="flex items-center gap-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/20 p-4 transition-colors"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-primary">
                  <Mail size={22} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm text-white/80">{t("landing.enquiry.emailLabel")}</span>
                  <span className="block text-lg font-bold break-all">{CONTACT_EMAIL}</span>
                </span>
              </a>
            </div>

            <ul className="mt-8 space-y-3 text-white/90">
              <li className="flex items-start gap-3">
                <Clock size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                {t("landing.enquiry.point1")}
              </li>
              <li className="flex items-start gap-3">
                <Handshake size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                {t("landing.enquiry.point2")}
              </li>
              <li className="flex items-start gap-3">
                <MapPin size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                {t("landing.enquiry.point3")}
              </li>
            </ul>

            <div className="mt-5 overflow-hidden rounded-2xl border border-white/20 bg-white/10 shadow-lg">
              <iframe
                title={t("landing.map.title")}
                src={MAP_EMBED_URL}
                className="block h-64 w-full md:h-72"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
              <a
                href={CONTACT_ADDRESS_MAP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin size={16} aria-hidden /> {t("landing.map.open")}
                </span>
                <ArrowRight size={16} aria-hidden />
              </a>
            </div>
          </div>

          <div className="lg:col-span-3 rounded-3xl bg-card text-card-foreground p-5 sm:p-8 shadow-2xl">
            <h3 className="text-2xl font-bold text-foreground mb-1">{t("landing.enquiry.formTitle")}</h3>
            <p className="text-muted-foreground mb-6">{t("landing.enquiry.formSubtitle")}</p>
            <EnquiryForm houses={enquiryHouses} propertyId={selectedHouseId} idPrefix="home-enq" />
          </div>
        </div>
      </section>

      {/* ── FAQ ─────────────────────────────────────────── */}
      <section className="container-max section-padding max-w-3xl" aria-labelledby="faq-heading">
        <h2 id="faq-heading" className="text-3xl md:text-4xl font-bold text-foreground mb-8 text-center">
          {t("faq.title")}
        </h2>
        <FaqAccordion keys={FAQ_KEYS.slice(0, 5)} />
        <div className="mt-6 text-center">
          <Link to="/faq" className="inline-flex items-center gap-2 font-semibold text-primary hover:underline underline-offset-4">
            {t("landing.faq.all")} <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
        <div className="mt-10 text-center">
          <p className="text-lg font-semibold text-foreground mb-4">{t("faq.contactTitle")}</p>
          <div className="flex flex-col sm:flex-row justify-center gap-3">
            <a href={telHref} className="btn-primary gap-2 min-h-12">
              <Phone size={18} aria-hidden /> {CONTACT_PHONE_DISPLAY}
            </a>
            <a href={mailtoHref(t("enquiry.mailSubject"))} className="btn-secondary gap-2 min-h-12">
              <Mail size={18} aria-hidden /> {CONTACT_EMAIL}
            </a>
          </div>
        </div>
      </section>
    </Layout>
  );
}
