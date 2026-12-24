/** Leitura por dia (itens com pages, minutes, books) frente à meta diária. */

/** Bateu a meta do dia? `goal`: { unit: "MINUTES" | "PAGES", daily }. */
export const metGoal = (day, goal) =>
  Boolean(goal?.daily) && (goal.unit === "PAGES" ? day.pages >= goal.daily : day.minutes >= goal.daily);

export const hasReading = (day) => day.pages > 0 || day.minutes > 0 || day.books > 0;

/** Meta diária no formato usado aqui, a partir de /reading-goal/. */
export const dailyGoal = (goal) =>
  goal ? { unit: goal.goal_unit, daily: goal.goal_unit === "PAGES" ? goal.target_pages : goal.target_minutes } : null;

/** Índice de hoje numa semana que começa na segunda. */
export const todayIndex = () => (new Date().getDay() + 6) % 7;
