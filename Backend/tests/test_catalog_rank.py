from django.test import SimpleTestCase

from Backend.external_books import isbn_query
from Backend.views import search_match_rank


class IsbnQueryTests(SimpleTestCase):
    def test_isbn_becomes_exact_search_and_text_is_untouched(self):
        self.assertEqual(isbn_query("978-85-359-1484-9"), "isbn:9788535914849")
        self.assertEqual(isbn_query("853591484x"), "isbn:853591484X")
        self.assertEqual(isbn_query("duna"), "duna")
        self.assertEqual(isbn_query("1984"), "1984")


class CatalogSearchRankTests(SimpleTestCase):
    """Ordem por relevância da busca do catálogo: o que bate no título vem antes do ruído da fonte externa."""

    def test_title_matches_come_before_unrelated_results(self):
        results = [
            {"title": "Born a Crime", "author": "Trevor Noah"},
            {"title": "Casa na duna", "author": "Carlos de Oliveira"},
            {"title": "Duna", "author": "Frank Herbert"},
            {"title": "Dunas do sul", "author": "Ana"},
        ]
        ordered = sorted(results, key=lambda item: search_match_rank("duna", item))
        self.assertEqual([item["title"] for item in ordered], ["Duna", "Dunas do sul", "Casa na duna", "Born a Crime"])

    def test_ignores_case_and_accents_and_matches_author(self):
        self.assertEqual(search_match_rank("ORGULHO", {"title": "Orgulho e Preconceito", "author": ""}), 1)
        self.assertEqual(search_match_rank("machado", {"title": "Dom Casmurro", "author": "Machado de Assis"}), 4)
        self.assertEqual(search_match_rank("memorias", {"title": "Memórias Póstumas", "author": ""}), 1)
