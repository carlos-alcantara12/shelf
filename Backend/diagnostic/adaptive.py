"""Teste adaptativo: escolhe a próxima pergunta a partir do que as respostas já revelaram.

Inspirado em testes adaptativos (cada pergunta é a que mais informa agora) e no 12axes:
1. O essencial: 8 perguntas fixas, feitas a todo mundo, que montam o primeiro retrato.
2. O seu nicho: para os gêneros de que a pessoa mais gosta, uma pergunta sobre o canto do gênero
   (fantasia sombria ou aconchegante? mistério clássico ou thriller psicológico?).
3. Afinando: cada pergunta restante recebe uma nota de utilidade:
   - vale mais se toca eixos ainda pouco medidos (1 / (1 + evidências));
   - vale mais se toca eixos em que os dois tipos de leitor mais prováveis divergem (separa os dois);
   - dilemas (duas opções) ganham um pouco a mais, porque discriminam melhor;
   - perguntas só de contexto (formato, horário, idioma) entram apenas na versão completa.
   Vence a de maior nota; empate fica com a de menor número. Tudo determinístico.
4. A citação de livros marcantes (q40) fecha as versões média e completa.

Cada pergunta vem com o motivo de ter sido escolhida, para a pessoa ver o teste "pensando".
"""

from .axes import AXIS_LABELS, ARCHETYPES, GENRES, MOTIVATIONS
from .bank import LEVEL_SIZES, LEVELS, DiagnosticError, clean_answers, get_bank, public_question
from .scoring import _rank_archetypes, _target, profile_state

CORE = ["q01", "q06", "q03", "q04", "q05", "q07", "q08", "q02"]
CORE_REASONS = {
    "q01": "Começamos pelo que você gosta de ler.",
    "q06": "O motivo de ler diz muito sobre o tipo de leitor.",
    "q03": "Agora, o que prende você em um livro.",
    "q04": "Seu ritmo ajuda a separar leitores parecidos.",
    "q05": "O tom que você procura afina as indicações.",
    "q07": "O tamanho que cabe na sua rotina.",
    "q08": "O que fica de fora das suas indicações.",
    "q02": "Quanto você lê muda o tipo de indicação.",
}
# "Ainda sabemos pouco sobre …": o que cada traço quer descobrir, em linguagem de gente.
UNKNOWN_PHRASES = {
    "S1": "o ritmo de história que você prefere",
    "S2": "se você lê pelas personagens ou pela trama",
    "S3": "o tom que combina com você",
    "S4": "o quanto você gosta de ser desafiado pela leitura",
    "S5": "se você prefere histórias reais ou imaginadas",
    "S6": "o tamanho de livro ideal para você",
    "H1": "quanto você lê",
    "H2": "a sua constância de leitura",
    "H4": "se você lê um livro por vez ou vários",
    "H5": "se você costuma terminar o que começa",
    "H6": "o quanto você arrisca autores e temas novos",
    "H7": "se a leitura é só sua ou você gosta de compartilhar",
    "M1": "o quanto ler é uma fuga para você",
    "M2": "o quanto você lê para aprender",
    "M3": "o quanto você procura se emocionar",
    "M4": "o quanto ler é descanso para você",
    "M5": "o quanto você gosta de livros que exigem esforço",
    "M6": "o quanto você gosta de conversar sobre o que lê",
}
NICHE_GENRE = {f"q{number}": f"G{number - 40}" for number in range(41, 53)}
NICHE_MIN_SCORE = 40
NICHE_LIMIT = {1: 1, 2: 2, 3: 3}
CONTEXT = {"q09", "q21", "q29", "q30", "q32"}
CLOSING = "q40"
DILEMMA_BONUS = 1.15
SEPARATION_REASON_FROM = 0.3


def _separation(axis, first, second):
    """Quanto o eixo separa os dois tipos mais prováveis (0 a 1)."""
    centroid_a, centroid_b = ARCHETYPES[first]["centroid"], ARCHETYPES[second]["centroid"]
    if axis in centroid_a and axis in centroid_b:
        return abs(_target(centroid_a[axis])[0] - _target(centroid_b[axis])[0]) / 100
    if axis in centroid_a or axis in centroid_b:
        return 0.25
    return 0.0


def _utility(question, scores, evidence, top_two):
    """(nota, eixo que mais pesou, se a pergunta toca um eixo que separa os dois tipos mais prováveis)."""
    best_value, best_axis, best_separation = 0.0, None, 0.0
    total = 0.0
    for axis in question["axis_max"]:
        need = 1 / (1 + evidence.get(axis, 0))
        if axis in GENRES:
            relevance = 0.3 + 0.5 * (scores.get(axis) or 0) / 100
        else:
            separation = _separation(axis, *top_two) if top_two else 0.0
            relevance = (0.4 if axis in MOTIVATIONS else 0.3) + 1.4 * separation
            if need >= 0.5:
                best_separation = max(best_separation, separation)
        value = need * relevance
        total += value
        if value > best_value:
            best_value, best_axis = value, axis
    if question.get("dilemma"):
        total *= DILEMMA_BONUS
    return total, best_axis, best_separation >= SEPARATION_REASON_FROM


def _reason(axis, separating, top_two):
    if separating and top_two:
        first, second = (ARCHETYPES[item]["label"] for item in top_two)
        return f"Seu perfil está entre {first} e {second}; esta resposta ajuda a separar os dois."
    if axis in GENRES:
        return f"Para confirmar o quanto {GENRES[axis].lower()} combina com você."
    if axis:
        return f"Ainda sabemos pouco sobre {UNKNOWN_PHRASES.get(axis, AXIS_LABELS[axis].lower())}."
    return "Para completar o seu retrato."


def _payload(question, reason, phase, position, total):
    return {"done": False, "question": {**public_question(question), "reason": reason}, "phase": phase, "position": position, "total": total}


def next_question(answers, level):
    """Próxima pergunta para quem respondeu `answers` (puladas = None) no nível `level`, ou `done`."""
    if level not in LEVELS:
        raise DiagnosticError({"level": "Use 1, 2 ou 3."})
    cleaned = clean_answers(answers)
    bank = get_bank()
    asked = {question_id for question_id in answers if question_id in bank["by_id"]}
    size = LEVEL_SIZES[level]
    position = len(asked) + 1
    if len(asked) >= size:
        return {"done": True, "position": len(asked), "total": size}

    for question_id in CORE:
        if question_id not in asked:
            return _payload(bank["by_id"][question_id], CORE_REASONS[question_id], "O essencial", position, size)

    remaining = size - len(asked)
    if remaining == 1 and level >= 2 and CLOSING not in asked:
        return _payload(bank["by_id"][CLOSING], "Para fechar: os livros que marcaram você afinam as indicações.", "Para fechar", position, size)

    scores, evidence, _warnings, _extras = profile_state(cleaned)
    ranked = _rank_archetypes(scores)
    top_two = (ranked[0][1], ranked[1][1]) if len(ranked) > 1 else None
    niches_asked = sum(1 for question_id in asked if question_id in NICHE_GENRE)

    candidates = []
    for question in bank["questions"]:
        question_id = question["id"]
        if question_id in asked or question_id in CORE or question_id == CLOSING:
            continue
        if question_id in NICHE_GENRE:
            genre = NICHE_GENRE[question_id]
            score = scores.get(genre) or 0
            if score < NICHE_MIN_SCORE or niches_asked >= NICHE_LIMIT[level]:
                continue
            reason = f"Você mostrou gosto por {GENRES[genre].lower()}: vamos achar o seu canto dentro do gênero."
            candidates.append((2 + score / 100, -question["number"], question, reason, "O seu nicho"))
            continue
        if question_id in CONTEXT:
            if level < 3:
                continue
            candidates.append((0.15, -question["number"], question, "Para ajustar as indicações à sua rotina.", "Seu contexto"))
            continue
        value, axis, separating = _utility(question, scores, evidence, top_two)
        reason = _reason(axis, separating, top_two)
        candidates.append((value, -question["number"], question, reason, "Afinando o perfil"))

    if not candidates:
        return {"done": True, "position": len(asked), "total": size}
    _value, _order, question, reason, phase = max(candidates, key=lambda row: (row[0], row[1]))
    return _payload(question, reason, phase, position, size)
