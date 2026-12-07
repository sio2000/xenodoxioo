import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LanguageProvider } from "@/hooks/useLanguage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import ScrollToTop from "@/components/ScrollToTop";
import AnalyticsTracker from "@/components/AnalyticsTracker";
import Index from "./pages/Index";
import Properties from "./pages/Properties";
import PropertyDetail from "./pages/PropertyDetail";
import Admin from "./pages/Admin";
import AdminLogin from "./pages/AdminLogin";
import ProgrammerLogin from "./pages/ProgrammerLogin";
import Programmer from "./pages/Programmer";
import AboutPage from "./pages/AboutPage";
import FAQ from "./pages/FAQ";
import LegalDetails from "./pages/LegalDetails";
import Contact from "./pages/Contact";
import NotFound from "./pages/NotFound";
import InquiryConversation from "./pages/InquiryConversation";
import Stats from "./pages/Stats";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider delayDuration={200}>
      <LanguageProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <ScrollToTop />
          <AnalyticsTracker />
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/properties" element={<Properties />} />
            <Route path="/properties/:id" element={<PropertyDetail />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/programmer/login" element={<ProgrammerLogin />} />
            <Route path="/programmer" element={<Programmer />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/legal" element={<LegalDetails />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/inquiry/:id" element={<InquiryConversation />} />
            <Route path="/stats" element={<Stats />} />
            {/* Online booking was retired: old booking/account links lead to the enquiry form */}
            {["/checkout", "/login", "/register", "/dashboard", "/booking/:id", "/cancel-booking"].map((p) => (
              <Route key={p} path={p} element={<Navigate to="/contact#enquire" replace />} />
            ))}
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </LanguageProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
