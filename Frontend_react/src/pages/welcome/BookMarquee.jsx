import { useEffect, useRef, useState } from "react";
import { welcomeBookCovers } from "@/data/welcomeBookCovers";
import "./book-marquee.css";

/**
 * Faixa de capas que passa sem parar, com as bordas esmaecidas. A lista vai duas vezes na trilha;
 * a trilha anda metade da própria largura e recomeça, então a emenda não aparece.
 */
export default function BookMarquee() {
  const rows = [welcomeBookCovers];
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <section ref={ref} className={`book-marquee${visible ? " is-visible" : ""}`} aria-label="Alguns livros que cabem na sua estante">
      {rows.map((books, rowIndex) => (
        <div className={`book-marquee__row${rowIndex ? " is-reverse" : ""}`} key={rowIndex}>
          <div className="book-marquee__track">
            {[0, 1].map((copy) => (
              <ul className="book-marquee__copy" key={copy} aria-hidden={copy === 1 || undefined}>
                {books.map((book) => (
                  <li key={book.title}>
                    <img src={book.image} alt={copy ? "" : book.title} loading="lazy" decoding="async" width="96" height="144" />
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
