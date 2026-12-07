import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

/** Id of the enquiry section on the home page and on each house page. */
export const ENQUIRY_ANCHOR = "enquire";

/** Scroll to this page's enquiry form, or go to the home page form when there is none. */
export function useGoToEnquiry() {
  const navigate = useNavigate();
  return useCallback(() => {
    const el = document.getElementById(ENQUIRY_ANCHOR);
    if (el) {
      // Focus first (without scrolling) so it can never interrupt the smooth scroll.
      el.querySelector<HTMLElement>("input, select")?.focus({ preventScroll: true });
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    navigate(`/#${ENQUIRY_ANCHOR}`);
  }, [navigate]);
}
