// Duas prateleiras que se enchem quando a tela abre: cada livro cai no lugar depois do anterior.
const ROWS = [
  [
    { title: "Dom Casmurro", color: "#98543f", height: 210, width: 52, mark: "✓" },
    { title: "Noites Brancas", color: "#1f1712", height: 250, width: 40, mark: "+" },
    { title: "O Idiota", color: "#a8724f", height: 220, width: 92, mark: "+" },
    { title: "Memórias Póstumas", color: "#c4552f", height: 260, width: 58, mark: "◐" },
    { title: "A República", color: "#8f8a84", height: 206, width: 56, mark: "✓" },
    { title: "Frankenstein", color: "#4a6b4f", height: 238, width: 48, mark: "+" },
  ],
  [
    { title: "Meditações", color: "#b8a88f", height: 196, width: 40, mark: "◐" },
    { title: "Iracema", color: "#5a3b22", height: 176, width: 68, mark: "+" },
    { title: "O Cortiço", color: "#7d4a6b", height: 232, width: 54, mark: "✓" },
    { title: "Drácula", color: "#7a2f3a", height: 214, width: 60, mark: "+" },
    { title: "Walden", color: "#b07a2a", height: 190, width: 46, mark: "◐" },
  ],
];

export default function AuthShelf() {
  let order = 0;
  return (
    <div className="auth-shelf" aria-hidden="true">
      {ROWS.map((row, rowIndex) => (
        <div className="auth-shelf__row" key={rowIndex}>
          <div className="auth-shelf__books">
            {row.map((book) => (
              <span
                key={book.title}
                className="auth-book"
                style={{ "--c": book.color, "--h": `${book.height}px`, "--w": `${book.width}px`, "--i": order++ }}
              >
                <span className="auth-book__title">{book.title}</span>
                <span className="auth-book__mark">{book.mark}</span>
              </span>
            ))}
          </div>
          <div className="auth-shelf__plank" />
        </div>
      ))}
    </div>
  );
}
