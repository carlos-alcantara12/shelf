import StarRating from "@/features/catalog/StarRating";

const format = (value) => value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/**
 * Nota em quartos de estrela (0,25 a 5). As estrelas são o desenho; quem responde ao mouse, ao toque e às
 * setas do teclado é um controle deslizante por cima delas. Zero = sem nota.
 */
export default function RatingInput({ value, onChange, label = "Sua nota" }) {
  const current = Number(value) || 0;
  return (
    <div className="rating-input">
      <span className="rating-input__stars">
        <StarRating value={current} label="" />
        <input
          type="range"
          min={0}
          max={5}
          step={0.25}
          value={current}
          aria-label={label}
          aria-valuetext={current ? `${format(current)} de 5 estrelas` : "Sem nota"}
          onChange={(event) => onChange(Number(event.target.value) || null)}
        />
      </span>
      <output className="rating-input__value">{current ? format(current) : "Sem nota"}</output>
    </div>
  );
}
