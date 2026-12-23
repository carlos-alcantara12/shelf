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
        base = {"goal_unit": "MINUTES", "target_minutes": 30, "target_pages": 20, "target_books_year": 12}
        self.assertEqual(self.client.get("/api/reading-goal/").data, base)
        response = self.client.patch("/api/reading-goal/", {"target_books_year": 24}, format="json")
        self.assertEqual(response.data, {**base, "target_books_year": 24})
        response = self.client.patch("/api/reading-goal/", {"target_minutes": 45}, format="json")
        self.assertEqual(response.data, {**base, "target_minutes": 45, "target_books_year": 24})

    def test_goal_can_be_measured_in_pages(self):
        response = self.client.patch("/api/reading-goal/", {"goal_unit": "PAGES", "target_pages": 35}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data["goal_unit"], response.data["target_pages"]), ("PAGES", 35))
        # Trocar a unidade não apaga a meta em minutos: dá para voltar sem redigitar.
        self.assertEqual(response.data["target_minutes"], 30)

    def test_goal_rejects_invalid_values(self):
        for payload in ({"target_books_year": 0}, {"target_books_year": 400}, {"target_books_year": True}, {},
                        {"goal_unit": "HOURS"}, {"target_pages": 0}, {"target_pages": 5000}):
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

    def test_trend_lists_last_periods_with_average_and_best(self):
        self.read(0, pages=30)
        self.read(7, pages=50)  # semana passada
        self.read(14, pages=10)  # duas semanas atrás
        data = self.client.get("/api/reading-stats/?trend=week&count=4").data
        self.assertEqual([row["offset"] for row in data["periods"]], [-3, -2, -1, 0])
        self.assertEqual([row["pages"] for row in data["periods"]], [0, 10, 50, 30])
        self.assertTrue(data["periods"][-1]["is_current"])
        # A média usa só as semanas fechadas: (0 + 10 + 50) / 3.
        self.assertEqual(data["average"]["pages"], 20.0)
        self.assertEqual(data["best"]["pages"], -1)
        self.assertIsNone(data["best"]["books"])

    def test_trend_by_year_and_validation(self):
        self.read(0, pages=12, books=1)
        data = self.client.get("/api/reading-stats/?trend=year").data
        self.assertEqual(len(data["periods"]), 5)
        self.assertEqual(data["periods"][-1]["label"], str(timezone.localdate().year))
        self.assertEqual(data["periods"][-1]["books"], 1)
        self.assertEqual(self.client.get("/api/reading-stats/?trend=day").status_code, 400)
        self.assertEqual(self.client.get("/api/reading-stats/?trend=week&count=1").status_code, 400)
        self.assertEqual(self.client.get("/api/reading-stats/?trend=week&count=x").status_code, 400)
