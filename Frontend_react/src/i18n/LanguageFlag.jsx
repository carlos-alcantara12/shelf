// Bandeiras desenhadas em SVG: emojis de bandeira não aparecem no Windows (viram "BR", "US").
const FLAGS = {
  pt: (
    <>
      <rect width="24" height="16" fill="#1f9c4d" />
      <path d="M12 2.2 21.6 8 12 13.8 2.4 8Z" fill="#f6d02f" />
      <circle cx="12" cy="8" r="3.6" fill="#1d3f8f" />
      <path d="M8.6 7.3c2.3-.5 4.7-.2 6.8.9" stroke="#fff" strokeWidth=".7" fill="none" />
    </>
  ),
  en: (
    <>
      <rect width="24" height="16" fill="#fff" />
      {[0, 2, 4, 6, 8, 10, 12].map((row) => (
        <rect key={row} y={row * 1.231} width="24" height="1.231" fill="#c5283d" />
      ))}
      <rect width="10.4" height="8.62" fill="#2b3a8c" />
    </>
  ),
  es: (
    <>
      <rect width="24" height="16" fill="#c4161c" />
      <rect y="4" width="24" height="8" fill="#f8c300" />
    </>
  ),
};

export default function LanguageFlag({ lang }) {
  return (
    <svg className="lang-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
      {FLAGS[lang]}
    </svg>
  );
}
