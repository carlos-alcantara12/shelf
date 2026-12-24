"""Leitores famosos para comparar com o perfil (a "personalidade mais compatível" do 12axes).

Fatos x estimativas:
- `bio` e `book.why` são fatos públicos (entrevistas, memórias, prefácios, listas publicadas pela pessoa);
- `profile` e `niches` são ESTIMATIVAS do Shelf a partir da obra e das leituras declaradas de cada um,
  na mesma escala dos eixos do teste (0 a 100). O relatório deixa isso claro para quem lê.

`book` é o livro que a pessoa ligou publicamente à própria formação: é ele que indicamos, como no
"uma obra de cada personalidade compatível" do 12axes.
"""

from .axes import ALL_AXES, NICHES

MIN_SHARED_AXES = 4
NICHE_BONUS = 0.04
MAX_NICHE_BONUS = 2


def reader(reader_id, name, role, bio, profile, niches, book):
    return {"id": reader_id, "name": name, "role": role, "bio": bio, "profile": profile, "niches": niches, "book": book}


def book(title, author, why):
    return {"title": title, "author": author, "why": why}


READERS = [
    reader(
        "borges", "Jorge Luis Borges", "Escritor argentino · 1899–1986",
        "Contista, poeta e ensaísta; dirigiu a Biblioteca Nacional da Argentina e fez de labirintos, espelhos e bibliotecas os temas da sua obra.",
        {"G1": 75, "G6": 85, "G10": 70, "G4": 55, "S1": 25, "S4": 90, "S5": 85, "S6": 10, "M5": 80, "M2": 70},
        ["classicos_antigos", "modernistas", "ensaio", "misterio_classico"],
        book("O médico e o monstro", "Robert Louis Stevenson", "Borges voltou a Stevenson a vida toda e o citava entre os autores que mais admirava."),
    ),
    reader(
        "machado", "Machado de Assis", "Escritor brasileiro · 1839–1908",
        "Fundador da Academia Brasileira de Letras, autor de Dom Casmurro e Memórias póstumas de Brás Cubas, mestre da ironia.",
        {"G6": 95, "G11": 75, "G3": 55, "S1": 30, "S2": 25, "S3": 55, "S4": 80, "S5": 20, "M5": 65, "M3": 50},
        ["classicos_brasileiros", "satira", "classicos_ingleses", "cronica"],
        book("A vida e as opiniões do cavalheiro Tristram Shandy", "Laurence Sterne", "No prólogo de Memórias póstumas de Brás Cubas, o narrador diz ter adotado “a forma livre de um Sterne”."),
    ),
    reader(
        "clarice", "Clarice Lispector", "Escritora brasileira · 1920–1977",
        "Autora de A paixão segundo G.H. e A hora da estrela; uma prosa íntima, que acompanha o pensamento por dentro. Também escreveu crônicas para jornal.",
        {"G6": 70, "G10": 80, "G3": 55, "S1": 10, "S2": 5, "S4": 90, "S5": 35, "S6": 15, "M3": 90, "M5": 70},
        ["romance_literario", "modernistas", "cronica", "ensaio"],
        book("O lobo da estepe", "Hermann Hesse", "Clarice contou em entrevista que ler O lobo da estepe, ainda adolescente, a marcou profundamente."),
    ),
    reader(
        "garcia_marquez", "Gabriel García Márquez", "Escritor colombiano · 1927–2014",
        "Prêmio Nobel de Literatura de 1982, autor de Cem anos de solidão, em que o extraordinário convive com o cotidiano.",
        {"G1": 70, "G6": 80, "G3": 60, "G7": 55, "S1": 45, "S2": 30, "S4": 65, "S5": 75, "S6": 65, "M1": 70, "M3": 70},
        ["modernistas", "romance_literario", "drama_romantico", "memorias"],
        book("A metamorfose", "Franz Kafka", "Ele contou que a primeira frase de A metamorfose lhe mostrou que era possível escrever de outro jeito."),
    ),
    reader(
        "stephen_king", "Stephen King", "Escritor americano · n. 1947",
        "Autor de It, O iluminado e Carrie; em Sobre a escrita, defende que quem não tem tempo para ler não tem as ferramentas para escrever.",
        {"G5": 95, "G4": 80, "G2": 55, "G1": 50, "S1": 80, "S2": 55, "S3": 85, "S4": 35, "S6": 75, "M1": 80},
        ["terror_sobrenatural", "terror_psicologico", "terror_visceral", "thriller_psicologico", "terror_cosmico"],
        book("Eu sou a lenda", "Richard Matheson", "King aponta Richard Matheson como um dos autores que mais influenciaram a sua escrita."),
    ),
    reader(
        "agatha_christie", "Agatha Christie", "Escritora inglesa · 1890–1976",
        "A rainha do crime: criou Hercule Poirot e Miss Marple e é uma das autoras mais vendidas da história.",
        {"G4": 100, "G11": 45, "G6": 50, "S1": 70, "S2": 90, "S3": 40, "S4": 45, "S5": 25, "S6": 35, "M4": 60},
        ["misterio_classico", "cozy_mystery", "classicos_ingleses"],
        book("O mistério do quarto amarelo", "Gaston Leroux", "Na autobiografia, ela conta que uma conversa com a irmã sobre esse livro a desafiou a escrever o primeiro romance policial."),
    ),
    reader(
        "tolkien", "J.R.R. Tolkien", "Escritor e filólogo inglês · 1892–1973",
        "Professor em Oxford, criou a Terra-média de O Hobbit e O Senhor dos Anéis a partir do amor por línguas e mitos antigos.",
        {"G1": 100, "G6": 80, "G7": 55, "G10": 60, "S1": 30, "S4": 65, "S5": 100, "S6": 95, "M1": 90},
        ["fantasia_epica", "classicos_antigos", "poesia_classica"],
        book("Beowulf", "Autor anônimo", "Tolkien estudou o poema por décadas e mudou a forma como ele é lido com a palestra “Beowulf: os monstros e os críticos”, de 1936."),
    ),
    reader(
        "le_guin", "Ursula K. Le Guin", "Escritora americana · 1929–2018",
        "Autora de Terramar e A mão esquerda da escuridão; usou a fantasia e a ficção científica para pensar sociedade, poder e gênero.",
        {"G1": 80, "G2": 85, "G8": 50, "G10": 55, "S1": 30, "S2": 35, "S4": 75, "S5": 90, "M2": 65, "M5": 60},
        ["fc_humana", "distopia", "fantasia_epica", "filosofia_pratica", "espiritualidade"],
        book("Tao Te Ching", "Lao-Tsé", "Le Guin leu o Tao Te Ching a vida toda e publicou a própria versão do livro em 1997."),
    ),
    reader(
        "obama", "Barack Obama", "Ex-presidente dos Estados Unidos · n. 1961",
        "Publica todos os anos listas com as suas leituras favoritas, de romances a livros de história.",
        {"G7": 85, "G3": 50, "G6": 60, "G8": 55, "S2": 35, "S4": 65, "S5": 25, "M2": 80, "M3": 60, "M6": 65},
        ["biografias", "memorias", "romance_literario", "ciencia_sociedade", "historia_panorama"],
        book("A canção de Solomon", "Toni Morrison", "Obama citou o romance de Toni Morrison entre os livros mais importantes da sua vida."),
    ),
    reader(
        "bill_gates", "Bill Gates", "Cofundador da Microsoft · n. 1955",
        "Diz ler cerca de 50 livros por ano, a maioria de não ficção, e resenha muitos deles no próprio blog.",
        {"G8": 100, "G7": 75, "G9": 55, "G2": 45, "S2": 70, "S4": 60, "S5": 10, "S6": 50, "M2": 100, "H1": 85},
        ["ciencia_tecnologia", "ciencia_sociedade", "historia_panorama", "ciencia_natureza"],
        book("Factfulness", "Hans Rosling", "Em 2018, Gates deu o livro de presente a formandos americanos e o chamou de um dos mais importantes que já leu."),
    ),
    reader(
        "oprah", "Oprah Winfrey", "Apresentadora e empresária americana · n. 1954",
        "Criou o clube do livro mais influente da TV americana, que transformou dezenas de romances em best-sellers.",
        {"G3": 75, "G6": 60, "G7": 60, "G9": 65, "S2": 15, "S3": 55, "S4": 45, "S5": 20, "M3": 95, "M6": 90},
        ["drama_romantico", "memorias", "romance_literario", "psicologia_relacoes", "espiritualidade"],
        book("O sol é para todos", "Harper Lee", "Oprah já chamou O sol é para todos de seu romance favorito."),
    ),
    reader(
        "emma_watson", "Emma Watson", "Atriz britânica · n. 1990",
        "Criou em 2016 o clube do livro feminista Our Shared Shelf e chegou a deixar livros escondidos no metrô de Londres para desconhecidos.",
        {"G7": 70, "G3": 55, "G9": 60, "G1": 45, "S2": 30, "S4": 55, "S5": 30, "M2": 70, "M3": 70, "M6": 90},
        ["memorias", "biografias", "ciencia_sociedade", "romance_literario"],
        book("Minha vida na estrada", "Gloria Steinem", "Foi o primeiro livro escolhido para o Our Shared Shelf, em janeiro de 2016."),
    ),
    reader(
        "virginia_woolf", "Virginia Woolf", "Escritora inglesa · 1882–1941",
        "Autora de Mrs. Dalloway e Ao farol; fez do fluxo de consciência e do ensaio um jeito de pensar a vida.",
        {"G6": 85, "G10": 75, "G7": 50, "S1": 10, "S2": 10, "S4": 90, "S5": 30, "M3": 70, "M5": 70},
        ["modernistas", "ensaio", "memorias", "classicos_ingleses"],
        book("Ensaios", "Michel de Montaigne", "Woolf dedicou um ensaio inteiro a Montaigne, admirando como ele se observava por escrito."),
    ),
    reader(
        "murakami", "Haruki Murakami", "Escritor japonês · n. 1949",
        "Autor de Kafka à beira-mar e 1Q84; também traduz para o japonês os autores americanos que admira.",
        {"G1": 55, "G4": 45, "G6": 60, "G3": 50, "S1": 35, "S2": 30, "S3": 55, "S4": 55, "S5": 75, "M1": 75, "M3": 65},
        ["romance_literario", "fc_humana", "fantasia_urbana", "modernistas"],
        book("O grande Gatsby", "F. Scott Fitzgerald", "Murakami traduziu O grande Gatsby para o japonês e o descreve como o livro mais importante da sua vida."),
    ),
    reader(
        "suassuna", "Ariano Suassuna", "Escritor brasileiro · 1927–2014",
        "Criador do Auto da Compadecida e do Movimento Armorial, que uniu a cultura popular nordestina à erudita.",
        {"G6": 90, "G11": 85, "G7": 55, "G10": 60, "S3": 25, "S4": 50, "S5": 60, "S6": 60, "M4": 65, "M6": 75},
        ["satira", "classicos_brasileiros", "classicos_antigos", "humor_cotidiano"],
        book("Dom Quixote", "Miguel de Cervantes", "Ariano falava de Dom Quixote como um dos livros que mais amava."),
    ),
    reader(
        "paulo_coelho", "Paulo Coelho", "Escritor brasileiro · n. 1947",
        "Autor de O alquimista, um dos livros brasileiros mais traduzidos no mundo.",
        {"G9": 85, "G1": 55, "G10": 45, "S3": 25, "S4": 25, "S5": 65, "S6": 25, "M1": 60, "M3": 60, "M4": 65},
        ["espiritualidade", "fantasia_aconchegante", "filosofia_pratica", "psicologia_relacoes"],
        book("Ficções", "Jorge Luis Borges", "Coelho disse que Borges é o único autor sul-americano de quem leu e releu todos os livros."),
    ),
    reader(
        "patti_smith", "Patti Smith", "Cantora e escritora americana · n. 1946",
        "Poeta do punk; em Só garotos conta a juventude em Nova York cercada de livros e de arte.",
        {"G10": 100, "G6": 70, "G7": 55, "S1": 30, "S3": 70, "S4": 75, "S5": 55, "M3": 85, "M5": 60},
        ["poesia_classica", "poesia_contemporanea", "memorias", "modernistas"],
        book("Iluminações", "Arthur Rimbaud", "Em Só garotos, ela descreve Rimbaud como um ídolo desde a adolescência."),
    ),
    reader(
        "jane_austen", "Jane Austen", "Escritora inglesa · 1775–1817",
        "Autora de Orgulho e preconceito e Emma; ironia afiada sobre casamento, dinheiro e classe social.",
        {"G3": 90, "G11": 70, "G6": 85, "S1": 35, "S2": 15, "S3": 20, "S4": 55, "S5": 15, "M3": 70, "M4": 60},
        ["classicos_ingleses", "romance_de_epoca", "comedia_romantica", "satira"],
        book("Sir Charles Grandison", "Samuel Richardson", "Segundo as memórias da família, era o romance de que ela mais gostava."),
    ),
    reader(
        "warren_buffett", "Warren Buffett", "Investidor americano · n. 1930",
        "Diz passar a maior parte do dia lendo relatórios, jornais e livros.",
        {"G9": 90, "G7": 65, "G8": 60, "S2": 70, "S4": 50, "S5": 5, "S6": 40, "M2": 95, "H1": 90, "H6": 20},
        ["financas", "biografias", "habitos", "ciencia_sociedade"],
        book("O investidor inteligente", "Benjamin Graham", "Buffett chama o livro de Graham de “de longe o melhor livro sobre investimentos já escrito”."),
    ),
]


def match_readers(scores, niches, limit=3):
    """Leitores mais parecidos com o perfil: distância média nos eixos que os dois têm, mais um bônus
    pequeno por nicho em comum. Devolve até `limit` itens, do mais para o menos compatível."""
    ranked = []
    for item in READERS:
        shared = [(scores[axis], target) for axis, target in item["profile"].items() if scores.get(axis) is not None]
        if len(shared) < MIN_SHARED_AXES:
            continue
        closeness = 1 - sum(abs(user - target) for user, target in shared) / (100 * len(shared))
        common = [niche for niche in item["niches"] if niche in niches]
        similarity = min(0.99, closeness + NICHE_BONUS * min(len(common), MAX_NICHE_BONUS))
        ranked.append((round(similarity, 4), item, common))
    ranked.sort(key=lambda row: (-row[0], row[1]["id"]))
    return [
        {
            "id": item["id"],
            "name": item["name"],
            "role": item["role"],
            "bio": item["bio"],
            "match": round(similarity * 100),
            "shared_niches": [NICHES[niche] for niche in common],
            "book": item["book"],
        }
        for similarity, item, common in ranked[:limit]
    ]


def validate_readers():
    """Problemas no catálogo de leitores (vazio se estiver tudo certo)."""
    problems = []
    ids = [item["id"] for item in READERS]
    if len(ids) != len(set(ids)):
        problems.append("Há leitores com o mesmo id.")
    for item in READERS:
        problems += [f"{item['id']}: eixo desconhecido {axis}." for axis in item["profile"] if axis not in ALL_AXES]
        problems += [f"{item['id']}: nicho desconhecido {niche}." for niche in item["niches"] if niche not in NICHES]
        problems += [f"{item['id']}: nota fora de 0..100." for value in item["profile"].values() if not 0 <= value <= 100]
    return problems
