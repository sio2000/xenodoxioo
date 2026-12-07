import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Mail, MailCheck, Pencil, Phone, Send } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { useLanguage } from "@/hooks/useLanguage";
import { sortByRoomOrder, getUnitDisplayTitleKey } from "@/lib/room-display-order";
import { CONTACT_EMAIL, CONTACT_PHONE_DISPLAY, mailtoHref, telHref } from "@/lib/contact";
import { cn } from "@/lib/utils";

export type EnquiryHouse = { id: string; name: string };

type Props = {
  /** Preselected house (property id). */
  propertyId?: string;
  /** Houses to choose from; fetched from /api/properties when omitted. */
  houses?: EnquiryHouse[];
  /** Dates picked elsewhere (e.g. availability calendar), as YYYY-MM-DD. */
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  maxGuests?: number;
  /** Hide the house selector (detail page: house is fixed). */
  lockHouse?: boolean;
  className?: string;
  idPrefix?: string;
};

type Errors = Partial<Record<"name" | "phone" | "dates", string>>;

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** YYYY-MM-DD → DD/MM/YYYY for the email text. */
const prettyDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

// mailto URLs get cut by some mail apps past ~2000 chars; keep the free text well under that.
const MAX_MESSAGE = 1200;

/**
 * Short enquiry form. "Send" opens the visitor's own email app with a ready-made message to
 * the owners (nothing is stored on the server); the visitor only has to press Send there.
 */
export default function EnquiryForm({
  propertyId = "",
  houses: housesProp,
  checkIn = "",
  checkOut = "",
  guests: guestsProp,
  maxGuests = 10,
  lockHouse = false,
  className,
  idPrefix,
}: Props) {
  const { t } = useLanguage();
  const autoId = useId();
  const pid = idPrefix ?? `enq${autoId.replace(/:/g, "")}`;
  const [houses, setHouses] = useState<EnquiryHouse[]>(housesProp ?? []);
  const [form, setForm] = useState({
    propertyId,
    checkIn,
    checkOut,
    guests: guestsProp ?? 2,
    name: "",
    phone: "",
    message: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (housesProp) {
      setHouses(housesProp);
      return;
    }
    let cancelled = false;
    fetch(apiUrl("/api/properties"))
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const list = ((json.data ?? []) as Array<{ id: string; name: string }>).map((p) => ({ id: p.id, name: p.name }));
        setHouses(sortByRoomOrder(list));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [housesProp]);

  // Follow values chosen outside the form (calendar on the house page, "ask" buttons on cards).
  useEffect(() => setForm((f) => ({ ...f, propertyId })), [propertyId]);
  useEffect(() => setForm((f) => ({ ...f, checkIn, checkOut })), [checkIn, checkOut]);
  useEffect(() => {
    if (guestsProp != null) setForm((f) => ({ ...f, guests: guestsProp }));
  }, [guestsProp]);

  const houseLabel = (h: EnquiryHouse) => {
    const k = getUnitDisplayTitleKey(h.name);
    return k ? t(k) : h.name;
  };
  const selectedHouse = houses.find((h) => h.id === form.propertyId);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (k === "name" || k === "phone") setErrors((e) => ({ ...e, [k]: undefined }));
    if (k === "checkIn" || k === "checkOut") setErrors((e) => ({ ...e, dates: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (form.name.trim().length < 2) e.name = t("enquiry.err.name");
    if (form.phone.trim() && form.phone.replace(/[^\d]/g, "").length < 7) e.phone = t("enquiry.err.phone");
    if ((form.checkIn && !form.checkOut) || (!form.checkIn && form.checkOut)) e.dates = t("enquiry.err.datesBoth");
    else if (form.checkIn && form.checkOut && form.checkOut <= form.checkIn) e.dates = t("enquiry.err.datesOrder");
    return e;
  };

  const subject = `${t("enquiry.mailSubject")}${selectedHouse ? ` – ${houseLabel(selectedHouse)}` : ""}`;
  const body = [
    t("enquiry.mailGreeting"),
    "",
    form.message.trim().slice(0, MAX_MESSAGE) || t("enquiry.defaultMessage"),
    "",
    `${t("enquiry.house")}: ${selectedHouse ? houseLabel(selectedHouse) : t("enquiry.houseUndecided")}`,
    `${t("enquiry.checkIn")}: ${form.checkIn ? prettyDate(form.checkIn) : t("enquiry.datesFlexible")}`,
    `${t("enquiry.checkOut")}: ${form.checkOut ? prettyDate(form.checkOut) : t("enquiry.datesFlexible")}`,
    `${t("enquiry.guests")}: ${form.guests}`,
    `${t("enquiry.name")}: ${form.name.trim()}`,
    ...(form.phone.trim() ? [`${t("enquiry.phone")}: ${form.phone.trim()}`] : []),
  ].join("\n");
  const href = mailtoHref(subject, body);

  const openMail = () => {
    window.location.href = href;
  };

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      const id = first === "dates" ? `${pid}-checkin` : `${pid}-${first}`;
      formRef.current?.querySelector<HTMLElement>(`#${id}`)?.focus();
      return;
    }
    openMail();
    setOpened(true);
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(`${CONTACT_EMAIL}\n${subject}\n\n${body}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard blocked: the text stays visible below */
    }
  };

  if (opened) {
    return (
      <div role="status" aria-live="polite" className={cn("rounded-2xl border border-emerald-200 bg-emerald-50 p-5 md:p-7", className)}>
        <div className="flex items-start gap-3">
          <MailCheck size={32} className="shrink-0 text-emerald-600" aria-hidden />
          <div>
            <h3 className="text-xl font-bold text-emerald-900">{t("enquiry.openedTitle")}</h3>
            <p className="mt-1 text-emerald-800">{t("enquiry.openedDesc")}</p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-emerald-200 bg-white p-4 text-sm">
          <p className="text-muted-foreground">
            {t("enquiry.openedTo")} <strong className="text-foreground">{CONTACT_EMAIL}</strong>
          </p>
          <p className="mt-1 font-semibold text-foreground">{subject}</p>
          <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-foreground/90">{body}</pre>
        </div>

        <p className="mt-4 text-sm text-emerald-900">{t("enquiry.openedNotOpened")}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={openMail} className="btn-primary min-h-11 gap-2 px-3 text-sm">
            <Mail size={16} aria-hidden /> {t("enquiry.openAgain")}
          </button>
          <button type="button" onClick={copyText} className="btn-secondary min-h-11 gap-2 bg-white px-3 text-sm">
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            {copied ? t("enquiry.copied") : t("enquiry.copy")}
          </button>
          <button type="button" onClick={() => setOpened(false)} className="btn-secondary min-h-11 gap-2 bg-white px-3 text-sm">
            <Pencil size={16} aria-hidden /> {t("enquiry.edit")}
          </button>
        </div>
        <a href={telHref} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-emerald-900 underline-offset-4 hover:underline">
          <Phone size={16} aria-hidden /> {t("enquiry.successCall")} {CONTACT_PHONE_DISPLAY}
        </a>
      </div>
    );
  }

  const inputCls =
    "w-full min-h-12 px-4 py-3 text-base border border-border rounded-lg bg-background text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary aria-[invalid=true]:border-destructive";
  const labelCls = "block text-sm font-semibold text-foreground mb-1.5";
  const errCls = "mt-1.5 text-sm font-medium text-destructive";

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className={cn("space-y-4", className)}>
      {!lockHouse && (
        <div>
          <label htmlFor={`${pid}-house`} className={labelCls}>
            {t("enquiry.house")}
          </label>
          <select
            id={`${pid}-house`}
            value={form.propertyId}
            onChange={(e) => set("propertyId", e.target.value)}
            className={inputCls}
          >
            <option value="">{t("enquiry.houseUndecided")}</option>
            {houses.map((h) => (
              <option key={h.id} value={h.id}>
                {houseLabel(h)}
              </option>
            ))}
          </select>
        </div>
      )}

      <fieldset>
        <legend className="sr-only">{t("enquiry.dates")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${pid}-checkin`} className={labelCls}>
              {t("enquiry.checkIn")}
            </label>
            <input
              id={`${pid}-checkin`}
              type="date"
              min={todayKey()}
              value={form.checkIn}
              onChange={(e) => set("checkIn", e.target.value)}
              aria-invalid={!!errors.dates}
              aria-describedby={errors.dates ? `${pid}-dates-err` : `${pid}-dates-help`}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor={`${pid}-checkout`} className={labelCls}>
              {t("enquiry.checkOut")}
            </label>
            <input
              id={`${pid}-checkout`}
              type="date"
              min={form.checkIn || todayKey()}
              value={form.checkOut}
              onChange={(e) => set("checkOut", e.target.value)}
              aria-invalid={!!errors.dates}
              aria-describedby={errors.dates ? `${pid}-dates-err` : `${pid}-dates-help`}
              className={inputCls}
            />
          </div>
        </div>
        {errors.dates ? (
          <p id={`${pid}-dates-err`} role="alert" className={errCls}>
            {errors.dates}
          </p>
        ) : (
          <p id={`${pid}-dates-help`} className="mt-1.5 text-xs text-muted-foreground">
            {t("enquiry.datesHelp")}
          </p>
        )}
      </fieldset>

      <div className="grid grid-cols-[minmax(0,7rem)_1fr] gap-3">
        <div>
          <label htmlFor={`${pid}-guests`} className={labelCls}>
            {t("enquiry.guests")}
          </label>
          <select
            id={`${pid}-guests`}
            value={form.guests}
            onChange={(e) => set("guests", Number(e.target.value))}
            className={inputCls}
          >
            {Array.from({ length: Math.max(1, Math.min(maxGuests, 20)) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${pid}-name`} className={labelCls}>
            {t("enquiry.name")} <span aria-hidden className="text-destructive">*</span>
          </label>
          <input
            id={`${pid}-name`}
            type="text"
            autoComplete="name"
            required
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? `${pid}-name-err` : undefined}
            className={inputCls}
          />
          {errors.name && (
            <p id={`${pid}-name-err`} role="alert" className={errCls}>
              {errors.name}
            </p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor={`${pid}-phone`} className={labelCls}>
          {t("enquiry.phone")} <span className="font-normal text-muted-foreground">({t("enquiry.optional")})</span>
        </label>
        <input
          id={`${pid}-phone`}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={(e) => set("phone", e.target.value)}
          aria-invalid={!!errors.phone}
          aria-describedby={errors.phone ? `${pid}-phone-err` : undefined}
          className={inputCls}
        />
        {errors.phone && (
          <p id={`${pid}-phone-err`} role="alert" className={errCls}>
            {errors.phone}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={`${pid}-message`} className={labelCls}>
          {t("enquiry.message")} <span className="font-normal text-muted-foreground">({t("enquiry.optional")})</span>
        </label>
        <textarea
          id={`${pid}-message`}
          rows={3}
          maxLength={MAX_MESSAGE}
          value={form.message}
          onChange={(e) => set("message", e.target.value)}
          placeholder={t("enquiry.messagePlaceholder")}
          className={cn(inputCls, "resize-y")}
        />
      </div>

      <button type="submit" className="btn-primary w-full min-h-12 gap-2 text-base">
        <Send size={18} aria-hidden />
        {t("enquiry.submit")}
      </button>
      <p className="text-xs text-muted-foreground text-center">{t("enquiry.noPayment")}</p>

      <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("enquiry.orDirect")}
        <span className="h-px flex-1 bg-border" />
      </div>
      <a href={telHref} className="btn-secondary w-full min-h-12 gap-2 px-3 text-sm sm:text-base">
        <Phone size={18} aria-hidden />
        {t("cta.call")} {CONTACT_PHONE_DISPLAY}
      </a>
    </form>
  );
}
