/** Formatos de número e tempo usados nos gráficos e nas metas do progresso. */

const number = (value) => Number(value).toLocaleString("pt-BR");

export const durationText = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`);

export const formatMetric = (metric, value) => (metric === "minutes" ? durationText(value) : number(value));

/** Duração de uma sessão: "45 s", "12 min", "1 h 05 min". */
export function sessionTime(seconds) {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}
