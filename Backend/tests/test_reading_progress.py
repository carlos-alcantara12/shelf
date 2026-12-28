from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, ReadingActivity, ReadingSession

User = get_user_model()


class ReadingProgressTests(APITestCase):
    """Leituras acompanhadas na tela de progresso: adicionar, remover e números por livro."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-456")
        self.dune = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.emma = Book.objects.create(title="Emma", author="Jane Austen", total_pages=300)
        self.done = Book.objects.create(title="Ubik", author="Philip K. Dick", total_pages=200)
        self.reading = LibraryEntry.objects.create(user=self.user, book=self.dune, status=LibraryEntry.Status.READING, pages_read=100)
        self.wish = LibraryEntry.objects.create(user=self.user, book=self.emma, status=LibraryEntry.Status.WANT_TO_READ)
        self.read = LibraryEntry.objects.create(user=self.user, book=self.done, status=LibraryEntry.Status.READ, pages_read=200)
        self.foreign = LibraryEntry.objects.create(user=self.other, book=self.dune, status=LibraryEntry.Status.READING)
        self.client.force_authenticate(user=self.user)

    def track(self, entry):
        return self.client.post("/api/reading-progress/", {"entry": entry.id}, format="json")

    def test_candidates_exclude_finished_books_and_tracked_ones(self):
        data = self.client.get("/api/reading-progress/").data
        self.assertEqual(data["books"], [])
        self.assertEqual({item["entry"] for item in data["candidates"]}, {self.reading.id, self.wish.id})

        self.track(self.reading)
        data = self.client.get("/api/reading-progress/").data
        self.assertEqual([item["entry"] for item in data["books"]], [self.reading.id])
        self.assertEqual([item["entry"] for item in data["candidates"]], [self.wish.id])

    def test_logging_pages_in_the_library_shows_the_book_in_progress(self):
        response = self.client.patch(f"/api/library/{self.reading.id}/", {"pages_read": 130}, format="json")
        self.assertEqual(response.status_code, 200)
        book = self.client.get("/api/reading-progress/?period=week").data["books"][0]
        self.assertEqual(book["entry"], self.reading.id)
        self.assertEqual(book["period"]["pages"], 30)

    def test_correcting_a_typo_takes_the_extra_pages_back(self):
        self.client.patch(f"/api/library/{self.reading.id}/", {"pages_read": 130}, format="json")
        self.client.patch(f"/api/library/{self.reading.id}/", {"pages_read": 400 - 1}, format="json")  # digitou errado
        self.client.patch(f"/api/library/{self.reading.id}/", {"pages_read": 140}, format="json")  # corrigiu
        book = self.client.get("/api/reading-progress/?period=week").data["books"][0]
        self.assertEqual(book["period"]["pages"], 40)
        self.assertEqual(self.client.get("/api/reading-stats/?period=week").data["totals"]["pages"], 40)

    def test_starting_page_of_a_new_book_is_not_reading_of_the_week(self):
        self.track(self.wish)
        self.client.patch(f"/api/library/{self.wish.id}/", {"pages_read": 120, "baseline": True}, format="json")
        self.wish.refresh_from_db()
        self.assertEqual(self.wish.pages_read, 120)
        book = next(item for item in self.client.get("/api/reading-progress/").data["books"] if item["entry"] == self.wish.id)
        self.assertEqual(book["period"]["pages"], 0)
        # Depois do primeiro registro de páginas, "baseline" não apaga mais leitura de verdade.
        self.client.patch(f"/api/library/{self.wish.id}/", {"pages_read": 140}, format="json")
        self.client.patch(f"/api/library/{self.wish.id}/", {"pages_read": 200, "baseline": True}, format="json")
        book = next(item for item in self.client.get("/api/reading-progress/").data["books"] if item["entry"] == self.wish.id)
        self.assertEqual(book["period"]["pages"], 80)

    def test_starting_page_from_the_shelf_tracks_the_book_without_counting_it(self):
        # "Já comecei" na estante: o livro não foi acompanhado antes; a página informada é só o ponto de partida.
        self.client.patch(f"/api/library/{self.wish.id}/", {"pages_read": 60, "status": "READING", "baseline": True}, format="json")
        self.wish.refresh_from_db()
        self.assertIsNotNone(self.wish.tracked_at)
        self.client.patch(f"/api/library/{self.wish.id}/", {"pages_read": 90}, format="json")
        book = next(item for item in self.client.get("/api/reading-progress/").data["books"] if item["entry"] == self.wish.id)
        self.assertEqual(book["period"]["pages"], 30)

    def test_tracking_a_wishlist_book_starts_reading_it(self):
        self.assertEqual(self.track(self.wish).status_code, 201)
        self.wish.refresh_from_db()
        self.assertEqual(self.wish.status, LibraryEntry.Status.READING)
        self.assertIsNotNone(self.wish.tracked_at)

    def test_cannot_track_finished_or_foreign_books(self):
        self.assertEqual(self.track(self.read).status_code, 400)
        self.assertEqual(self.track(self.foreign).status_code, 400)
        self.assertEqual(self.client.post("/api/reading-progress/", {"entry": "1"}, format="json").status_code, 400)

    def test_untrack_keeps_history(self):
        self.track(self.reading)
        ReadingActivity.objects.create(user=self.user, book=self.dune, pages_read=20)
        self.assertEqual(self.client.delete(f"/api/reading-progress/{self.reading.id}/").status_code, 204)
        self.assertEqual(self.client.get("/api/reading-progress/").data["books"], [])
        self.assertEqual(ReadingActivity.objects.filter(book=self.dune).count(), 1)
        self.assertEqual(self.client.delete(f"/api/reading-progress/{self.foreign.id}/").status_code, 400)

    def test_book_numbers_for_the_period_pace_and_eta(self):
        self.track(self.reading)
        now = timezone.now()
        ReadingActivity.objects.create(user=self.user, book=self.dune, pages_read=28)
        old = ReadingActivity.objects.create(user=self.user, book=self.dune, pages_read=50)
        ReadingActivity.objects.filter(pk=old.pk).update(recorded_at=now - timedelta(days=40))
        ReadingActivity.objects.create(user=self.other, book=self.dune, pages_read=99)
        ReadingSession.objects.create(user=self.user, book=self.dune, started_at=now, ended_at=now, duration_seconds=1800)

        book = self.client.get("/api/reading-progress/?period=week").data["books"][0]
        self.assertEqual(book["percent"], 25)
        self.assertEqual(book["remaining"], 300)
        self.assertEqual(book["period"], {"pages": 28, "minutes": 30, "sessions": 1, "days_active": 1})
        self.assertEqual(book["pace_per_day"], 2.0)  # 28 páginas em 14 dias
        self.assertEqual(book["eta_days"], 150)
        self.assertEqual(book["days_since_last"], 0)

    def test_compares_each_book_with_itself_in_the_previous_period(self):
        self.track(self.reading)
        now = timezone.now()
        last_week = ReadingActivity.objects.create(user=self.user, book=self.dune, pages_read=15)
        ReadingActivity.objects.filter(pk=last_week.pk).update(recorded_at=now - timedelta(days=7))  # mesmo dia da semana passada
        old = ReadingActivity.objects.create(user=self.user, book=self.dune, pages_read=50)
        ReadingActivity.objects.filter(pk=old.pk).update(recorded_at=now - timedelta(days=40))
        # Leitura de livro não acompanhado não entra na base de comparação.
        ReadingActivity.objects.create(user=self.user, book=self.emma, pages_read=70)

        book = self.client.get("/api/reading-progress/?period=week").data["books"][0]
        self.assertEqual(book["before_pages"], 15)
        self.assertEqual(book["period"]["pages"], 0)
        # Uma semana para trás: a semana passada vira o período e a anterior a ela, a base.
        book = self.client.get("/api/reading-progress/?period=week&offset=-1").data["books"][0]
        self.assertEqual(book["period"]["pages"], 15)
        self.assertEqual(book["before_pages"], 0)

    def test_validates_period(self):
        self.assertEqual(self.client.get("/api/reading-progress/?period=day").status_code, 400)
        self.assertEqual(self.client.get("/api/reading-progress/?period=week&offset=2").status_code, 400)

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/reading-progress/").status_code, 401)
        self.assertEqual(self.client.post("/api/reading-progress/", {"entry": self.reading.id}, format="json").status_code, 401)
        self.assertEqual(self.client.delete(f"/api/reading-progress/{self.reading.id}/").status_code, 401)

    def test_other_users_tracking_is_never_changed(self):
        self.track(self.foreign)
        self.client.delete(f"/api/reading-progress/{self.foreign.id}/")
        self.foreign.refresh_from_db()
        self.assertIsNone(self.foreign.tracked_at)

    def test_accidental_timer_tap_is_not_reading(self):
        self.track(self.reading)
        now = timezone.now()
        ReadingSession.objects.create(user=self.user, book=self.dune, started_at=now, ended_at=now, duration_seconds=12)
        book = self.client.get("/api/reading-progress/?period=week").data["books"][0]
        self.assertIsNone(book["days_since_last"])
        self.assertEqual(book["period"]["minutes"], 0)
        stats = self.client.get("/api/reading-stats/?period=week").data
        self.assertFalse(stats["streak"]["read_today"])
