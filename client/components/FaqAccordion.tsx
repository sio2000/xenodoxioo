import { Plus } from "lucide-react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { useLanguage } from "@/hooks/useLanguage";
import { cn } from "@/lib/utils";

/** All FAQ keys shown on the site, in display order. */
export const FAQ_KEYS = ["faq.q1", "faq.q2", "faq.q6", "faq.q8", "faq.q7", "faq.q5", "faq.q4"] as const;

/** Numbered FAQ cards; one open at a time, keyboard accessible (Radix). */
export default function FaqAccordion({
  keys = FAQ_KEYS,
  defaultOpen,
  className,
}: {
  keys?: readonly string[];
  defaultOpen?: string;
  className?: string;
}) {
  const { t } = useLanguage();
  return (
    <AccordionPrimitive.Root
      type="single"
      collapsible
      defaultValue={defaultOpen}
      className={cn("space-y-3", className)}
    >
      {keys.map((k, i) => (
        <AccordionPrimitive.Item
          key={k}
          value={k}
          className="group rounded-2xl border border-border bg-card shadow-sm transition-colors data-[state=open]:border-primary/40 data-[state=open]:shadow-md"
        >
          <AccordionPrimitive.Header>
            <AccordionPrimitive.Trigger className="flex w-full items-center gap-4 rounded-2xl px-5 py-4 md:px-6 md:py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary group-data-[state=open]:bg-primary group-data-[state=open]:text-primary-foreground transition-colors">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="flex-1 text-base md:text-lg font-semibold text-foreground">{t(`${k}.question`)}</span>
              <Plus
                size={22}
                aria-hidden
                className="shrink-0 text-primary transition-transform duration-200 group-data-[state=open]:rotate-45"
              />
            </AccordionPrimitive.Trigger>
          </AccordionPrimitive.Header>
          <AccordionPrimitive.Content className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
            <p className="px-5 pb-5 md:px-6 md:pb-6 pl-[4.25rem] md:pl-[4.75rem] text-muted-foreground leading-relaxed">
              {t(`${k}.answer`)}
            </p>
          </AccordionPrimitive.Content>
        </AccordionPrimitive.Item>
      ))}
    </AccordionPrimitive.Root>
  );
}
