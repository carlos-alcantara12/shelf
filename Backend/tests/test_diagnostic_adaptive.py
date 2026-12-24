from django.core.cache import cache
from django.test import SimpleTestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from Backend.diagnostic.adaptive import CORE, CORE_REASONS, NICHE_GENRE, NICHE_MIN_SCORE, next_question
from Backend.diagnostic.bank import LEVEL_SIZES, DiagnosticError
from Backend.diagnostic.readers import READERS, validate_readers
from Backend.diagnostic.scoring import evaluate

from .diagnostic_personas import PERSONAS


def run(persona, level):
    """Faz o teste adaptativo respondendo como a persona; o que ela não sabe responder vira "pulei"."""
    answers, order = {}, []
    while True:
        step = next_question(answers, level)
        if step["done"]:
            return answers, order
        question_id = step["question"]["id"]
        order.append((question_id, step["question"]["reason"], step["phase"]))
        answers[question_id] = persona.get(question_id)


class AdaptiveTestTests(SimpleTestCase):
    def test_every_level_asks_its_length_without_repeating(self):
        for level, size in LEVEL_SIZES.items():
            with self.subTest(level=level):
                answers, order = run(PERSONAS["explorador"], level)
                self.assertEqual(len(order), size)
                self.assertEqual(len({question_id for question_id, _reason, _phase in order}), size)
                self.assertTrue(evaluate(answers, level)["complete"])

    def test_starts_with_the_essentials_in_order(self):
        _answers, order = run(PERSONAS["sentimental"], 1)
        self.assertEqual([question_id for question_id, _reason, _phase in order[: len(CORE)]], CORE)
        self.assertEqual(order[0][1], CORE_REASONS["q01"])

    def test_niche_questions_follow_the_genres_the_person_likes(self):
        for name in PERSONAS:
            with self.subTest(name):
                # O gosto pode vir da lista de gêneros ou de outras respostas (estilo "poético" puxa poesia);
                # conta a nota do gênero no momento em que o nicho foi perguntado.
                _answers, order = run(PERSONAS[name], 3)
                asked = []
                for index, (question_id, _reason, _phase) in enumerate(order):
                    if question_id not in NICHE_GENRE:
                        continue
                    before = {qid: PERSONAS[name].get(qid) for qid, _r, _p in order[:index]}
                    genres = {item["code"]: item["score"] for item in evaluate(before)["genres"]}
                    self.assertGreaterEqual(genres[NICHE_GENRE[question_id]], NICHE_MIN_SCORE, question_id)
                    asked.append(question_id)
                self.assertTrue(asked, "a versão completa deve perguntar ao menos um nicho")
                if name in ("contemplativo", "sentimental"):
                    self.assertNotIn("q45", asked)

    def test_paths_adapt_to_the_person(self):
        paths = {name: tuple(question_id for question_id, _reason, _phase in run(PERSONAS[name], 2)[1]) for name in PERSONAS}
        self.assertGreater(len(set(paths.values())), len(PERSONAS) // 2)

    def test_every_question_explains_why_it_was_chosen(self):
        _answers, order = run(PERSONAS["maratonista"], 3)
        for question_id, reason, phase in order:
            self.assertGreater(len(reason), 15, question_id)
            self.assertTrue(phase)

    def test_closing_question_ends_the_longer_versions(self):
        for level in (2, 3):
            _answers, order = run(PERSONAS["curador"], level)
            self.assertEqual(order[-1][0], "q40")

    def test_adaptive_answers_still_find_the_reader_type(self):
        hits = sum(evaluate(run(PERSONAS[name], 3)[0], 3)["archetype"]["id"] == name for name in PERSONAS)
        self.assertGreaterEqual(hits, len(PERSONAS) - 2)

    def test_done_when_the_length_is_reached(self):
        answers, _order = run(PERSONAS["imersivo"], 1)
        self.assertTrue(next_question(answers, 1)["done"])

    def test_rejects_invalid_level_and_answers(self):
        with self.assertRaises(DiagnosticError):
            next_question({}, 7)
        with self.assertRaises(DiagnosticError):
            next_question({"q02": "muitos"}, 1)


class ReportDepthTests(SimpleTestCase):
    def test_reader_catalog_is_consistent(self):
        self.assertEqual(validate_readers(), [])
        self.assertGreaterEqual(len(READERS), 15)

    def test_result_brings_compatible_readers_with_their_book(self):
        result = evaluate(PERSONAS["maratonista"], 3)
        readers = result["readers"]
        self.assertEqual(len(readers), 3)
        self.assertEqual(readers[0]["id"], "stephen_king")
        self.assertTrue(all(0 < item["match"] <= 99 and item["book"]["title"] for item in readers))
        self.assertEqual([item["match"] for item in readers], sorted((item["match"] for item in readers), reverse=True))

    def test_result_ranks_every_reader_type_with_a_match(self):
        result = evaluate(PERSONAS["estudioso"], 3)
        self.assertEqual(result["archetypes"][0]["id"], "estudioso")
        self.assertEqual(result["archetypes"][0]["match"], result["archetype"]["match"])
        self.assertEqual(len(result["archetypes"]), 8)

    def test_traits_carry_an_intensity(self):
        result = evaluate(PERSONAS["maratonista"], 3)
        pace = next(item for item in result["style"] if item["code"] == "S1")
        self.assertIn(pace["intensity"], {"Muito forte", "Forte"})
        self.assertEqual(pace["pole"], "Acelerado")

    def test_niches_come_from_the_niche_questions(self):
        result = evaluate({**PERSONAS["maratonista"], "q45": "cosmico"}, 3)
        self.assertEqual(result["niches"], [{"id": "terror_cosmico", "label": "Horror cósmico"}])

    def test_no_archetype_means_no_readers(self):
        self.assertEqual(evaluate({})["readers"], [])


class AdaptiveAPITests(APITestCase):
    def setUp(self):
        cache.clear()

    def tearDown(self):
        cache.clear()

    def test_next_question_is_public_and_explains_itself(self):
        response = self.client.post(reverse("diagnostic-next"), {"level": 1, "answers": {}}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["question"]["id"], "q01")
        self.assertEqual(response.data["position"], 1)
        self.assertEqual(response.data["total"], 12)
        self.assertNotIn("effects", str(response.data))

    def test_next_question_has_its_own_limit(self):
        url = reverse("diagnostic-next")
        codes = [self.client.post(url, {"level": 1, "answers": {}}, format="json").status_code for _ in range(121)]
        self.assertEqual(codes[:120], [status.HTTP_200_OK] * 120)
        self.assertEqual(codes[120], status.HTTP_429_TOO_MANY_REQUESTS)
        evaluate_after = self.client.post(reverse("diagnostic-evaluate"), {"answers": {}}, format="json")
        self.assertEqual(evaluate_after.status_code, status.HTTP_200_OK)

    def test_next_question_validates_input(self):
        url = reverse("diagnostic-next")
        self.assertEqual(self.client.post(url, {"level": 5, "answers": {}}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"level": 1, "answers": {"q99": 1}}, format="json").status_code, 400)
