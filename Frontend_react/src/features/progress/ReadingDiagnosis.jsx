const PALETTE = ["var(--prog-accent)", "var(--prog-sage)", "#4f5d7a", "#b08a4a", "#7d5a86"];
const number = (value) => Number(value).toLocaleString("pt-BR");

/**
 * Diagnóstico do período (soma das leituras acompanhadas), em quatro camadas:
 * veredito e resumo → indicadores → de onde veio o avanço (livro a livro) → achados e próximos passos.
 */
export default function ReadingDiagnosis({ report, title, onAddReading }) {
  if (!report) {
    return (
      <section className="dx" aria-labelledby="dx-title">
        <h2 id="dx-title" className="prog-section-title">Diagnóstico</h2>
        <p className="prog-muted">
          O diagnóstico soma o progresso de cada leitura.{" "}
          <button type="button" className="prog-link" onClick={onAddReading}>Adicione o livro que está lendo</button> para começar.
        </p>
      </section>
    );
  }

  return (
    <section className="dx" aria-labelledby="dx-title">
      <header className="dx-head">
        <p className="prog-eyebrow">Diagnóstico {title}</p>
        <h2 id="dx-title" className="dx-verdict">
          Leitura <em className={`is-${report.verdict.tone}`}>{report.verdict.word}</em>
        </h2>
        <p className="dx-summary">{report.summary}</p>
      </header>

      <dl className="dx-metrics">
        {report.metrics.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>
              <strong>{item.value}</strong>
              <span className={item.tone ? `is-${item.tone}` : undefined}>{item.hint}</span>
            </dd>
          </div>
        ))}
      </dl>

      {report.contributions.length > 0 && (
        <div className="dx-split">
          <h3>De onde veio o avanço</h3>
          <div className="dx-split__bar" role="img" aria-label={report.contributions.map((item) => `${item.title}: ${item.pages} páginas`).join("; ")}>
            {report.contributions.map((item, index) => (
              <i key={item.entry} style={{ flexGrow: item.share, background: PALETTE[index % PALETTE.length] }} />
            ))}
          </div>
          <ul className="dx-split__legend">
            {report.contributions.map((item, index) => (
              <li key={item.entry}>
                <i style={{ background: PALETTE[index % PALETTE.length] }} />
                <span>{item.title}</span>
                <strong>{number(item.pages)} pág.</strong>
                <small>{Math.round(item.share * 100)}%</small>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="dx-columns">
        <div>
          <h3>Achados</h3>
          <ul className="dx-findings">
            {report.findings.map((item) => (
              <li key={item.title} className={`is-${item.tone}`}>
                <span>{item.title}</span>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
        </div>
        {report.tips.length > 0 && (
          <div>
            <h3>Próximos passos</h3>
            <ol className="dx-tips">
              {report.tips.map((text) => <li key={text}>{text}</li>)}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
