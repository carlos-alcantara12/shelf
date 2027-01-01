from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, Reading, ReadingActivity, ReadingNote, ReadingSession, Review

User = get_user_model()


class ReadingHistoryTests(APITestCase):
    """Leituras de um livro: abrem e fecham com a situação na estante, guardam datas e nota, e aceitam releitura."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.client.force_authenticate(user=self.user)
        self.entry = LibraryEntry.objects.get(pk=self.client.post("/api/library/", {"book_id": self.book.id, "status": "WANT_TO_READ"}, format="json").data["id"])

    def patch(self, body):
        return self.client.patch(f"/api/library/{self.entry.id}/", body, format="json")

    def test_starting_and_finishing_opens_and_closes_one_reading(self):
        self.assertFalse(Reading.objects.exists())
        self.patch({"status": "READING", "pages_read": 10})
        reading = Reading.objects.get()
        self.assertEqual((reading.status, reading.started_on, reading.finished_on), ("READING", timezone.localdate(), None))
        self.patch({"status": "PAUSED"})
        self.patch({"status": "READ", "pages_read": 400})
        reading.refresh_from_db()
        self.assertEqual((reading.status, reading.finished_on), ("READ", timezone.localdate()))

    def test_abandoning_closes_the_reading_and_back_to_want_removes_an_open_one(self):
        self.patch({"status": "READING"})
        self.patch({"status": "ABANDONED"})
        self.assertEqual(Reading.objects.get().status, "ABANDONED")
        other = Book.objects.create(title="Emma", author="Jane Austen", total_pages=300)
        entry = self.client.post("/api/library/", {"book_id": other.id, "status": "READING"}, format="json").data["id"]
        self.assertEqual(Reading.objects.filter(entry_id=entry).count(), 1)
        self.client.patch(f"/api/library/{entry}/", {"status": "WANT_TO_READ"}, format="json")
        self.assertFalse(Reading.objects.filter(entry_id=entry).exists())

    def test_reread_keeps_the_finished_reading_and_its_review(self):
        self.patch({"status": "READ", "pages_read": 400})
        Review.objects.create(user=self.user, book=self.book, rating=5)
        response = self.client.post(f"/api/library/{self.entry.id}/reread/")
        self.assertEqual((response.data["status"], response.data["pages_read"]), ("READING", 0))
        self.assertEqual(list(Reading.objects.order_by("pk").values_list("status", flat=True)), ["READ", "READING"])
        self.assertTrue(Review.objects.filter(user=self.user, book=self.book).exists())
        # Só um livro lido ou abandonado pode recomeçar.
        self.assertEqual(self.client.post(f"/api/library/{self.entry.id}/reread/").status_code, 400)

    def test_starting_point_of_a_reread_is_not_counted_as_reading(self):
        self.patch({"status": "READ", "pages_read": 400})
        self.client.post(f"/api/library/{self.entry.id}/reread/")
        before = ReadingActivity.objects.filter(pages_read__gt=0).count()
        self.patch({"pages_read": 50, "baseline": True})
        self.assertEqual(ReadingActivity.objects.filter(pages_read__gt=0).count(), before)
        self.patch({"pages_read": 80})
        self.assertEqual(ReadingActivity.objects.filter(pages_read__gt=0).latest("pk").pages_read, 30)

    def test_dates_rating_and_thoughts_are_editable(self):
        self.patch({"status": "READ", "pages_read": 400})
        reading = Reading.objects.get()
        start = timezone.localdate() - timedelta(days=20)
        response = self.client.patch(
            f"/api/readings/{reading.id}/",
            {"started_on": start.isoformat(), "finished_on": (start + timedelta(days=12)).isoformat(), "rating": 3.75, "thoughts": "Lento no meio."},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["rating"], 3.75)
        self.assertEqual(self.client.patch(f"/api/readings/{reading.id}/", {"rating": 3.3}, format="json").status_code, 400)
        self.assertEqual(
            self.client.patch(f"/api/readings/{reading.id}/", {"finished_on": (start - timedelta(days=1)).isoformat()}, format="json").status_code,
            400,
        )
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        self.assertEqual(self.client.patch(f"/api/readings/{reading.id}/", {"finished_on": tomorrow}, format="json").status_code, 400)

    def test_readings_of_other_people_are_invisible(self):
        self.patch({"status": "READING"})
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-456")
        self.client.force_authenticate(user=other)
        data = self.client.get("/api/readings/").data
        self.assertEqual(data["results"] if isinstance(data, dict) else data, [])


class ManualLogTests(APITestCase):
    """Registro feito à mão: dia escolhido, tempo e anotação; o diário lista, corrige e apaga os registros."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.entry = LibraryEntry.objects.create(user=self.user, book=self.book, status=LibraryEntry.Status.READING, pages_read=50)
        self.client.force_authenticate(user=self.user)
        self.yesterday = timezone.localdate() - timedelta(days=1)

    def log(self, body):
        return self.client.patch(f"/api/library/{self.entry.id}/", body, format="json")

    def test_past_day_time_and_note_go_where_the_stats_read_them(self):
        response = self.log({"pages_read": 80, "recorded_on": self.yesterday.isoformat(), "minutes": 45, "note": "Os Fremen!"})
        self.assertEqual(response.status_code, 200, response.data)
        activity = ReadingActivity.objects.get(book=self.book)
        self.assertEqual((activity.pages_read, timezone.localtime(activity.recorded_at).date()), (30, self.yesterday))
        session = ReadingSession.objects.get(book=self.book)
        self.assertEqual((session.duration_seconds, session.start_page, session.end_page), (45 * 60, 50, 80))
        self.assertEqual(timezone.localtime(session.ended_at).date(), self.yesterday)
        self.assertEqual(ReadingNote.objects.get().page, 80)

    def test_future_day_and_bad_minutes_are_refused(self):
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        self.assertEqual(self.log({"pages_read": 60, "recorded_on": tomorrow}).status_code, 400)
        self.assertEqual(self.log({"pages_read": 60, "minutes": 0.5}).status_code, 400)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.pages_read, 50)

    def test_log_lists_edits_and_deletes_entries(self):
        self.log({"pages_read": 80, "minutes": 30})
        items = self.client.get(f"/api/library/{self.entry.id}/log/").data["items"]
        self.assertEqual(sorted(item["kind"] for item in items), ["pages", "session"])
        pages = next(item for item in items if item["kind"] == "pages")
        session = next(item for item in items if item["kind"] == "session")

        # Corrigir de 30 para 20 páginas tira 10 da página atual; mudar o dia move o registro.
        response = self.client.patch(f"/api/reading-log/pages/{pages['id']}/", {"pages": 20, "recorded_on": self.yesterday.isoformat()}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.pages_read, 70)
        self.assertEqual(timezone.localtime(ReadingActivity.objects.get().recorded_at).date(), self.yesterday)

        self.assertEqual(self.client.patch(f"/api/reading-log/session/{session['id']}/", {"minutes": 50}, format="json").data["minutes"], 50)

        self.assertEqual(self.client.delete(f"/api/reading-log/pages/{pages['id']}/").status_code, 204)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.pages_read, 50)
        self.assertEqual(self.client.delete(f"/api/reading-log/session/{session['id']}/").status_code, 204)
        self.assertEqual(self.client.get(f"/api/library/{self.entry.id}/log/").data["items"], [])

    def test_log_edit_rejects_page_counts_out_of_range(self):
        self.log({"pages_read": 80})
        item = ReadingActivity.objects.get()
        for pages in (-1, 10001, 10**19, True, "30"):
            response = self.client.patch(f"/api/reading-log/pages/{item.id}/", {"pages": pages}, format="json")
            self.assertEqual(response.status_code, 400, pages)
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.pages_read, 80)

    def test_finish_record_and_other_peoples_entries_are_protected(self):
        self.log({"pages_read": 400, "status": "READ"})
        finish = ReadingActivity.objects.get(books_completed=1)
        self.assertEqual(self.client.delete(f"/api/reading-log/pages/{finish.id}/").status_code, 400)
        other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-456")
        self.client.force_authenticate(user=other)
        self.assertEqual(self.client.delete(f"/api/reading-log/pages/{finish.id}/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/library/{self.entry.id}/log/").status_code, 404)
