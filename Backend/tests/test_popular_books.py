from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, TrendingBook

User = get_user_model()


class PopularBooksTests(APITestCase):
    """Mais lidos no Shelf: livros com mais leitores lendo ou já lidos, completados pelos destaques."""

    def setUp(self):
        self.users = [User.objects.create_user(username=f"u{i}", email=f"u{i}@example.com", password="Safe-password-123") for i in range(3)]
        self.dune = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.emma = Book.objects.create(title="Emma", author="Jane Austen")
        self.ubik = Book.objects.create(title="Ubik", author="Philip K. Dick")
        self.featured = Book.objects.create(title="Iracema", author="José de Alencar")
        TrendingBook.objects.create(book=self.featured, position=0)
        TrendingBook.objects.create(book=self.dune, position=1)
        for user in self.users:
            LibraryEntry.objects.create(user=user, book=self.dune, status=LibraryEntry.Status.READ, pages_read=400)
        for user in self.users[:2]:
            LibraryEntry.objects.create(user=user, book=self.emma, status=LibraryEntry.Status.READING)
        # Só "Quero ler" não é leitura; um leitor só não faz um livro "mais lido".
        for user in self.users:
            LibraryEntry.objects.create(user=user, book=self.ubik, status=LibraryEntry.Status.WANT_TO_READ)
        self.client.force_authenticate(user=self.users[0])

    def test_ranks_by_readers_then_fills_with_featured_books(self):
        results = self.client.get("/api/books/popular/").data["results"]
        self.assertEqual([(item["title"], item["readers"]) for item in results], [("Dune", 3), ("Emma", 2), ("Iracema", None)])

    def test_requires_login(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/books/popular/").status_code, 401)
