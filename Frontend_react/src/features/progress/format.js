/** Formatos de número e tempo usados nos gráficos e nas metas do progresso. */

const number = (value) => Number(value).toLocaleString("pt-BR");

export const durationText = (minutes) => (minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`);

export const formatMetric = (metric, value) => (metric === "minutes" ? durationText(value) : number(value));
