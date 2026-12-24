from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, ReadingNote, ReadingSession

User = get_user_model()


class SessionPagesTests(APITestCase):
    """Página inicial e final de cada sessão: base do resumo da sessão, das últimas sessões e do ritmo."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=412)
        self.entry = LibraryEntry.objects.create(user=self.user, book=self.book, status="READING", pages_read=40)
        self.client.force_authenticate(user=self.user)

    def finished_session(self, minutes=30, start_page=40, end_page=None, user=None):
        started = timezone.now() - timedelta(minutes=minutes)
        return ReadingSession.objects.create(
            user=user or self.user, book=self.book, started_at=started, ended_at=timezone.now(),
            duration_seconds=minutes * 60, start_page=start_page, end_page=end_page,
        )

    def test_start_remembers_the_page_the_book_was_on(self):
        response = self.client.post("/api/reading-sessions/start/", {"book": self.book.id}, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["active"]["start_page"], 40)
        self.assertIsNone(response.data["active"]["pages"])

    def test_end_page_after_stop_gives_session_pages(self):
        session = self.finished_session()
        response = self.client.patch(f"/api/reading-sessions/{session.id}/", {"end_page": 64}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data["session"]["end_page"], response.data["session"]["pages"]), (64, 24))
        self.assertEqual(response.data["session"]["book_info"]["title"], "Dune")

    def test_end_page_is_validated(self):
        session = self.finished_session()
        for value in (-1, 413, "50", True, None):
            response = self.client.patch(f"/api/reading-sessions/{session.id}/", {"end_page": value}, format="json")
            self.assertEqual(response.status_code, 400, value)

    def test_end_page_needs_a_finished_session(self):
        active = ReadingSession.objects.create(user=self.user, book=self.book, start_page=40)
        response = self.client.patch(f"/api/reading-sessions/{active.id}/", {"end_page": 50}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_cannot_touch_someone_elses_session(self):
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-123")
        session = self.finished_session(user=other)
        response = self.client.patch(f"/api/reading-sessions/{session.id}/", {"end_page": 50}, format="json")
        self.assertEqual(response.status_code, 404)
        self.assertIsNone(ReadingSession.objects.get(pk=session.id).end_page)

    def test_recent_lists_only_own_real_sessions(self):
        self.finished_session(end_page=60)
        ReadingSession.objects.create(  # curta demais: não é sessão de leitura
            user=self.user, book=self.book, ended_at=timezone.now(), duration_seconds=5,
        )
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-123")
        self.finished_session(user=other)
        recent = self.client.get("/api/reading-sessions/?recent=5").data["recent"]
        self.assertEqual(len(recent), 1)
        self.assertEqual((recent[0]["pages"], recent[0]["book_info"]["id"]), (20, self.book.id))
        for value in ("0", "99", "x"):
            self.assertEqual(self.client.get(f"/api/reading-sessions/?recent={value}").status_code, 400)

    def test_period_report_counts_sessions_notes_and_pace(self):
        self.finished_session(minutes=60, start_page=40, end_page=70)  # 30 páginas em 1 h
        self.finished_session(minutes=30)  # sem página final: conta a sessão, fica fora do ritmo
        ReadingNote.objects.create(user=self.user, book=self.book, text="Medo mata a mente.")
        totals = self.client.get("/api/reading-stats/?period=week").data["totals"]
        self.assertEqual(totals["sessions"], 2)
        self.assertEqual(totals["notes"], 1)
        self.assertEqual(totals["pages_per_hour"], 30)
        self.assertEqual(totals["active_days"], 1)

    def test_summary_counts_the_whole_history_of_the_reader_only(self):
        self.finished_session(minutes=60)
        self.finished_session(minutes=20)
        ReadingSession.objects.create(  # curta demais: entra no tempo, não conta como sessão
            user=self.user, book=self.book, ended_at=timezone.now(), duration_seconds=10,
        )
        ReadingNote.objects.create(user=self.user, book=self.book, text="Medo mata a mente.")
        LibraryEntry.objects.create(user=self.user, book=Book.objects.create(title="Emma", author="Austen", total_pages=300), status="READ", pages_read=300)
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-123")
        self.finished_session(minutes=90, user=other)
        data = self.client.get("/api/reading-stats/?summary=1").data
        self.assertEqual((data["sessions"], data["minutes"], data["average_session_minutes"]), (2, 80, 40))
        self.assertEqual((data["notes"], data["books_finished"], data["active_days"]), (1, 1, 1))
        self.assertEqual(data["streak"]["current"], 1)

class FavoriteBooksTests(APITestCase):
    """Até três livros favoritos no perfil, só da própria estante."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.client.force_authenticate(user=self.user)
        self.entries = [
            LibraryEntry.objects.create(user=self.user, book=Book.objects.create(title=f"Livro {n}", author="A"), status="READING")
            for n in range(4)
        ]

    def test_marks_up_to_three_and_unmarks(self):
        for entry in self.entries[:3]:
            response = self.client.post(f"/api/library/{entry.id}/favorite/")
            self.assertEqual(response.status_code, 200)
            self.assertIsNotNone(response.data["favorite_at"])
        self.assertEqual(self.client.post(f"/api/library/{self.entries[3].id}/favorite/").status_code, 400)
        self.assertEqual(self.client.post(f"/api/library/{self.entries[0].id}/favorite/").status_code, 200)  # repetir não conta
        response = self.client.delete(f"/api/library/{self.entries[0].id}/favorite/")
        self.assertIsNone(response.data["favorite_at"])
        self.assertEqual(self.client.post(f"/api/library/{self.entries[3].id}/favorite/").status_code, 200)

    def test_cannot_favorite_someone_elses_book(self):
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-123")
        entry = LibraryEntry.objects.create(user=other, book=Book.objects.create(title="Alheio", author="B"), status="READING")
        self.assertEqual(self.client.post(f"/api/library/{entry.id}/favorite/").status_code, 404)
        entry.refresh_from_db()
        self.assertIsNone(entry.favorite_at)
