import "./shelf-logo.css";

/**
 * Marca do Shelf: três lombadas sobre a prateleira num bloco escuro, e o nome em serifa ao lado.
 * `size` controla a altura do bloco; o nome acompanha.
 */
export default function ShelfLogo({ size = 40, showName = true, className = "" }) {
  return (
    <span className={`shelf-logo ${className}`} style={{ "--logo-size": `${size}px` }}>
      <span className="shelf-logo__mark" aria-hidden="true">
        <svg viewBox="0 0 240 200" focusable="false">
          <rect x="63" y="34" width="37" height="120" rx="6" />
          <rect x="105" y="23" width="42" height="131" rx="6" />
          <rect x="155" y="35" width="38" height="123" rx="6" transform="rotate(-17 174 96.5)" />
          <rect x="34" y="165" width="172" height="11" rx="1" />
        </svg>
      </span>
      {showName && <span className="shelf-logo__name">Shelf</span>}
    </span>
  );
}
