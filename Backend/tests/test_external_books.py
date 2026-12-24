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


@override_settings(GOOGLE_BOOKS_API_KEY="")
class OpenLibraryResultsTests(SimpleTestCase):
    """Resultados do Open Library: obras sem idioma entram e a falha de certificado tem mensagem própria."""

    def setUp(self):
        cache.clear()

    def test_keeps_works_without_language_and_drops_other_languages(self):
        docs = [
            {"key": "/works/OL1W", "title": "Sem idioma", "author_name": ["A"]},
            {"key": "/works/OL2W", "title": "Em português", "author_name": ["B"], "language": ["por"]},
            {"key": "/works/OL3W", "title": "Em francês", "author_name": ["C"], "language": ["fre"]},
        ]
        with patch("Backend.external_books._fetch_json", return_value={"docs": docs, "num_found": 3}):
            results, _ = search_external_books("livro")
        self.assertEqual([item["title"] for item in results], ["Sem idioma", "Em português"])

    def test_certificate_failure_explains_the_cause_and_keeps_verification(self):
        import ssl
        from urllib.error import URLError

        from Backend.external_books import ExternalBookCatalogError

        failure = URLError(ssl.SSLCertVerificationError(1, "certificate verify failed"))
        with patch("Backend.external_books.urlopen", side_effect=failure) as opened:
            with self.assertRaisesMessage(ExternalBookCatalogError, "certificado não reconhecido"):
                search_external_books("livro")
        # Nenhum contexto SSL relaxado é passado: a verificação padrão continua valendo.
        self.assertNotIn("context", opened.call_args.kwargs)
