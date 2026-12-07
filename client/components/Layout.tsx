import { useLocation } from "react-router-dom";
import Navigation from "./Navigation";
import Footer from "./Footer";
import MobileContactBar from "./MobileContactBar";

interface LayoutProps {
  children: React.ReactNode;
}

const STAFF_PATHS = /^\/(admin|programmer|stats)(\/|$)/;

export default function Layout({ children }: LayoutProps) {
  const { pathname } = useLocation();
  const guestPage = !STAFF_PATHS.test(pathname);
  return (
    <div className={`flex flex-col min-h-screen ${guestPage ? "pb-20 md:pb-0" : ""}`}>
      <Navigation />
      <main className="flex-1">{children}</main>
      <Footer />
      {guestPage && <MobileContactBar />}
    </div>
  );
}
