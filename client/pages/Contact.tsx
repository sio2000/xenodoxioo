import { motion } from "framer-motion";
import { MapPin, Phone, Mail, MessageCircle } from "lucide-react";
import { useLanguage } from "@/hooks/useLanguage";
import Layout from "@/components/Layout";
import EnquiryForm from "@/components/EnquiryForm";
import { CONTACT_ADDRESS_MAP_URL } from "@/lib/api";
import { CONTACT_EMAIL, CONTACT_PHONE_DISPLAY, mailtoHref, telHref } from "@/lib/contact";
import { ENQUIRY_ANCHOR, useGoToEnquiry } from "@/lib/enquiry-nav";

export default function Contact() {
  const { t } = useLanguage();
  const goToEnquiry = useGoToEnquiry();
  return (
    <Layout>
      <div className="min-h-screen bg-[#fafaf9]">
        {/* Hero — full-bleed image with centered content */}
        <section className="relative h-[65vh] min-h-[420px] overflow-hidden">
          <img
            src="/642374359_2137655057550831_3099572580475220602_n.jpg"
            alt="Contact Leonidion Houses"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/40" />
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="container-max w-full">
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.2 }}
                className="max-w-2xl mx-auto text-center"
              >
                <h1 className="luxury-heading text-4xl md:text-5xl lg:text-6xl text-white tracking-tight">
                  {t("nav.contact")}
                </h1>
                <p className="mt-4 text-lg md:text-xl text-white/90 font-light leading-relaxed">
                  {t("landing.contact.subtitle")}
                </p>
                <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
                  <a href={telHref} className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-6 py-3.5 font-bold text-slate-900 hover:bg-accent/90 transition-colors min-h-12">
                    <Phone size={18} aria-hidden /> {CONTACT_PHONE_DISPLAY}
                  </a>
                  <a href={mailtoHref(t("enquiry.mailSubject"))} className="inline-flex items-center justify-center gap-2 rounded-lg border-2 border-white/80 px-6 py-3.5 font-semibold text-white hover:bg-white/10 transition-colors min-h-12">
                    <Mail size={18} aria-hidden /> {CONTACT_EMAIL}
                  </a>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Main content — form + info */}
        <section id={ENQUIRY_ANCHOR} className="scroll-mt-20 pt-12 md:pt-16 pb-20 md:pb-32">
          <div className="container-max">
            <div className="grid lg:grid-cols-5 gap-12 lg:gap-16">
              {/* Form */}
              <div className="lg:col-span-3">
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.2 }}
                  className="bg-white rounded-xl border border-border/60 shadow-luxury p-5 sm:p-8 md:p-10"
                >
                  <h2 className="luxury-heading text-2xl md:text-3xl text-foreground">
                    {t("landing.enquiry.formTitle")}
                  </h2>
                  <p className="mt-2 mb-6 text-muted-foreground">{t("landing.enquiry.formSubtitle")}</p>
                  <EnquiryForm idPrefix="contact-enq" />
                </motion.div>
              </div>

              {/* Contact info + map */}
              <div className="lg:col-span-2 space-y-8">
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.3 }}
                  className="space-y-6"
                >
                  <h3 className="luxury-heading text-xl text-foreground">{t("contact.info.title")}</h3>
                  <div className="space-y-4">
                    <a
                      href={CONTACT_ADDRESS_MAP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex gap-4 group"
                    >
                      <MapPin className="w-5 h-5 text-primary/80 shrink-0 mt-0.5" strokeWidth={1.25} />
                      <p className="text-sm text-muted-foreground group-hover:text-primary transition-colors">
                        {t("contact.info.address")}
                      </p>
                    </a>
                    <a href={telHref} className="flex gap-4 group">
                      <Phone className="w-5 h-5 text-primary/80 shrink-0 mt-0.5" strokeWidth={1.25} />
                      <span className="text-foreground group-hover:text-primary transition-colors">
                        {t("contact.info.phone")}
                      </span>
                    </a>
                    <a href={mailtoHref(t("enquiry.mailSubject"))} className="flex gap-4 group">
                      <Mail className="w-5 h-5 text-primary/80 shrink-0 mt-0.5" strokeWidth={1.25} />
                      <span className="text-foreground group-hover:text-primary transition-colors">
                        {t("contact.info.email")}
                      </span>
                    </a>
                  </div>
                </motion.div>

                {/* Response reassurance */}
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.4 }}
                  className="p-6 rounded-lg bg-primary/5 border border-primary/10"
                >
                  <div className="flex gap-4">
                    <MessageCircle className="w-6 h-6 text-primary shrink-0" strokeWidth={1.25} />
                    <div>
                      <h4 className="font-medium text-foreground">{t("contact.response.title")}</h4>
                      <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                        {t("contact.response.desc")}
                      </p>
                    </div>
                  </div>
                </motion.div>

                {/* Map */}
                <motion.div
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.5 }}
                  className="aspect-[4/3] rounded-lg overflow-hidden border border-border/60"
                >
                  <iframe
                    title="Leonidion location"
                    src="https://www.openstreetmap.org/export/embed.html?bbox=22.865%2C37.207%2C22.906%2C37.247&layer=mapnik&marker=37.22692%2C22.88575"
                    className="w-full h-full"
                    allowFullScreen
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </motion.div>
              </div>
            </div>
          </div>
        </section>

        {/* Action Section */}
        <section className="relative py-16 md:py-24 overflow-hidden">
          <img
            src="https://images.unsplash.com/photo-1582719508461-905c673771fd?w=1920&q=85"
            alt="Leonidion sea view"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/50" />
          <div className="relative container-max">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="text-center max-w-3xl mx-auto"
            >
              <h2 className="luxury-heading text-3xl md:text-4xl text-white">
                {t("contact.banner.title")}
              </h2>
              <p className="mt-4 text-lg text-white/90 leading-relaxed">
                {t("contact.banner.body")}
              </p>
              <div className="mt-10 flex flex-col sm:flex-row gap-4 justify-center">
                <button
                  type="button"
                  onClick={goToEnquiry}
                  className="luxury-btn-primary"
                >
                  {t("cta.requestLong")}
                </button>
                <a
                  href={telHref}
                  className="inline-flex items-center justify-center border border-white/20 px-8 py-3.5 font-medium text-white rounded-md hover:bg-white/10 transition-colors"
                >
                  {t("contact.banner.callNow")}
                </a>
              </div>
            </motion.div>
          </div>
        </section>
      </div>
    </Layout>
  );
}
