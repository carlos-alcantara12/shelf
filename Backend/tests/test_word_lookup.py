import http.client
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APITestCase

from Backend import word_lookup
from Backend.models import Book, LibraryEntry

User = get_user_model()

PT_WIKITEXT = """={{-pt-}}=
==Substantivo==
{{flex.pt|fs=saudade|fp=saudades}}
# [[memória]] ou [[recordação]] [[grato|grata]] de [[pessoa]]s
# {{escopo|pt|Sentimento}} [[sentimento]] de quem está [[distante]]
#*: ''Ela mudara de cidade e eu fiquei na '''saudade'''.'' (Fulano, ''Livro'', 2010)

===Tradução===
* {{trad|en|longing}}

=={{etimologia|pt}}==
{{etimo2|la|solitas|pt|solitas}}

=={{pronúncia|pt}}==
* AFI: {{AFI|/saw.ˈda.dʒi/}}

={{-gl-}}=
==Substantivo==
# saudade em galego
"""

EN_PAYLOAD = {
    "en": [
        {"partOfSpeech": "Verb", "definitions": [{"definition": "present participle and gerund of <a>serendip</a>"}]},
        {"partOfSpeech": "Adjective", "definitions": [{"definition": "This term needs a definition. Please help out and add a definition, then remove the text {{rfdef}}."}]},
        {
            "partOfSpeech": "Noun",
            "definitions": [
                {"definition": 'The <a href="/wiki/x">faculty</a> of finding things by chance.', "examples": ["A happy <b>serendipity</b>."]},
            ],
        }
    ],
    "fr": [{"partOfSpeech": "Noun", "definitions": [{"definition": "ignorada"}]}],
}


class WordLookupParsingTests(APITestCase):
    def test_portuguese_section_only_with_clean_definitions(self):
        entry = word_lookup.parse_pt_wikitext(PT_WIKITEXT)
        self.assertEqual(entry["pronunciation"], "/saw.ˈda.dʒi/")
        self.assertEqual(len(entry["senses"]), 1)
        sense = entry["senses"][0]
        self.assertEqual(sense["part_of_speech"], "Substantivo")
        self.assertEqual(sense["definitions"][0]["text"], "memória ou recordação grata de pessoas")
        self.assertEqual(sense["definitions"][1]["text"], "(Sentimento) sentimento de quem está distante")
        self.assertEqual(sense["definitions"][1]["example"], "Ela mudara de cidade e eu fiquei na saudade.")

    def test_no_portuguese_section(self):
        self.assertIsNone(word_lookup.parse_pt_wikitext("={{-en-}}=\n==Noun==\n# word"))


def by_url(routes):
    """Resposta simulada conforme a URL (as consultas saem em paralelo, então a ordem das chamadas não é fixa).
    `routes`: [(trecho da URL, resposta ou exceção)]; a primeira que casar vale. Sem rota: NotFound."""

    def fetch(url, *args, **kwargs):
        for fragment, answer in routes:
            if fragment in url:
                if isinstance(answer, Exception):
                    raise answer
                return answer
        raise word_lookup.NotFound()

    return fetch


MEMORY_DOWN = ("mymemory", word_lookup.WordLookupError("fora"))


class WordLookupApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.client.force_authenticate(user=self.user)

    def test_requires_login(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/dictionary/", {"word": "saudade"}).status_code, 401)
        self.assertEqual(self.client.post("/api/translate/", {"text": "hi", "source": "en", "target": "pt-BR"}, format="json").status_code, 401)

    @patch("Backend.word_lookup._get_json")
    def test_portuguese_definition_is_cached(self, fetch):
        fetch.return_value = {"parse": {"wikitext": PT_WIKITEXT}}
        first = self.client.get("/api/dictionary/", {"word": "Saudade,", "lang": "pt"})
        self.assertEqual(first.status_code, 200, first.data)
        # Veio do começo da frase: o verbete consultado é o minúsculo.
        self.assertEqual(first.data["word"], "saudade")
        self.assertEqual(first.data["source"], "Wikcionário")
        calls = fetch.call_count
        self.client.get("/api/dictionary/", {"word": "saudade", "lang": "pt"})
        self.assertEqual(fetch.call_count, calls)

    @patch("Backend.word_lookup._get_json")
    def test_proper_noun_falls_back_to_capitalized(self, fetch):
        fetch.side_effect = by_url([("page=lisboa", {"error": {"code": "missingtitle"}}), ("page=Lisboa", {"parse": {"wikitext": PT_WIKITEXT}})])
        response = self.client.get("/api/dictionary/", {"word": "Lisboa", "lang": "pt"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["word"], "Lisboa")

    @patch("Backend.word_lookup._get_json")
    def test_follows_a_remission_once(self, fetch):
        remission = "={{-pt-}}=\n==Adjetivo==\n# ver [[efémero]]\n"
        full = "={{-pt-}}=\n==Adjetivo==\n# que dura um só dia\n# passageiro, transitório\n"
        fetch.side_effect = by_url([("page=ef%C3%AAmero", {"parse": {"wikitext": remission}}), ("page=ef%C3%A9mero", {"parse": {"wikitext": full}})])
        response = self.client.get("/api/dictionary/", {"word": "efêmero", "lang": "pt"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["see_also"], "efémero")
        self.assertEqual([d["text"] for d in response.data["senses"][0]["definitions"]], ["que dura um só dia", "passageiro, transitório"])
        self.assertEqual(fetch.call_count, 2)

    @patch("Backend.word_lookup._get_json")
    def test_english_definition_strips_html(self, fetch):
        fetch.return_value = EN_PAYLOAD
        response = self.client.get("/api/dictionary/", {"word": "serendipity", "lang": "en"})
        self.assertEqual(response.status_code, 200)
        definition = response.data["senses"][0]["definitions"][0]
        self.assertEqual(definition, {"text": "The faculty of finding things by chance.", "example": "A happy serendipity."})
        # O aviso de verbete incompleto some; a forma verbal vai para o fim.
        self.assertEqual([sense["part_of_speech"] for sense in response.data["senses"]], ["Noun", "Verb"])

    @patch("Backend.word_lookup._get_json")
    def test_word_not_found(self, fetch):
        fetch.side_effect = word_lookup.NotFound()
        response = self.client.get("/api/dictionary/", {"word": "xyzzq", "lang": "en"})
        self.assertEqual(response.status_code, 404)
        self.assertIn("xyzzq", response.data["detail"])

    @patch("Backend.word_lookup._get_json")
    def test_service_down(self, fetch):
        fetch.side_effect = word_lookup.WordLookupError("Sem conexão com o serviço de consulta agora.")
        response = self.client.get("/api/dictionary/", {"word": "casa", "lang": "pt"})
        self.assertEqual(response.status_code, 503)

    def test_dictionary_validation(self):
        self.assertEqual(self.client.get("/api/dictionary/", {"word": "", "lang": "pt"}).status_code, 400)
        self.assertEqual(self.client.get("/api/dictionary/", {"word": "casa", "lang": "xx"}).status_code, 400)
        self.assertEqual(self.client.get("/api/dictionary/", {"word": "uma frase longa demais aqui", "lang": "pt"}).status_code, 400)

    @patch("Backend.word_lookup._get_json")
    def test_translation(self, fetch):
        fetch.return_value = {
            "responseStatus": 200,
            "responseData": {"translatedText": "A baleia era branca."},
            "matches": [{"translation": "A baleia era branca."}, {"translation": "P. A baleia era branca"}, {"translation": "A baleia branca"}],
        }
        response = self.client.post("/api/translate/", {"text": "The whale was white.", "source": "en", "target": "pt-BR"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["translation"], "A baleia era branca.")
        self.assertEqual(response.data["alternatives"], ["A baleia branca"])
        self.assertIn("langpair=en%7Cpt-BR", fetch.call_args.args[0])

    @patch("Backend.word_lookup._get_json")
    def test_single_english_word_uses_the_dictionary_table(self, fetch):
        wikitext = (
            "==English==\n===Noun===\n====Translations====\n"
            "* Portuguese: {{t+|pt|alvorecer}}, {{t+|pt|alvorada|f}}, {{t|pt|aurora}}\n* Spanish: {{t+|es|alba}}\n"
            "==Middle English==\n* Portuguese: {{t|pt|ignorada}}\n"
        )
        fetch.side_effect = by_url([("en.wiktionary.org/w/api.php", {"parse": {"wikitext": wikitext}}), MEMORY_DOWN])
        response = self.client.post("/api/translate/", {"text": "dawn", "source": "en", "target": "pt-BR"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["translation"], response.data["alternatives"]), ("alvorecer", ["alvorada", "aurora"]))
        self.assertEqual(response.data["provider"], "Wiktionary")

    @patch("Backend.word_lookup._get_json")
    def test_single_word_into_english_follows_the_main_spelling(self, fetch):
        fetch.side_effect = by_url([
            ("definition/ef%C3%AAmero", {"pt": [{"partOfSpeech": "Adjective", "definitions": [{"definition": "Brazilian Portuguese standard spelling of <a>efémero</a>."}]}]}),
            ("definition/ef%C3%A9mero", {"pt": [{"partOfSpeech": "Adjective", "definitions": [{"definition": "ephemeral; fleeting (lasting a short time)"}]}]}),
            MEMORY_DOWN,
        ])
        response = self.client.post("/api/translate/", {"text": "efêmero", "source": "pt-BR", "target": "en"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["translation"], response.data["alternatives"]), ("ephemeral", ["fleeting"]))

    @patch("Backend.word_lookup._get_json")
    def test_word_missing_from_the_dictionary_falls_back_to_memory(self, fetch):
        fetch.side_effect = by_url([("mymemory", {"responseStatus": 200, "responseData": {"translatedText": "amanhecer"}, "matches": []})])
        response = self.client.post("/api/translate/", {"text": "Sunrise", "source": "en", "target": "pt-BR"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["translation"], response.data["provider"]), ("amanhecer", "MyMemory"))

    def test_translation_validation(self):
        post = lambda data: self.client.post("/api/translate/", data, format="json").status_code  # noqa: E731
        self.assertEqual(post({"text": "oi", "source": "pt-BR", "target": "pt-BR"}), 400)
        self.assertEqual(post({"text": "oi", "source": "pt-BR", "target": "klingon"}), 400)
        self.assertEqual(post({"text": "", "source": "en", "target": "pt-BR"}), 400)
        self.assertEqual(post({"text": "a" * 501, "source": "en", "target": "pt-BR"}), 400)


class WordNoteTests(APITestCase):
    def test_word_note_kind(self):
        user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        LibraryEntry.objects.create(user=user, book=book, status=LibraryEntry.Status.READING)
        self.client.force_authenticate(user=user)
        response = self.client.post("/api/reading-notes/", {"book": book.id, "kind": "WORD", "text": "saudade — lembrança", "page": 3}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["kind"], "WORD")


class ConnectionReuseTests(APITestCase):
    """A conexão HTTPS volta para o pool e é reaproveitada; uma conexão ociosa que o servidor fechou é trocada."""

    def setUp(self):
        word_lookup._idle.clear()

    def tearDown(self):
        word_lookup._idle.clear()

    @staticmethod
    def response(status=200, body=b"{}", will_close=False):
        answer = MagicMock(status=status, will_close=will_close)
        answer.read.return_value = body
        answer.getheader.return_value = None
        return answer

    @patch("Backend.word_lookup.http.client.HTTPSConnection")
    def test_reuses_the_open_connection(self, connection_class):
        connection = connection_class.return_value
        connection.getresponse.side_effect = [self.response(body=b'{"a": 1}'), self.response(body=b'{"b": 2}')]
        self.assertEqual(word_lookup._get_json("https://en.wiktionary.org/x"), {"a": 1})
        self.assertEqual(word_lookup._get_json("https://en.wiktionary.org/y"), {"b": 2})
        self.assertEqual(connection_class.call_count, 1)

    @patch("Backend.word_lookup.http.client.HTTPSConnection")
    def test_stale_connection_is_replaced(self, connection_class):
        stale, fresh = MagicMock(), MagicMock()
        stale.getresponse.side_effect = http.client.RemoteDisconnected("fechada")
        fresh.getresponse.return_value = self.response(body=b'{"ok": true}')
        word_lookup._idle["en.wiktionary.org"] = [stale]
        connection_class.return_value = fresh
        self.assertEqual(word_lookup._get_json("https://en.wiktionary.org/x"), {"ok": True})
        stale.close.assert_called_once()

    def test_only_known_hosts(self):
        with self.assertRaises(word_lookup.WordLookupError):
            word_lookup._get_json("https://example.com/x")
        with self.assertRaises(word_lookup.WordLookupError):
            word_lookup._get_json("http://en.wiktionary.org/x")

    @patch("Backend.word_lookup.http.client.HTTPSConnection")
    def test_not_found_and_timeout(self, connection_class):
        connection_class.return_value.getresponse.return_value = self.response(status=404)
        with self.assertRaises(word_lookup.NotFound):
            word_lookup._get_json("https://pt.wiktionary.org/x")
        connection_class.return_value.getresponse.return_value = self.response(status=429)
        with self.assertRaisesRegex(word_lookup.WordLookupError, "Muitas consultas"):
            word_lookup._get_json("https://pt.wiktionary.org/x")
        connection_class.return_value.getresponse.side_effect = TimeoutError()
        with self.assertRaises(word_lookup.WordLookupError):
            word_lookup._get_json("https://pt.wiktionary.org/x")
