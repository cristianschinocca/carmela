import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Clock3,
  Coffee,
  Instagram,
  Leaf,
  LogOut,
  MapPin,
  Plus,
  Search,
  Utensils,
} from "lucide-react";
import type { Product } from "../../data";
import { money, photos } from "../../data";
import {
  AnimatedImage,
  fadeUp,
  pageVariants,
  press,
  staggerContainer,
  subtleHover,
} from "../../motion";

type PublicMenuProps = {
  products: Product[];
  categories: string[];
  business: { name: string; address: string; hours: string; instagram: string };
  onBack: () => void;
  onSelect: (product: Product) => void;
};

export function PublicMenu({
  products,
  categories,
  business,
  onBack,
  onSelect,
}: PublicMenuProps) {
  const [category, setCategory] = useState("Todos");
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () =>
      products.filter(
        (product) =>
          product.available &&
          product.onlineVisible !== false &&
          (category === "Todos" || product.category === category) &&
          product.name.toLowerCase().includes(query.toLowerCase()),
      ),
    [products, category, query],
  );

  return (
    <motion.div
      key="public-menu"
      className="public-menu"
      variants={pageVariants}
      initial="initial"
      animate="animate"
      exit="exit"
    >
      <header className="public-top">
        <button className="brand" onClick={onBack}>
          <span className="brand-mark">
            <Coffee size={23} />
          </span>
          {business.name}<span className="brand-dot">.</span>
        </button>
        <span>CAFÉ DE ESPECIALIDAD</span>
        <button
          className="icon-btn"
          aria-label="Volver a gestión"
          onClick={onBack}
        >
          <LogOut size={19} />
        </button>
      </header>

      <section
        className="menu-hero"
        style={{
          backgroundImage: `linear-gradient(90deg,rgba(22,33,23,.8),rgba(22,33,23,.12)),url(${photos.shop})`,
        }}
      >
        <div>
          <span className="eyebrow">BUEN CAFÉ. BUENOS MOMENTOS.</span>
          <h1>Tu pausa favorita.</h1>
          <p>Café con origen, cosas ricas y un lugar para quedarte.</p>

        </div>
      </section>

      <main className="menu-body">
        <div className="menu-intro">
          <div>
            <span className="eyebrow">HECHO CON TIEMPO Y CARIÑO</span>
            <h2>¿Qué te tienta hoy?</h2>
          </div>
          <span className="table-label">
            <Utensils size={17} /> Disfrutá a tu ritmo
          </span>
        </div>

        <div className="menu-toolbar">
          <motion.div className="categories" layout>
            {["Todos", ...categories].map((item) => (
              <motion.button
                whileTap={press}
                key={item}
                className={category === item ? "selected" : ""}
                onClick={() => setCategory(item)}
              >
                {item === "Café" && <Coffee size={15} />} {item}
              </motion.button>
            ))}
          </motion.div>
          <label className="search">
            <Search size={17} />
            <input
              placeholder="Buscar algo rico…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>

        <motion.div
          className="public-products"
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          key={`${category}-${query}`}
        >
          {filtered.map((product) => (
            <motion.button
              layout
              variants={fadeUp}
              whileHover={subtleHover}
              whileTap={press}
              className="product"
              key={product.id}
              onClick={() => onSelect(product)}
            >
              <div className="product-image">
                <AnimatedImage src={product.image} alt={product.name} />
                <motion.span
                  className="add-product"
                  whileHover={{ scale: 1.06 }}
                >
                  <Plus size={17} />
                </motion.span>
              </div>
              <div className="product-info">
                <small>{product.category}</small>
                <h3>{product.name}</h3>
                <p>{product.description}</p>
                <strong>{money(product.price)}</strong>
              </div>
            </motion.button>
          ))}
        </motion.div>

        <AnimatePresence>
          {!filtered.length && (
            <motion.div
              className="empty"
              variants={fadeUp}
              initial="hidden"
              animate="visible"
              exit="exit"
            >
              No encontramos ese producto. Probá con otro nombre.
            </motion.div>
          )}
        </AnimatePresence>

        <div className="public-note">
          <Leaf size={22} />
          <div>
            <strong>¿Tenés alguna preferencia o alergia?</strong>
            <p>
              Consultanos por ingredientes y opciones disponibles antes de
              pedir.
            </p>
          </div>
        </div>

        {(business.address || business.hours) && <section className="menu-business-info">
          {business.address && <div className="business-map">
            <iframe title={`Mapa de ${business.name}`} src={`https://maps.google.com/maps?q=${encodeURIComponent(business.address)}&z=16&output=embed`} loading="lazy" referrerPolicy="no-referrer" tabIndex={-1} />
            <a className="business-map-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}`} target="_blank" rel="noopener noreferrer">
              <span className="map-pin"><MapPin size={20}/></span><span className="map-address"><small>DÓNDE ESTAMOS</small><strong>{business.address}</strong></span>
            </a>
          </div>}
          {business.hours && <div className="business-hours"><span className="round-icon"><Clock3 size={20}/></span><div><span className="eyebrow">HORARIOS</span><h3>Te esperamos</h3><p>{business.hours}</p></div></div>}
        </section>}
        <footer className="public-footer">
          <div className="footer-brand-block"><span className="brand">{business.name}.</span></div>
          {business.address && <a className="footer-location" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.address)}`} target="_blank" rel="noopener noreferrer"><MapPin size={16}/><strong>{business.address}</strong></a>}
          {business.instagram && <div className="footer-socials"><a className="footer-social-link instagram-link" href={`https://www.instagram.com/${encodeURIComponent(business.instagram)}/`} target="_blank" rel="noopener noreferrer" aria-label={`Instagram de ${business.name}`}><Instagram size={19}/></a></div>}
        </footer>
      </main>
    </motion.div>
  );
}
