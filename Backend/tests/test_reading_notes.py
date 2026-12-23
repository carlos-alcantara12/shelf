from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from Backend.models import Book, LibraryEntry, ReadingNote

User = get_user_model()


class ReadingNoteTests(APITestCase):
    """Anotações "o que ficou": só do dono, presas a um livro da biblioteca e à página."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.other = User.objects.create_user(username="other", email="o@example.com", password="Safe-password-456")
        self.dune = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=400)
        self.emma = Book.objects.create(title="Emma", author="Jane Austen", total_pages=300)
        LibraryEntry.objects.create(user=self.user, book=self.dune, status=LibraryEntry.Status.READING)
        LibraryEntry.objects.create(user=self.other, book=self.emma, status=LibraryEntry.Status.READING)
        self.client.force_authenticate(user=self.user)

    def create(self, **data):
        return self.client.post("/api/reading-notes/", {"book": self.dune.id, "text": "O medo mata a mente.", **data}, format="json")

    def test_create_and_list_own_notes(self):
        response = self.create(page=12)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual((response.data["book_title"], response.data["page"]), ("Dune", 12))
        ReadingNote.objects.create(user=self.other, book=self.emma, text="alheia")
        notes = self.client.get("/api/reading-notes/").data["results"]
        self.assertEqual([note["text"] for note in notes], ["O medo mata a mente."])

    def test_notes_of_others_are_invisible_and_untouchable(self):
        foreign = ReadingNote.objects.create(user=self.other, book=self.emma, text="alheia")
        self.assertEqual(self.client.get(f"/api/reading-notes/{foreign.id}/").status_code, 404)
        self.assertEqual(self.client.patch(f"/api/reading-notes/{foreign.id}/", {"favorite": True}, format="json").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/reading-notes/{foreign.id}/").status_code, 404)

    def test_rejects_book_outside_library_blank_text_and_page_past_the_end(self):
        self.assertEqual(self.client.post("/api/reading-notes/", {"book": self.emma.id, "text": "x"}, format="json").status_code, 400)
        self.assertEqual(self.create(text="   ").status_code, 400)
        self.assertEqual(self.create(page=999).status_code, 400)

    def test_filters_by_favorite_book_and_search(self):
        first = self.create().data
        self.create(text="Arrakis é deserto")
        self.client.patch(f"/api/reading-notes/{first['id']}/", {"favorite": True}, format="json")
        self.assertEqual(len(self.client.get("/api/reading-notes/?favorite=1").data["results"]), 1)
        self.assertEqual(len(self.client.get("/api/reading-notes/?search=arrakis").data["results"]), 1)
        self.assertEqual(len(self.client.get(f"/api/reading-notes/?book={self.dune.id}").data["results"]), 2)
        self.assertEqual(self.client.get("/api/reading-notes/?book=abc").status_code, 400)

    def test_requires_login(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/reading-notes/").status_code, 401)
