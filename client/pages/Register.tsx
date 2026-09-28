import Layout from "@/components/Layout";
import { apiUrl } from "@/lib/api";
import { Link, useNavigate } from "react-router-dom";
import { Mail, Lock, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/hooks/useLanguage";

export default function Register() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Anti-bot: signed token from the server + hidden honeypot field (see server/lib/register-guard.ts)
  const formToken = useRef<{ token: string; at: number } | null>(null);
  const honeypotRef = useRef<HTMLInputElement>(null);

  const fetchFormToken = async () => {
    try {
      const res = await fetch(apiUrl("/api/auth/register-challenge"), { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      formToken.current = res.ok && json?.data?.token ? { token: json.data.token, at: Date.now() } : null;
    } catch {
      formToken.current = null;
    }
  };

  useEffect(() => {
    fetchFormToken();
  }, []);

  /** The server rejects tokens younger than 3s; wait out any remainder (humans never notice). */
  const waitForMinFillTime = async () => {
    const at = formToken.current?.at;
    if (at === undefined) return;
    const remaining = 3500 - (Date.now() - at);
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (formData.password !== formData.confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }

    setIsLoading(true);
    try {
      console.log("🔍 [AUTH] Registering user...", { email: formData.email });
      const submit = async () => {
        if (!formToken.current) await fetchFormToken();
        await waitForMinFillTime();
        const response = await fetch(apiUrl("/api/auth/register"), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: formData.email,
            firstName: formData.firstName,
            lastName: formData.lastName,
            password: formData.password,
            formToken: formToken.current?.token ?? "",
            hp_extra: honeypotRef.current?.value ?? "",
          }),
        });
        const json = await response.json().catch(() => ({}));
        return { response, json };
      };

      let { response, json } = await submit();

      // Expired/missing form token (e.g. tab left open for a day): get a fresh one and retry once.
      if (!response.ok && typeof json?.code === "string" && json.code.startsWith("FORM_")) {
        await fetchFormToken();
        ({ response, json } = await submit());
      }

      if (!response.ok) {
        console.error("❌ [AUTH] Registration failed:", json);
        if (json?.code === "EMAIL_TOO_MANY_DOTS") setError(t("auth.gmailDots"));
        else if (typeof json?.code === "string" && json.code.startsWith("FORM_")) setError(t("auth.formRetry"));
        else setError(json.error || "Unable to create account. Please try again.");
        return;
      }

      console.log("✅ [AUTH] Registration successful, redirecting to login");
      navigate("/login");
    } catch (err) {
      console.error("❌ [AUTH] Network error during registration", err);
      setError("Network error. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Layout>
      <div className="min-h-screen flex items-center justify-center container-max py-12">
        <div className="w-full max-w-md">
          {/* Header */}
          <div className="mb-8 text-center">
                  <h1 className="text-3xl font-bold text-foreground mb-2">
                    {t("auth.createAccount")}
                  </h1>
                  <p className="text-muted-foreground">{t("auth.joinMessage")}</p>
                </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Name Fields */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                  <label className="block text-sm font-semibold text-foreground mb-2">
                  {t("checkout.firstName")}
                </label>
                <div className="relative">
                  <User
                    size={18}
                    className="absolute left-3 top-3 text-muted-foreground"
                  />
                  <input
                    type="text"
                    name="firstName"
                    value={formData.firstName}
                    onChange={handleChange}
                    required
                    className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
                    placeholder={t("auth.firstNamePlaceholder")}
                  />
                </div>
              </div>
              <div>
                  <label className="block text-sm font-semibold text-foreground mb-2">
                  {t("checkout.lastName")}
                </label>
                <div className="relative">
                  <User
                    size={18}
                    className="absolute left-3 top-3 text-muted-foreground"
                  />
                  <input
                    type="text"
                    name="lastName"
                    value={formData.lastName}
                    onChange={handleChange}
                    required
                    className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
                    placeholder={t("auth.lastNamePlaceholder")}
                  />
                </div>
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                {t("checkout.email")}
              </label>
              <div className="relative">
                <Mail
                  size={18}
                  className="absolute left-3 top-3 text-muted-foreground"
                />
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  required
                  className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
                  placeholder={t("auth.emailPlaceholder")}
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                {t("auth.password")}
              </label>
              <div className="relative">
                <Lock
                  size={18}
                  className="absolute left-3 top-3 text-muted-foreground"
                />
                <input
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
                  placeholder={t("auth.passwordPlaceholder")}
                />
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block text-sm font-semibold text-foreground mb-2">
                {t("auth.confirmPassword")}
              </label>
              <div className="relative">
                <Lock
                  size={18}
                  className="absolute left-3 top-3 text-muted-foreground"
                />
                <input
                  type="password"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  required
                  className="w-full pl-10 pr-4 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-foreground"
                  placeholder={t("auth.passwordPlaceholder")}
                />
              </div>
            </div>

            {/* Honeypot: invisible to people, bots fill it. Leave empty. */}
            <div
              aria-hidden="true"
              className="absolute -left-[10000px] top-auto w-px h-px overflow-hidden"
            >
              <label htmlFor="hp_extra">Leave this field empty</label>
              <input
                ref={honeypotRef}
                type="text"
                id="hp_extra"
                name="hp_extra"
                tabIndex={-1}
                autoComplete="off"
                defaultValue=""
              />
            </div>

            {/* Terms */}
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" required className="mt-1 w-4 h-4" />
              <span className="text-sm text-foreground">{t("auth.agreeTerms")}</span>
            </label>

            {/* Submit */}
            <button
              type="submit"
              disabled={isLoading}
              className="btn-primary w-full justify-center mt-6 disabled:opacity-50"
            >
              {isLoading ? t("auth.creatingAccount") : t("auth.createButton")}
            </button>
          </form>

          {error && (
            <p className="mt-4 text-sm text-destructive text-center">
              {error}
            </p>
          )}

          {/* Sign In Link */}
          <p className="text-center text-sm text-muted-foreground mt-6">
            {t("auth.haveAccount")} {" "}
            <Link to="/login" className="text-primary font-semibold hover:underline">{t("auth.signIn")}</Link>
          </p>
        </div>
      </div>
    </Layout>
  );
}
