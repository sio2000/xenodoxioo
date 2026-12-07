import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Compass, Search, Waves, X } from "lucide-react";
import { useLanguage } from "@/hooks/useLanguage";

function BeachLightbox({ images, initialIndex, onClose }: { images: string[]; initialIndex: number; onClose: () => void }) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  const goNext = useCallback(() => {
    setCurrentIndex((i) => (i + 1) % images.length);
  }, [images.length]);

  const goPrev = useCallback(() => {
    setCurrentIndex((i) => (i - 1 + images.length) % images.length);
  }, [images.length]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") goNext();
      if (e.key === "ArrowLeft") goPrev();
    };
    window.addEventListener("keydown", handleKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = "";
    };
  }, [onClose, goNext, goPrev]);

  return (
    <div className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center" onClick={onClose}>
      <button
        onClick={onClose}
        className="absolute top-4 right-4 z-10 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
      >
        <X size={24} />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); goPrev(); }}
        className="absolute left-2 sm:left-6 z-10 p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
      >
        <ChevronLeft size={28} />
      </button>
      <button
        onClick={(e) => { e.stopPropagation(); goNext(); }}
        className="absolute right-2 sm:right-6 z-10 p-2 sm:p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
      >
        <ChevronRight size={28} />
      </button>
      <img
        src={images[currentIndex]}
        alt=""
        className="max-h-[90vh] max-w-[95vw] object-contain rounded-lg select-none"
        onClick={(e) => e.stopPropagation()}
        draggable={false}
      />
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex gap-2">
        {images.map((_, i) => (
          <button
            key={i}
            onClick={(e) => { e.stopPropagation(); setCurrentIndex(i); }}
            className={`w-2.5 h-2.5 rounded-full transition-colors ${i === currentIndex ? "bg-white" : "bg-white/40"}`}
          />
        ))}
      </div>
    </div>
  );
}

export default function PrivateBeachesSection() {
  const { t } = useLanguage();
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);

  const bigBeachImages = ["/newbeach.jpg", "/newbeach2.jpg", "/newbeach3.jpg", "/bigbeach3.jpg", "/bigbeach4.jpg"];
  const smallBeachImages = ["/smallbeach1.jpg", "/smallbeach2.jpg", "/smallbeach3.jpg", "/smallbeach4.jpg"];

  const openLightbox = (images: string[], index: number) => {
    setLightbox({ images, index });
  };

  return (
    <>
      <section className="section-padding bg-background">
        <div className="container-max">
          <div className="text-center mb-12">
            <span className="inline-block px-4 py-1.5 bg-primary/10 text-primary rounded-full text-sm font-medium mb-4">
              {t("home.beaches.badge")}
            </span>
            <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-4">
              {t("home.beaches.title")}
            </h2>
            <p className="text-muted-foreground text-lg max-w-2xl mx-auto">
              {t("home.beaches.subtitle")}
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-8 lg:gap-12">
            {/* Big Beach */}
            <div className="group">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <Waves size={20} className="text-primary" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-foreground">{t("home.beaches.bigBeach.title")}</h3>
                  <p className="text-sm text-muted-foreground">{t("home.beaches.bigBeach.subtitle")}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {bigBeachImages.map((img, i) => (
                  <div
                    key={i}
                    className={`relative overflow-hidden rounded-xl cursor-pointer group/img ${i === 0 ? "col-span-2 aspect-[16/9]" : "aspect-[4/3]"}`}
                    onClick={() => openLightbox(bigBeachImages, i)}
                  >
                    <img
                      src={img}
                      alt={`${t("home.beaches.bigBeach.title")} ${i + 1}`}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover/img:scale-110"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-colors duration-300 flex items-center justify-center">
                      <Search size={24} className="text-white opacity-0 group-hover/img:opacity-100 transition-opacity duration-300" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Small Beach */}
            <div className="group">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <Compass size={20} className="text-primary" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-foreground">{t("home.beaches.smallBeach.title")}</h3>
                  <p className="text-sm text-muted-foreground">{t("home.beaches.smallBeach.subtitle")}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {smallBeachImages.map((img, i) => (
                  <div
                    key={i}
                    className={`relative overflow-hidden rounded-xl cursor-pointer group/img ${i === 0 ? "col-span-2 aspect-[16/9]" : "aspect-[4/3]"}`}
                    onClick={() => openLightbox(smallBeachImages, i)}
                  >
                    <img
                      src={img}
                      alt={`${t("home.beaches.smallBeach.title")} ${i + 1}`}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover/img:scale-110"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-colors duration-300 flex items-center justify-center">
                      <Search size={24} className="text-white opacity-0 group-hover/img:opacity-100 transition-opacity duration-300" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {lightbox && (
        <BeachLightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      )}
    </>
  );
}

