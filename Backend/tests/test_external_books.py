from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from Backend.external_books import genre_subject, search_external_books


@override_settings(GOOGLE_BOOKS_API_KEY="")
class GenreSearchTests(SimpleTestCase):
    """A busca por gênero usa o assunto do catálogo, não o nome do gênero como texto livre."""

    def setUp(self):
        cache.clear()

    def search(self, **kwargs):
        with patch("Backend.external_books._fetch_json", return_value={"docs": [], "num_found": 0}) as fetch:
            search_external_books(**kwargs)
        return parse_qs(urlparse(fetch.call_args.args[0]).query)

    def test_genre_maps_to_english_subject(self):
        self.assertEqual(genre_subject("Fantasia"), "fantasy")
        self.assertEqual(genre_subject("ficção científica"), "science fiction")
        self.assertEqual(genre_subject("Steampunk"), "Steampunk")

    def test_genre_becomes_subject_filter(self):
        params = self.search(query="", genre="Fantasia", sort="popular")
        self.assertEqual(params["q"], ['subject:"fantasy"'])
        self.assertEqual(params["sort"], ["readinglog"])

    def test_search_inside_genre_sorted_by_rating_in_portuguese(self):
        params = self.search(query="dragão", genre="Fantasia", sort="rating", language="pt")
        self.assertEqual(params["q"], ['dragão subject:"fantasy" language:por'])
        self.assertEqual(params["sort"], ["rating"])

    def test_relevance_sends_no_sort(self):
        params = self.search(query="Tolkien")
        self.assertNotIn("sort", params)
        self.assertEqual(params["q"], ["Tolkien"])
