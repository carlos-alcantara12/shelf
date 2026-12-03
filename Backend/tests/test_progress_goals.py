from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from Backend.models import Book, ReadingActivity

User = get_user_model()


class ProgressGoalsTests(APITestCase):
    """Metas (diária e anual) e a sequência de dias que a tela de progresso usa."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=412)
        self.client.force_authenticate(user=self.user)

    def read(self, days_ago, pages=10, books=0):
        activity = ReadingActivity.objects.create(user=self.user, book=self.book, pages_read=pages, books_completed=books)
        ReadingActivity.objects.filter(pk=activity.pk).update(recorded_at=timezone.now() - timedelta(days=days_ago))

    def test_goal_has_yearly_books_and_partial_update(self):
        self.assertEqual(self.client.get("/api/reading-goal/").data, {"target_minutes": 30, "target_books_year": 12})
        response = self.client.patch("/api/reading-goal/", {"target_books_year": 24}, format="json")
        self.assertEqual(response.data, {"target_minutes": 30, "target_books_year": 24})
        response = self.client.patch("/api/reading-goal/", {"target_minutes": 45}, format="json")
        self.assertEqual(response.data, {"target_minutes": 45, "target_books_year": 24})

    def test_goal_rejects_invalid_values(self):
        for payload in ({"target_books_year": 0}, {"target_books_year": 400}, {"target_books_year": True}, {}):
            self.assertEqual(self.client.patch("/api/reading-goal/", payload, format="json").status_code, 400, payload)

    def test_streak_keeps_counting_until_today_ends(self):
        for days_ago in (1, 2, 3, 7, 8):
            self.read(days_ago)
        streak = self.client.get("/api/reading-stats/?period=week").data["streak"]
        self.assertEqual(streak, {"current": 3, "best": 3, "read_today": False})

        self.read(0)
        streak = self.client.get("/api/reading-stats/?period=week").data["streak"]
        self.assertEqual(streak, {"current": 4, "best": 4, "read_today": True})

    def test_streak_breaks_after_a_missed_day(self):
        self.read(2)
        self.read(3)
        streak = self.client.get("/api/reading-stats/?period=week").data["streak"]
        self.assertEqual(streak["current"], 0)
        self.assertEqual(streak["best"], 2)

    def test_year_books_counts_only_this_year(self):
        self.read(0, books=2)
        self.read(400, books=5)
        self.assertEqual(self.client.get("/api/reading-stats/?period=month").data["year_books"], 2)
