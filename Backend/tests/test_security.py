"""Testes de segurança: autorização entre usuários, integridade do catálogo, limites de uso e configuração."""

import os
import subprocess
import sys
from pathlib import Path
from unittest import mock

from django.conf import global_settings, settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.settings import api_settings
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from Backend import external_books
from Backend.external_books import ExternalBookCatalogError
from Backend.models import (
    Book,
    LibraryEntry,
    ReadingTask,
    Review,
    SharedLibrary,
    SharedLibraryMembership,
)

User = get_user_model()
BACKEND_DIR = Path(__file__).resolve().parent.parent
STRONG_PASSWORD = "Safe-password-123"


def make_user(name):
    return User.objects.create_user(username=name, email=f"{name}@example.com", password=STRONG_PASSWORD)


class AuthenticationRequiredTests(APITestCase):
    """Todo endpoint fora da lista pública exige login."""

    PUBLIC = {
        "health", "register", "token_obtain_pair", "token_refresh",
        "diagnostic-questions", "diagnostic-next", "diagnostic-evaluate", "diagnostic-recommendations",
        "diagnostic-book-cover",
    }

    def test_private_endpoints_reject_anonymous_requests(self):
        names = [
            "book-list", "library-entry-list", "review-list", "reading-task-list", "trending-list",
            "shared-library-list", "shared-book-list", "shared-reading-list", "shared-invitation-list",
            "shared-removal-request-list", "current-user", "mailbox", "reading-stats", "reading-goal",
            "reading-session-current", "diagnostic-profile", "book-discovery",
        ]
        for name in names:
            with self.subTest(endpoint=name):
                self.assertEqual(self.client.get(reverse(name)).status_code, status.HTTP_401_UNAUTHORIZED)
        for name in ("book-import", "reading-session-action"):
            with self.subTest(endpoint=name):
                args = ["start"] if name == "reading-session-action" else []
                self.assertEqual(self.client.post(reverse(name, args=args), {}).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_every_registered_route_is_private_unless_explicitly_public(self):
        """Falha se alguém publicar uma rota nova com AllowAny sem atualizar a lista pública."""
        from django.urls import get_resolver

        def walk(patterns):
            for pattern in patterns:
                if hasattr(pattern, "url_patterns"):
                    yield from walk(pattern.url_patterns)
                else:
                    yield pattern

        open_routes = set()
        for pattern in walk(get_resolver().url_patterns):
            view_class = getattr(pattern.callback, "cls", None) or getattr(pattern.callback, "view_class", None)
            permissions = getattr(view_class, "permission_classes", None) or []
            if any(getattr(item, "__name__", "") == "AllowAny" for item in permissions):
                open_routes.add(pattern.name)
        self.assertLessEqual(open_routes - {"admin"}, self.PUBLIC)


class CrossUserIsolationTests(APITestCase):
    """Um usuário nunca enxerga nem altera dados pessoais de outro (IDOR)."""

    def setUp(self):
        self.alice = make_user("alice")
        self.mallory = make_user("mallory")
        self.book = Book.objects.create(title="Dune", author="Frank Herbert", total_pages=412)
        self.entry = LibraryEntry.objects.create(user=self.alice, book=self.book, status=LibraryEntry.Status.READ, pages_read=412)
        self.review = Review.objects.create(user=self.alice, book=self.book, rating=5, comment="Ótimo")
        self.task = ReadingTask.objects.create(user=self.alice, book=self.book, title="Ler o capítulo 1")
        self.library = SharedLibrary.objects.create(name="Clube da Alice", owner=self.alice)
        SharedLibraryMembership.objects.create(shared_library=self.library, user=self.alice)
        self.client.force_authenticate(user=self.mallory)

    def test_personal_resources_are_invisible_and_immutable_for_other_users(self):
        targets = [
            ("library-entry-detail", self.entry.pk, {"pages_read": 1}),
            ("review-detail", self.review.pk, {"comment": "invadido"}),
            ("reading-task-detail", self.task.pk, {"completed": True}),
            ("shared-library-detail", self.library.pk, {"name": "invadida"}),
        ]
        for name, pk, patch in targets:
            url = reverse(name, args=[pk])
            with self.subTest(resource=name):
                self.assertEqual(self.client.get(url).status_code, status.HTTP_404_NOT_FOUND)
                self.assertEqual(self.client.patch(url, patch, format="json").status_code, status.HTTP_404_NOT_FOUND)
                self.assertEqual(self.client.delete(url).status_code, status.HTTP_404_NOT_FOUND)

        self.entry.refresh_from_db()
        self.assertEqual(self.entry.pages_read, 412)
        self.assertTrue(Review.objects.filter(pk=self.review.pk).exists())
        self.assertTrue(ReadingTask.objects.filter(pk=self.task.pk).exists())
        self.assertTrue(SharedLibrary.objects.filter(pk=self.library.pk).exists())

    def test_library_move_and_swap_reject_other_users_entries(self):
        mine = LibraryEntry.objects.create(
            user=self.mallory, book=Book.objects.create(title="B", author="A"), status=LibraryEntry.Status.WANT_TO_READ
        )
        self.assertEqual(
            self.client.patch(reverse("library-entry-move", args=[self.entry.pk]), {"shelf": 0, "position": 0}, format="json").status_code,
            status.HTTP_404_NOT_FOUND,
        )
        response = self.client.patch(reverse("library-entry-swap", args=[mine.pk]), {"target_entry_id": self.entry.pk}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_lists_never_leak_other_users_rows(self):
        for name in ("library-entry-list", "review-list", "reading-task-list", "shared-library-list"):
            with self.subTest(list=name):
                self.assertEqual(self.client.get(reverse(name)).data["count"], 0)

    def test_cannot_start_session_on_other_users_book(self):
        self.assertEqual(
            self.client.post(reverse("reading-session-action", args=["start"]), {"book": self.book.pk}, format="json").status_code, 400
        )

    def test_cannot_add_book_to_shared_library_without_membership(self):
        response = self.client.post(
            reverse("shared-book-list"), {"shared_library_id": self.library.pk, "book_id": self.book.pk}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_cannot_invite_from_library_one_does_not_own(self):
        SharedLibraryMembership.objects.create(shared_library=self.library, user=self.mallory)
        victim = make_user("victim")
        response = self.client.post(
            reverse("shared-invitation-list"),
            {"shared_library_id": self.library.pk, "recipient_username": victim.username},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_catalog_is_read_only_for_regular_users(self):
        url = reverse("book-detail", args=[self.book.pk])
        self.assertEqual(self.client.patch(url, {"title": "Hackeado"}, format="json").status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.delete(url).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.put(url, {"title": "x", "author": "y"}, format="json").status_code, status.HTTP_403_FORBIDDEN)


class AccountSecurityTests(APITestCase):
    def test_registration_ignores_privilege_fields(self):
        response = self.client.post(
            reverse("register"),
            {"username": "novo", "email": "novo@example.com", "password": STRONG_PASSWORD,
             "is_staff": True, "is_superuser": True, "is_active": True},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(username="novo")
        self.assertFalse(user.is_staff or user.is_superuser)
        self.assertNotIn("password", response.data)

    def test_registration_rejects_weak_passwords(self):
        for password in ("12345678", "password", "abc"):
            with self.subTest(password=password):
                response = self.client.post(
                    reverse("register"), {"username": f"u{password}", "email": f"{password}@example.com", "password": password}, format="json"
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    # Os testes usam um hash rápido (config/settings.py); aqui vale o da produção, o padrão do Django.
    @override_settings(PASSWORD_HASHERS=global_settings.PASSWORD_HASHERS)
    def test_password_is_hashed_and_never_returned(self):
        user = make_user("hash")
        self.assertNotEqual(user.password, STRONG_PASSWORD)
        self.assertTrue(user.password.startswith(("pbkdf2_", "argon2", "bcrypt", "scrypt")))
        self.client.force_authenticate(user=user)
        self.assertNotIn("password", self.client.get(reverse("current-user")).data)

    def test_tampered_forged_and_unsigned_tokens_are_rejected(self):
        user = make_user("jwt")
        good = str(AccessToken.for_user(user))
        header, payload, signature = good.split(".")
        forged = [
            f"{header}.{payload}.{signature[:-3]}abc",  # assinatura adulterada
            "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." + payload + ".",  # alg=none
            "lixo.total.aqui",
        ]
        self.assertEqual(self.client.get(reverse("current-user"), HTTP_AUTHORIZATION=f"Bearer {good}").status_code, 200)
        for token in forged:
            with self.subTest(token=token[:20]):
                response = self.client.get(reverse("current-user"), HTTP_AUTHORIZATION=f"Bearer {token}")
                self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_refresh_token_cannot_be_used_as_access_token(self):
        from rest_framework_simplejwt.tokens import RefreshToken

        refresh = str(RefreshToken.for_user(make_user("refresh")))
        response = self.client.get(reverse("current-user"), HTTP_AUTHORIZATION=f"Bearer {refresh}")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_inactive_user_cannot_log_in_or_use_old_token(self):
        user = make_user("inativo")
        token = str(AccessToken.for_user(user))
        user.is_active = False
        user.save()
        self.assertEqual(
            self.client.post(reverse("token_obtain_pair"), {"username": "inativo", "password": STRONG_PASSWORD}).status_code, 401
        )
        self.assertEqual(
            self.client.get(reverse("current-user"), HTTP_AUTHORIZATION=f"Bearer {token}").status_code, status.HTTP_401_UNAUTHORIZED
        )


class RateLimitTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_login_is_rate_limited_against_brute_force(self):
        make_user("brute")
        statuses = [
            self.client.post(reverse("token_obtain_pair"), {"username": "brute", "password": f"errada-{i}"}).status_code
            for i in range(12)
        ]
        self.assertEqual(statuses[:10], [401] * 10)
        self.assertEqual(statuses[10:], [429, 429])

    def test_login_throttle_is_per_client_behind_the_reverse_proxy(self):
        """Atrás do nginx, REMOTE_ADDR é sempre o proxy: sem NUM_PROXIES, um cliente esgota o limite de todos."""
        make_user("proxy")
        rest = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}
        def login(client_ip):
            return self.client.post(
                reverse("token_obtain_pair"), {"username": "proxy", "password": "errada"},
                REMOTE_ADDR="172.18.0.5", HTTP_X_FORWARDED_FOR=client_ip,
            ).status_code

        with override_settings(REST_FRAMEWORK=rest):
            api_settings.reload()
            self.addCleanup(api_settings.reload)
            for _ in range(10):
                login("203.0.113.10")
            self.assertEqual(login("203.0.113.10"), 429)  # o atacante é limitado...
            self.assertEqual(login("203.0.113.99"), 401)  # ...e os demais clientes seguem livres
            # Um X-Forwarded-For forjado pelo cliente não ganha um balde novo: vale o último IP (o do nginx).
            self.assertEqual(login("1.2.3.4, 203.0.113.10"), 429)


class CatalogIntegrityTests(APITestCase):
    """O catálogo `Book` é global: nada que o cliente envia pode contaminá-lo sem verificação."""

    def setUp(self):
        cache.clear()
        self.user = make_user("importer")
        self.client.force_authenticate(user=self.user)

    def forged_import(self):
        return self.client.post(
            reverse("book-import"),
            {
                "provider": "open_library",
                "source_id": "OL45804W",
                "metadata": {
                    "title": "Livro Falso",
                    "author": "Atacante",
                    "synopsis": "Veja https://evil.example/phishing",
                    "cover_url": "https://evil.example/track.gif",
                    "total_pages": 1,
                },
            },
            format="json",
        )

    def test_open_library_import_uses_server_verified_data_not_client_metadata(self):
        verified = {
            "title": "Fantastic Mr Fox", "author": "Roald Dahl", "synopsis": "", "genre": "Fiction",
            "total_pages": 96, "cover_url": "https://covers.openlibrary.org/b/id/1-L.jpg?default=false",
        }
        with mock.patch("Backend.views.get_open_library_work", return_value=verified, create=True):
            response = self.forged_import()
        self.assertIn(response.status_code, (200, 201))
        self.assertEqual(response.data["title"], "Fantastic Mr Fox")
        self.assertFalse(Book.objects.filter(title="Livro Falso").exists())
        self.assertFalse(Book.objects.filter(cover_url__contains="evil.example").exists())

    def test_open_library_import_fails_closed_when_work_cannot_be_verified(self):
        with mock.patch("Backend.views.get_open_library_work", side_effect=ExternalBookCatalogError("indisponível"), create=True):
            response = self.forged_import()
        self.assertEqual(response.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertFalse(Book.objects.filter(title="Livro Falso").exists())

    def test_cover_urls_must_be_https_from_trusted_hosts(self):
        rejected = [
            "javascript:alert(1)", "data:text/html,<script>1</script>", "http://covers.openlibrary.org/b/id/1-L.jpg",
            "https://evil.example/track.gif", "https://covers.openlibrary.org.evil.example/a.jpg",
            "https://user:pass@covers.openlibrary.org/a.jpg", "ftp://covers.openlibrary.org/a.jpg",
        ]
        for index, url in enumerate(rejected):
            with self.subTest(url=url):
                response = self.client.post(
                    reverse("book-list"), {"title": f"T{index}", "author": "A", "cover_url": url}, format="json"
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("cover_url", response.data)
        ok = self.client.post(
            reverse("book-list"),
            {"title": "Legítimo", "author": "A", "cover_url": "https://covers.openlibrary.org/b/id/1-L.jpg"},
            format="json",
        )
        self.assertEqual(ok.status_code, status.HTTP_201_CREATED)

    def test_catalog_creation_is_rate_limited(self):
        codes = [
            self.client.post(reverse("book-list"), {"title": f"Livro {i}", "author": "Autor"}, format="json").status_code
            for i in range(35)
        ]
        self.assertIn(429, codes)
        self.assertEqual(codes[0], 201)


class OutboundRequestTests(SimpleTestCase):
    def test_external_fetch_only_speaks_https(self):
        for url in ("http://openlibrary.org/search.json", "file:///etc/passwd", "ftp://example.com/x", "//example.com"):
            with self.subTest(url=url):
                with mock.patch.object(external_books, "urlopen") as opener:
                    with self.assertRaises(ExternalBookCatalogError):
                        external_books._fetch_json(url)
                    opener.assert_not_called()

    def test_google_volume_id_cannot_escape_the_api_path(self):
        with override_settings(GOOGLE_BOOKS_API_KEY="chave"):
            for bad in ("../../etc/passwd", "abc?x=1", "abc/def", "a b", "", None, "x" * 200):
                with self.subTest(volume=bad):
                    with mock.patch.object(external_books, "urlopen") as opener:
                        with self.assertRaises(ExternalBookCatalogError):
                            external_books.get_google_volume(bad)
                        opener.assert_not_called()


class ProductionSettingsTests(SimpleTestCase):
    """Garante que a configuração de produção falha fechada (executa o settings num processo limpo)."""

    BASE_ENV = {
        "DJANGO_DEBUG": "false",
        "DJANGO_SECRET_KEY": "k" * 60,
        "DJANGO_ALLOWED_HOSTS": "example.com",
        "DJANGO_DB_ENGINE": "django.db.backends.postgresql",
        "DJANGO_DB_NAME": "n", "DJANGO_DB_USER": "u", "DJANGO_DB_PASSWORD": "p", "DJANGO_DB_HOST": "h",
    }

    def load(self, code=None, **overrides):
        env = {key: value for key, value in os.environ.items() if not key.startswith("DJANGO_")}
        env.update(self.BASE_ENV)
        env.update(overrides)
        env["PYTHONPATH"] = str(BACKEND_DIR.parent)  # o cwd (Backend/) já entra no sys.path com -c
        code = code or (
            "import json, config.settings as s;"
            "print(json.dumps({k: getattr(s, k, None) for k in "
            "('DEBUG','SECURE_SSL_REDIRECT','SESSION_COOKIE_SECURE','CSRF_COOKIE_SECURE','SECURE_PROXY_SSL_HEADER')}))"
        )
        return subprocess.run([sys.executable, "-c", code], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, timeout=60)

    def test_valid_production_config_is_secure_by_default(self):
        result = self.load()
        self.assertEqual(result.returncode, 0, result.stderr)
        for expected in ('"DEBUG": false', '"SECURE_SSL_REDIRECT": true', '"SESSION_COOKIE_SECURE": true', '"CSRF_COOKIE_SECURE": true'):
            self.assertIn(expected, result.stdout)
        self.assertIn('"SECURE_PROXY_SSL_HEADER": null', result.stdout)  # não confia em X-Forwarded-Proto sem opt-in

    def test_proxy_count_is_read_from_environment_and_validated(self):
        show = "import config.settings as s; print(s.REST_FRAMEWORK[\"NUM_PROXIES\"])"
        self.assertEqual(self.load(code=show).stdout.strip(), "None")
        self.assertEqual(self.load(code=show, DJANGO_NUM_PROXIES="1").stdout.strip(), "1")
        invalid = self.load(code=show, DJANGO_NUM_PROXIES="muitos")
        self.assertNotEqual(invalid.returncode, 0)
        self.assertIn("ImproperlyConfigured", invalid.stderr)

    def test_production_refuses_to_start_with_unsafe_values(self):
        unsafe = {
            "sem chave": {"DJANGO_SECRET_KEY": ""},
            "chave local": {"DJANGO_SECRET_KEY": "django-insecure-local-development-only"},
            "chave curta": {"DJANGO_SECRET_KEY": "curta"},
            "chave de exemplo": {"DJANGO_SECRET_KEY": "replace-" + "x" * 60},
            "sem hosts": {"DJANGO_ALLOWED_HOSTS": ""},
            "sqlite em produção": {"DJANGO_DB_ENGINE": "django.db.backends.sqlite3"},
            "sem senha do banco": {"DJANGO_DB_PASSWORD": ""},
            "booleano inválido": {"DJANGO_SECURE_SSL_REDIRECT": "talvez"},
        }
        for label, overrides in unsafe.items():
            with self.subTest(case=label):
                result = self.load(**overrides)
                self.assertNotEqual(result.returncode, 0, f"{label}: a configuração deveria ser recusada")
                self.assertIn("ImproperlyConfigured", result.stderr)
