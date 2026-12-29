from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, Reading, ReadingActivity, ReadingNote, ReadingSession

User = get_user_model()


class SessionPauseTests(APITestCase):
    """Sessão cronometrada com pausa: o tempo parado não conta como leitura."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        LibraryEntry.objects.create(user=self.user, book=self.book, status="READING", pages_read=20)
        self.client.force_authenticate(user=self.user)
        self.client.post("/api/reading-sessions/start/", {"book": self.book.id}, format="json")
        # Sessão começada há 30 minutos, para medir o tempo sem esperar.
        ReadingSession.objects.filter(user=self.user).update(started_at=timezone.now() - timedelta(minutes=30))

    def test_paused_time_is_left_out_of_the_duration(self):
        response = self.client.post("/api/reading-sessions/pause/")
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(response.data["active"]["paused_at"])
        # Pausa de 10 minutos.
        ReadingSession.objects.filter(user=self.user).update(paused_at=timezone.now() - timedelta(minutes=10))
        resumed = self.client.post("/api/reading-sessions/resume/").data["active"]
        self.assertIsNone(resumed["paused_at"])
        self.assertAlmostEqual(resumed["paused_seconds"], 600, delta=5)
        session = self.client.post("/api/reading-sessions/stop/").data["session"]
        self.assertAlmostEqual(session["duration_seconds"], 20 * 60, delta=5)

    def test_stopping_while_paused_closes_the_pause_and_pausing_twice_keeps_the_first(self):
        self.client.post("/api/reading-sessions/pause/")
        ReadingSession.objects.filter(user=self.user).update(paused_at=timezone.now() - timedelta(minutes=5))
        first = ReadingSession.objects.get(user=self.user).paused_at
        self.client.post("/api/reading-sessions/pause/")
        self.assertEqual(ReadingSession.objects.get(user=self.user).paused_at, first)
        session = self.client.post("/api/reading-sessions/stop/").data["session"]
        self.assertIsNone(session["paused_at"])
        self.assertAlmostEqual(session["duration_seconds"], 25 * 60, delta=5)

    def test_accidental_session_stays_out_of_the_diary(self):
        ReadingSession.objects.filter(user=self.user).update(started_at=timezone.now() - timedelta(seconds=10))
        self.client.post("/api/reading-sessions/stop/")
        entry = LibraryEntry.objects.get(user=self.user)
        self.assertEqual(self.client.get(f"/api/library/{entry.id}/log/").data["items"], [])

    def test_pause_without_a_session_is_refused(self):
        self.client.post("/api/reading-sessions/stop/")
        self.assertEqual(self.client.post("/api/reading-sessions/pause/").status_code, 400)
        self.assertEqual(self.client.post("/api/reading-sessions/resume/").status_code, 400)

    def test_quote_written_during_the_session_is_kept_as_a_quote(self):
        response = self.client.post(
            "/api/reading-notes/", {"book": self.book.id, "page": 21, "kind": "QUOTE", "text": "O medo mata a mente."}, format="json"
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(ReadingNote.objects.get().kind, "QUOTE")
        self.assertIsNone(ReadingSession.objects.get(user=self.user).ended_at)

    def test_verse_keeps_its_line_breaks(self):
        verse = "Minha terra tem palmeiras,\nOnde canta o Sabiá;"
        response = self.client.post("/api/reading-notes/", {"book": self.book.id, "page": 3, "kind": "VERSE", "text": verse}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["kind"], "VERSE")
        self.assertEqual(ReadingNote.objects.get().text, verse)

    def test_unknown_note_kind_is_refused(self):
        response = self.client.post("/api/reading-notes/", {"book": self.book.id, "kind": "POEMA", "text": "x"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_session_keeps_its_page_goal(self):
        self.client.post("/api/reading-sessions/stop/")
        refused = self.client.post("/api/reading-sessions/start/", {"book": self.book.id, "target_pages": 0}, format="json")
        self.assertEqual(refused.status_code, 400)
        response = self.client.post("/api/reading-sessions/start/", {"book": self.book.id, "target_pages": 20}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["active"]["target_pages"], 20)
        self.assertEqual(response.data["active"]["start_page"], 20)


class DiscardSessionTests(APITestCase):
    """Descartar a sessão: aberta por engano ou encerrada sem querer, o tempo não entra na leitura."""

    def setUp(self):
        self.user = User.objects.create_user(username="leitor", email="d@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        LibraryEntry.objects.create(user=self.user, book=self.book, status="READING", pages_read=20)
        self.client.force_authenticate(user=self.user)
        self.session_id = self.client.post("/api/reading-sessions/start/", {"book": self.book.id}, format="json").data["active"]["id"]
        ReadingSession.objects.filter(pk=self.session_id).update(started_at=timezone.now() - timedelta(minutes=30))

    def test_discarding_the_open_session_keeps_its_notes_and_counts_no_time(self):
        self.client.post("/api/reading-notes/", {"book": self.book.id, "text": "Ideia boa", "page": 21}, format="json")
        response = self.client.delete(f"/api/reading-sessions/{self.session_id}/")
        self.assertEqual(response.status_code, 204)
        self.assertIsNone(self.client.get("/api/reading-sessions/").data["active"])
        self.assertEqual(self.client.get("/api/reading-stats/?summary=1").data["minutes"], 0)
        self.assertEqual(ReadingNote.objects.filter(user=self.user).count(), 1)

    def test_a_just_ended_session_can_be_discarded_until_its_page_is_saved(self):
        self.client.post("/api/reading-sessions/stop/")
        self.assertEqual(self.client.delete(f"/api/reading-sessions/{self.session_id}/").status_code, 204)
        self.assertEqual(self.client.get("/api/reading-stats/?summary=1").data["minutes"], 0)

    def test_a_session_with_its_page_saved_is_kept(self):
        self.client.post("/api/reading-sessions/stop/")
        self.client.patch(f"/api/reading-sessions/{self.session_id}/", {"end_page": 40}, format="json")
        self.assertEqual(self.client.delete(f"/api/reading-sessions/{self.session_id}/").status_code, 400)
        self.assertTrue(ReadingSession.objects.filter(pk=self.session_id).exists())

    def test_another_readers_session_is_not_found(self):
        other = User.objects.create_user(username="outra", email="o@example.com", password="Safe-password-123")
        self.client.force_authenticate(user=other)
        self.assertEqual(self.client.delete(f"/api/reading-sessions/{self.session_id}/").status_code, 404)
        self.assertTrue(ReadingSession.objects.filter(pk=self.session_id).exists())


class FinishedBooksCountTests(APITestCase):
    """Livros lidos no resumo do perfil: base das patentes e conquistas."""

    def test_rereading_a_book_keeps_it_in_the_finished_count(self):
        user = User.objects.create_user(username="leitora", email="l@example.com", password="Safe-password-123")
        book = Book.objects.create(title="Dom Casmurro", author="Machado de Assis", total_pages=250)
        entry = LibraryEntry.objects.create(user=user, book=book, status="READING", pages_read=0)
        self.client.force_authenticate(user=user)
        self.client.patch(f"/api/library/{entry.id}/", {"pages_read": 250, "status": "READ"}, format="json")
        self.assertEqual(self.client.get("/api/reading-stats/?summary=1").data["books_finished"], 1)
        # Releitura: o livro volta para "Lendo", mas a leitura terminada continua contando, uma vez só.
        self.client.post(f"/api/library/{entry.id}/reread/")
        self.assertEqual(LibraryEntry.objects.get(pk=entry.pk).status, "READING")
        self.assertEqual(self.client.get("/api/reading-stats/?summary=1").data["books_finished"], 1)


class AddWithContextTests(APITestCase):
    """Pôr na estante já com a situação, a página em que está e o total da própria edição."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.client.force_authenticate(user=self.user)

    def add(self, **body):
        return self.client.post("/api/library/", {"book_id": self.book.id, **body}, format="json")

    def test_reading_with_a_page_is_a_starting_point_not_reading_of_the_week(self):
        response = self.add(status="READING", pages_read=120, page_count=432, baseline=True)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["book"]["total_pages"], 432)
        self.assertEqual(response.data["page_count"], 432)
        self.assertFalse(ReadingActivity.objects.filter(pages_read__gt=0).exists())
        entry = LibraryEntry.objects.get()
        self.assertIsNotNone(entry.tracked_at)
        self.assertEqual(Reading.objects.get().status, "READING")
        # O catálogo, que é de todos, fica como estava.
        self.book.refresh_from_db()
        self.assertEqual(self.book.total_pages, 400)

    def test_read_on_arrival_counts_the_book_and_uses_the_edition_total(self):
        response = self.add(status="READ", pages_read=432, page_count=432, baseline=True)
        self.assertEqual(response.status_code, 201, response.data)
        activity = ReadingActivity.objects.get()
        self.assertEqual((activity.pages_read, activity.books_completed), (0, 1))

    def test_pages_beyond_the_edition_total_are_refused(self):
        self.assertEqual(self.add(status="READING", pages_read=300, page_count=250).status_code, 400)

    def test_fixing_the_total_of_a_read_book_keeps_it_read_without_counting_pages(self):
        entry_id = self.add(status="READ", pages_read=400).data["id"]
        response = self.client.patch(f"/api/library/{entry_id}/", {"page_count": 420}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["status"], response.data["pages_read"]), ("READ", 420))
        self.assertEqual(sum(ReadingActivity.objects.values_list("pages_read", flat=True)), 400)

    def test_edition_total_drives_progress_and_does_not_lock_the_catalog(self):
        entry_id = self.add(status="READING", pages_read=0, page_count=500).data["id"]
        self.client.patch(f"/api/library/{entry_id}/", {"pages_read": 450}, format="json")
        progress = self.client.get("/api/reading-progress/").data["books"][0]
        self.assertEqual((progress["book"]["total_pages"], progress["remaining"]), (500, 50))
        # Outra pessoa (ou o admin) pode ajustar o catálogo abaixo das 450 páginas desta edição.
        self.book.total_pages = 410
        self.book.save()

    def test_tracking_a_want_to_read_book_opens_a_reading(self):
        entry_id = self.add(status="WANT_TO_READ").data["id"]
        self.client.post("/api/reading-progress/", {"entry": entry_id}, format="json")
        self.assertEqual(Reading.objects.get().status, "READING")
