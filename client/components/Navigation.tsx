import { Link, NavLink } from "react-router-dom";
import { Menu, Phone, X } from "lucide-react";
import { useState } from "react";
import { useLanguage } from "@/hooks/useLanguage";
import LanguageSwitcher from "./LanguageSwitcher";
import { CONTACT_PHONE_DISPLAY, telHref } from "@/lib/contact";
import { useGoToEnquiry } from "@/lib/enquiry-nav";
import { cn } from "@/lib/utils";

export default function Navigation() {
  const [isOpen, setIsOpen] = useState(false);
  const { t } = useLanguage();
  const goToEnquiry = useGoToEnquiry();

  const links = [
    { to: "/properties", label: t("nav.properties") },
    { to: "/about", label: t("nav.about") },
    { to: "/faq", label: t("nav.faq") },
    { to: "/contact", label: t("nav.contact") },
  ];

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    cn(
      "font-medium transition-colors hover:text-primary",
      isActive ? "text-primary" : "text-foreground",
    );

  return (
    <nav className="sticky top-0 z-50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 border-b border-border">
      <div className="container-max">
        <div className="flex items-center justify-between h-16 gap-4">
          <Link to="/" className="flex items-center flex-shrink-0 font-cavolini" aria-label="leonidionhouses">
            <span className="text-lg sm:text-xl font-bold text-primary lowercase">
              leonidion<span className="text-accent">houses</span>
            </span>
          </Link>

          <div className="hidden lg:flex items-center gap-7">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} className={linkCls}>
                {l.label}
              </NavLink>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-3">
            <LanguageSwitcher />
            <a
              href={telHref}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 font-semibold text-primary hover:bg-primary/5 transition-colors"
            >
              <Phone size={18} aria-hidden />
              <span className="hidden xl:inline">{CONTACT_PHONE_DISPLAY}</span>
              <span className="xl:hidden">{t("cta.call")}</span>
            </a>
            <button type="button" onClick={goToEnquiry} className="btn-primary px-5 py-2.5">
              {t("cta.requestShort")}
            </button>
          </div>

          <div className="lg:hidden flex items-center gap-2">
            <div className="md:hidden">
              <LanguageSwitcher />
            </div>
            <button
              type="button"
              onClick={() => setIsOpen((o) => !o)}
              aria-label={isOpen ? t("nav.closeMenu") : t("nav.openMenu")}
              aria-expanded={isOpen}
              className="p-2.5 min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg hover:bg-muted/50"
            >
              {isOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {isOpen && (
          <div className="lg:hidden pb-4 border-t border-border">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                onClick={() => setIsOpen(false)}
                className={({ isActive }) => cn("block py-3 text-base", linkCls({ isActive }))}
              >
                {l.label}
              </NavLink>
            ))}
            <div className="md:hidden grid grid-cols-2 gap-2 pt-4 border-t border-border mt-2">
              <a href={telHref} className="btn-secondary gap-2 px-3">
                <Phone size={18} aria-hidden />
                {t("cta.call")}
              </a>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  goToEnquiry();
                }}
                className="btn-primary px-3"
              >
                {t("cta.requestShort")}
              </button>
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}
