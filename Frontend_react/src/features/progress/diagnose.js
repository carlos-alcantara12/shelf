/*
 * Diagnóstico do período a partir da soma das leituras acompanhadas.
 * Cada número e cada frase saem de dados visíveis (nada de pontuação opaca):
 * - veredito: páginas somadas das leituras contra elas mesmas no mesmo trecho do período anterior;
 * - indicadores: avanço combinado, páginas no período, ritmo atual e previsão de término;
 * - contribuição de cada livro, achados (constância, pico, meta, concentração) e recomendações práticas.
 */

const WEEKDAYS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const WEEKDAY_BY_LABEL = { seg: "segunda", ter: "terça", qua: "quarta", qui: "quinta", sex: "sexta", "sáb": "sábado", dom: "domingo" };
const MONTHS = { jan: "janeiro", fev: "fevereiro", mar: "março", abr: "abril", mai: "maio", jun: "junho", jul: "julho", ago: "agosto", set: "setembro", out: "outubro", nov: "novembro", dez: "dezembro" };

const number = (value) => Number(value).toLocaleString("pt-BR");
const plural = (value, one, many) => `${number(value)} ${value === 1 ? one : many}`;
export const isActive = (item) => item.pages > 0 || item.minutes > 0 || item.books > 0;

function parseDate(text) {
  const [year, month, day] = String(text).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function shortDate(days) {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return day.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "");
}

/** Nome do dia (ou mês) de um balde, por extenso. */
export function bucketName(period, label, title) {
  if (period === "week") return WEEKDAY_BY_LABEL[label] || label;
  if (period === "year") return MONTHS[label] || label;
  return `${label} de ${String(title).split(" ")[0].toLowerCase()}`;
}

const isDone = (book) => book.status === "READ" || book.percent === 100;

export function diagnose({ books, data, period, noun, previousNoun, units, elapsed, goal }) {
  if (!books.length) return null;

  const periodPages = books.reduce((sum, book) => sum + book.period.pages, 0);
  const periodMinutes = books.reduce((sum, book) => sum + book.period.minutes, 0);
  const measured = books.filter((book) => book.book.total_pages);
  const totalPages = measured.reduce((sum, book) => sum + book.book.total_pages, 0);
  const readPages = measured.reduce((sum, book) => sum + Math.min(book.pages_read, book.book.total_pages), 0);
  const leftAtStart = measured.reduce((sum, book) => sum + (book.remaining ?? 0) + book.period.pages, 0);
  const pace = books.filter((book) => !isDone(book)).reduce((sum, book) => sum + book.pace_per_day, 0);
  const open = books.filter((book) => !isDone(book));
  const etas = open.map((book) => book.eta_days);
  const allEta = etas.length && etas.every((value) => value !== null) ? Math.max(...etas) : null;

  // Veredito pelo volume somado de páginas, comparando as mesmas leituras no mesmo trecho do período anterior.
  const before = books.reduce((sum, book) => sum + (book.before_pages ?? 0), 0);
  const change = before ? Math.round(((periodPages - before) / before) * 100) : null;
  // Hoje ainda não acabou: um dia de hoje sem leitura não conta como falha (nem na constância, nem no veredito).
  const buckets = data.buckets.slice(0, elapsed);
  const todayOpen = elapsed > 0 && !isActive(buckets[elapsed - 1] ?? {});
  const judgedUnits = todayOpen ? elapsed - 1 : elapsed;

  let verdict = { word: "estável", tone: "neutral" };
  if (!periodPages && !periodMinutes) verdict = judgedUnits ? { word: "em pausa", tone: "attention" } : { word: "começando agora", tone: "neutral" };
  else if (!before) verdict = { word: "começando", tone: "good" };
  else if (change >= 10) verdict = { word: "em alta", tone: "good" };
  else if (change <= -10) verdict = { word: "em queda", tone: "attention" };

  const advancing = books.filter((book) => book.period.pages > 0 || book.period.minutes > 0).length;
  let summary = periodPages
    ? `${noun[0].toUpperCase()}${noun.slice(1)} você avançou ${plural(periodPages, "página", "páginas")} em ${advancing} de ${plural(books.length, "leitura", "leituras")}`
    : judgedUnits
      ? `Nenhuma página registrada ${noun} nas suas leituras`
      : `O período acabou de começar: registre as páginas de hoje e o diagnóstico se monta sozinho`;
  if (periodPages && leftAtStart) summary += `: ${Math.round((periodPages / leftAtStart) * 100)}% do que faltava somado`;
  summary += ".";

  const metrics = [
    {
      label: "Avanço combinado",
      value: totalPages ? `${Math.round((readPages / totalPages) * 100)}%` : "—",
      hint: totalPages ? `${number(readPages)} de ${number(totalPages)} páginas` : "Livros sem total de páginas",
    },
    {
      label: `Páginas ${noun}`,
      value: number(periodPages),
      hint: change === null ? (periodMinutes ? `${periodMinutes} min cronometrados` : "Sem base para comparar") : `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}% ${previousNoun}`,
      tone: change === null ? undefined : change >= 0 ? "good" : "attention",
    },
    {
      label: "Ritmo atual",
      value: pace ? `${number(Math.round(pace * 10) / 10)} pág./dia` : "—",
      hint: "Média dos últimos 14 dias",
    },
    {
      label: "Previsão",
      value: !open.length ? "Tudo lido" : allEta !== null ? shortDate(allEta) : "—",
      hint: !open.length ? "Nenhuma leitura em aberto" : allEta !== null ? `para terminar ${open.length === 1 ? "o livro" : `os ${open.length} livros`}` : "Falta ritmo para estimar",
    },
  ];

  const contributions = periodPages
    ? books
        .filter((book) => book.period.pages > 0)
        .map((book) => ({ entry: book.entry, title: book.book.title, pages: book.period.pages, share: book.period.pages / periodPages }))
        .sort((a, b) => b.pages - a.pages)
    : [];

  // ---------- Achados ----------
  const findings = [];
  const activeUnits = buckets.filter(isActive).length;
  const ratio = activeUnits / Math.max(1, judgedUnits);
  if (judgedUnits) {
    findings.push({
      tone: ratio >= 0.6 ? "good" : ratio >= 0.3 ? "neutral" : "attention",
      title: "Constância",  // hábito geral: conta qualquer leitura do dia, acompanhada ou não
      text: `Leu em ${activeUnits} de ${judgedUnits} ${judgedUnits === 1 ? units[0] : units[1]} (${Math.round(ratio * 100)}%)${todayOpen ? `; ${period === "year" ? "este mês" : "hoje"} ainda conta` : ""}.`,
    });
  }

  const metric = data.totals.pages ? "pages" : "minutes";
  const peak = buckets.reduce((best, item, index) => (item[metric] > (buckets[best]?.[metric] ?? 0) ? index : best), 0);
  if (buckets[peak]?.[metric] > 0) {
    let text = `Melhor ${units[0]}: ${bucketName(period, buckets[peak].label, data.title)}, com ${metric === "pages" ? plural(buckets[peak].pages, "página", "páginas") : `${buckets[peak].minutes} min`} (somando todos os livros).`;
    if (period === "month" && activeUnits >= 3) {
      const start = parseDate(data.start);
      const byWeekday = Array(7).fill(0);
      buckets.forEach((item, index) => {
        byWeekday[(new Date(start.getFullYear(), start.getMonth(), start.getDate() + index).getDay() + 6) % 7] += item[metric];
      });
      text += ` Você rende mais às ${WEEKDAYS[byWeekday.indexOf(Math.max(...byWeekday))]}s.`;
    }
    findings.push({ tone: "neutral", title: "Pico", text });
  }

  const daily = goal?.daily || 0;
  const goalKey = goal?.unit === "PAGES" ? "pages" : "minutes";
  const goalText = (value) => (goalKey === "pages" ? plural(value, "página", "páginas") : `${value} min`);
  if (daily > 0 && period !== "year") {
    const hits = buckets.filter((item) => item[goalKey] >= daily).length;
    findings.push({
      tone: hits / Math.max(1, judgedUnits) >= 0.5 ? "good" : hits ? "neutral" : "attention",
      title: "Meta diária",
      text: hits ? `Meta de ${goalText(daily)} batida em ${hits} de ${elapsed} dias.` : `A meta de ${goalText(daily)} ainda não foi batida ${noun}.`,
    });
  }

  if (contributions.length > 1 || (contributions.length === 1 && books.length > 1)) {
    const top = contributions[0];
    findings.push({
      tone: top.share >= 0.8 ? "attention" : "neutral",
      title: "Distribuição",
      text: top.share >= 0.8
        ? `${Math.round(top.share * 100)}% do avanço veio de ${top.title}; as outras leituras ficaram para trás.`
        : `O avanço ficou dividido entre ${contributions.length} leituras; ${top.title} puxou ${Math.round(top.share * 100)}%.`,
    });
  }

  // ---------- Recomendações (no máximo três, da mais urgente para a mais leve) ----------
  const tips = [];
  open
    .filter((book) => book.days_since_last !== null && book.days_since_last >= 7)
    .sort((a, b) => b.days_since_last - a.days_since_last)
    .slice(0, 1)
    .forEach((book) => tips.push(`Retome ${book.book.title}: está parado há ${book.days_since_last} dias. Dez páginas hoje já reativam o ritmo.`));

  const closest = open
    .filter((book) => book.remaining > 0)
    .sort((a, b) => a.remaining - b.remaining)[0];
  if (closest) {
    const today = new Date();
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const daysLeft = Math.max(1, monthEnd.getDate() - today.getDate() + 1);
    const needed = Math.ceil(closest.remaining / daysLeft);
    const monthName = monthEnd.toLocaleDateString("pt-BR", { month: "long" });
    tips.push(
      closest.pace_per_day >= needed
        ? `No ritmo atual você termina ${closest.book.title} ainda em ${monthName}. Faltam ${plural(closest.remaining, "página", "páginas")}.`
        : `Para terminar ${closest.book.title} até o fim de ${monthName}, leia ${plural(needed, "página", "páginas")} por dia${closest.pace_per_day ? ` (hoje: ${number(closest.pace_per_day)})` : ""}.`,
    );
  }

  if (daily > 0 && period === "week") {
    const target = daily * elapsed;
    const total = data.totals[goalKey] || 0;
    if (total < target) tips.push(`Faltam ${goalText(target - total)} para a meta acumulada da semana (${goalText(daily)} por dia).`);
  }

  if (books.length === 1 && !isDone(books[0])) tips.push("Quer comparar ritmos? Adicione uma segunda leitura e o diagnóstico passa a somar as duas.");

  return { verdict, summary, metrics, contributions, findings, tips: tips.slice(0, 3) };
}
