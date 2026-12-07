import { Mail, MessageSquare, Phone } from "lucide-react";
import { useLanguage } from "@/hooks/useLanguage";
import { mailtoHref, telHref } from "@/lib/contact";
import { useGoToEnquiry } from "@/lib/enquiry-nav";

/** Always-visible contact actions on phones (call / email / request). */
export default function MobileContactBar() {
  const { t } = useLanguage();
  const goToEnquiry = useGoToEnquiry();
  const item =
    "flex flex-col items-center justify-center gap-0.5 min-h-14 rounded-xl text-xs font-semibold transition-colors active:scale-[0.98]";

  return (
    <div
      className="md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/90 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="grid grid-cols-[1fr_1fr_1.4fr] gap-2 px-3 py-2">
        <a href={telHref} className={`${item} text-primary bg-primary/5 hover:bg-primary/10`}>
          <Phone size={20} aria-hidden />
          {t("cta.call")}
        </a>
        <a href={mailtoHref(t("enquiry.mailSubject"))} className={`${item} text-primary bg-primary/5 hover:bg-primary/10`}>
          <Mail size={20} aria-hidden />
          {t("cta.email")}
        </a>
        <button type="button" onClick={goToEnquiry} className={`${item} bg-primary text-primary-foreground hover:bg-primary/90`}>
          <MessageSquare size={20} aria-hidden />
          {t("cta.requestShort")}
        </button>
      </div>
    </div>
  );
}
