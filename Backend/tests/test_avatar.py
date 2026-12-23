import base64

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

User = get_user_model()

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def data_url(mime, raw):
    return f"data:{mime};base64,{base64.b64encode(raw).decode()}"


class AvatarTests(APITestCase):
    """Foto de perfil: só imagem de verdade, pequena, e só na própria conta."""

    def setUp(self):
        self.user = User.objects.create_user(username="reader", email="r@example.com", password="Safe-password-123")
        self.client.force_authenticate(user=self.user)

    def test_set_and_remove_avatar(self):
        response = self.client.patch("/api/auth/me/", {"avatar": data_url("image/jpeg", JPEG)}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(self.client.get("/api/auth/me/").data["avatar"].startswith("data:image/jpeg;base64,"))
        response = self.client.patch("/api/auth/me/", {"avatar": ""}, format="json")
        self.assertIsNone(response.data["avatar"])

    def test_rejects_wrong_type_spoofed_content_and_oversize(self):
        cases = [
            "https://example.com/a.jpg",
            data_url("image/svg+xml", b"<svg onload=alert(1)>"),
            data_url("image/png", JPEG),  # conteúdo não confere com o tipo
            data_url("image/jpeg", b"\xff\xd8\xff" + b"\x00" * (200 * 1024)),
            "data:image/png;base64,***",
            123,
        ]
        for value in cases:
            response = self.client.patch("/api/auth/me/", {"avatar": value}, format="json")
            self.assertEqual(response.status_code, 400, str(value)[:40])
        self.user.refresh_from_db()
        self.assertEqual(self.user.avatar, "")

    def test_png_is_accepted_and_login_required(self):
        self.assertEqual(self.client.patch("/api/auth/me/", {"avatar": data_url("image/png", PNG)}, format="json").status_code, 200)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.patch("/api/auth/me/", {"avatar": ""}, format="json").status_code, 401)
