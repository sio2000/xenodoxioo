import { useEffect } from "react";
import { Mail, MapPin, MessageSquare, Phone } from "lucide-react";
import Layout from "@/components/Layout";
import FaqAccordion from "@/components/FaqAccordion";
import { CONTACT_ADDRESS_MAP_URL } from "@/lib/api";
import { CONTACT_EMAIL, CONTACT_PHONE_DISPLAY, mailtoHref, telHref } from "@/lib/contact";
import { useGoToEnquiry } from "@/lib/enquiry-nav";
import { useLanguage } from "@/hooks/useLanguage";

export default function FAQ() {
  const { t, language } = useLanguage();
  const goToEnquiry = useGoToEnquiry();

  useEffect(() => {
    document.title = `${t("faq.title")} · LEONIDIONHOUSES`;
  }, [language, t]);

  return (
    <Layout>
      {/* Header band */}
      <section className="relative isolate overflow-hidden bg-primary text-primary-foreground">
        <img
          src="/newbeach2.jpg"
          alt=""
          aria-hidden
          className="absolute inset-0 -z-10 h-full w-full object-cover opacity-25"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-primary via-primary/90 to-primary/60" />
        <div className="container-max py-14 md:py-20">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-sm font-medium">
            <MessageSquare size={16} aria-hidden /> {t("landing.faq.eyebrow")}
          </p>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight">{t("faq.title")}</h1>
          <p className="mt-4 max-w-2xl text-lg text-white/90">{t("landing.faq.subtitle")}</p>
        </div>
      </section>

      <section className="container-max section-padding">
        <div className="grid gap-10 lg:grid-cols-[1fr_22rem] lg:gap-12 items-start">
          <FaqAccordion defaultOpen="faq.q1" />

          {/* Still have questions */}
          <aside className="lg:sticky lg:top-24 rounded-3xl border border-border bg-card p-6 shadow-lg">
            <h2 className="text-xl font-bold text-foreground">{t("faq.contactTitle")}</h2>
            <p className="mt-2 text-muted-foreground">{t("landing.faq.asideText")}</p>
            <div className="mt-6 space-y-3">
              <a href={telHref} className="btn-primary w-full gap-2 min-h-12">
                <Phone size={18} aria-hidden /> {CONTACT_PHONE_DISPLAY}
              </a>
              <a href={mailtoHref(t("enquiry.mailSubject"))} className="btn-secondary w-full gap-2 min-h-12 px-3">
                <Mail size={18} aria-hidden /> <span className="truncate">{CONTACT_EMAIL}</span>
              </a>
              <button type="button" onClick={goToEnquiry} className="w-full min-h-12 rounded-lg font-semibold text-primary hover:bg-primary/5 transition-colors">
                {t("cta.requestLong")} →
              </button>
            </div>
            <a
              href={CONTACT_ADDRESS_MAP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 flex items-start gap-2 border-t border-border pt-5 text-sm text-muted-foreground hover:text-primary transition-colors"
            >
              <MapPin size={18} className="mt-0.5 shrink-0" aria-hidden />
              {t("footer.address")}
            </a>
          </aside>
        </div>
      </section>
    </Layout>
  );
}
