"""Google Books search and normalization for the interactive catalog lookup."""

import hashlib
import json
import logging
import re
import ssl
from datetime import date
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.cache import cache


logger = logging.getLogger(__name__)

GOOGLE_BOOKS_URL = "https://www.googleapis.com/books/v1/volumes"
PAGE_SIZE = 20
PORTUGUESE_LANGUAGE_CODES = {"pt", "por", "pt-br", "pt-pt"}
ENGLISH_LANGUAGE_CODES = {"en", "eng", "en-us", "en-gb"}

# Os catálogos externos classificam por assunto em inglês: buscar "Fantasia" como texto livre traz
# qualquer obra com a palavra no título ou na descrição. Cada gênero do Shelf vira o assunto equivalente.
GENRE_SUBJECTS = {
    "fantasia": "fantasy",
    "ficção científica": "science fiction",
    "mistério": "mystery",
    "suspense": "thriller",
    "terror": "horror",
    "biografia": "biography",
    "romance": "romance",
    "aventura": "adventure",
    "clássicos": "classic literature",
    "drama": "drama",
    "história": "history",
    "poesia": "poetry",
    "filosofia": "philosophy",
    "autoajuda": "self-help",
    "negócios": "business",
    "jovem adulto": "young adult fiction",
    "infantil": "juvenile fiction",
    "humor": "humor",
}
SORTS = {"relevance", "popular", "rating"}
OPEN_LIBRARY_FIELDS = "key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject,first_sentence,readinglog_count,ratings_count,ratings_average,language"


def genre_subject(genre):
    """Assunto em inglês do gênero (ou o próprio texto, se não for um gênero conhecido)."""
    genre = genre.strip()
    return GENRE_SUBJECTS.get(genre.casefold(), genre)


class ExternalBookCatalogError(Exception):
    pass


def is_trusted_cover_url(url):
    """Capa válida: HTTPS, sem credenciais na URL e em um host da lista permitida (settings.COVER_ALLOWED_HOSTS)."""
    try:
        parsed = urlsplit(str(url or ""))
        host = (parsed.hostname or "").lower()
    except ValueError:
        return False
    return parsed.scheme == "https" and not (parsed.username or parsed.password) and host in settings.COVER_ALLOWED_HOSTS


def _catalog_language(value):
    values = value if isinstance(value, (list, tuple, set)) else [value]
    codes = {str(item or "").strip().lower() for item in values if str(item or "").strip()}
    if codes & PORTUGUESE_LANGUAGE_CODES:
        return "pt"
    if codes & ENGLISH_LANGUAGE_CODES:
        return "en"
    return "other" if codes else ""


def _supported_language_results(results):
    # Obras sem idioma informado (comum no Open Library) também entram; só saem as de outros idiomas.
    return [book for book in results if book.get("language") in {"pt", "en", ""}]


def _fetch_json(url, user_agent="Shelf/1.0", timeout=8):
    # Só HTTPS: urlopen aceitaria file:// e ftp://, e as URLs aqui são sempre montadas a partir de constantes.
    if not str(url).startswith("https://"):
        raise ExternalBookCatalogError("Endereço de catálogo inválido.")
    request = Request(url, headers={"Accept": "application/json", "User-Agent": user_agent})
    try:
        with urlopen(request, timeout=timeout) as response:  # nosec B310 - esquema https validado acima
            return json.loads(response.read().decode("utf-8"))
    except URLError as error:
        # Rede com inspeção TLS (firewall que reassina os certificados): a verificação continua ligada; quem
        # administra o ambiente instala a CA da rede (Backend/certs/LEIA-ME.md). Aqui só se diz o motivo.
        if isinstance(getattr(error, "reason", None), ssl.SSLCertVerificationError):
            logger.warning("Catálogo online: certificado HTTPS não reconhecido em %s (%s)", urlsplit(url).hostname, error.reason)
            raise ExternalBookCatalogError(
                "A rede recusou a conexão segura com o catálogo online (certificado não reconhecido). "
                "Mostrando só as obras já cadastradas no Shelf."
            ) from error
        logger.warning("Catálogo online indisponível: %s", error)
        raise ExternalBookCatalogError("Não foi possível consultar o catálogo online agora.") from error
    except (TimeoutError, json.JSONDecodeError) as error:
        logger.warning("Catálogo online sem resposta válida: %s", error)
        raise ExternalBookCatalogError("Não foi possível consultar o catálogo online agora.") from error


def _publication_fields(raw_date):
    raw_date = str(raw_date or "").strip()
    year_match = re.match(r"^(\d{4})", raw_date)
    publication_year = year_match.group(1) if year_match else ""
    publication_date = None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw_date):
            publication_date = date.fromisoformat(raw_date).isoformat()
    except ValueError:
        pass
    return publication_date, publication_year


def normalize_google_volume(volume):
    info = volume.get("volumeInfo") or {}
    title = str(info.get("title") or "").strip()
    if not title:
        return None

    authors = info.get("authors") or []
    author = ", ".join(str(name).strip() for name in authors if str(name).strip()) or "Autor desconhecido"
    categories = info.get("categories") or []
    genre = str(categories[0] if categories else "")[:100]
    image_links = info.get("imageLinks") or {}
    # Do maior para o menor; a miniatura recebe zoom maior e perde o "efeito de página dobrada" (edge=curl).
    cover_url = next(
        (image_links[key] for key in ("extraLarge", "large", "medium", "thumbnail", "smallThumbnail") if image_links.get(key)),
        "",
    )
    cover_url = cover_url.replace("http://", "https://", 1).replace("&edge=curl", "")
    if "zoom=1" in cover_url:
        cover_url = cover_url.replace("zoom=1", "zoom=3", 1)
    publication_date, publication_year = _publication_fields(info.get("publishedDate"))

    return {
        "id": f"google:{volume.get('id', '')}",
        "source": "Google Books",
        "provider": "google_books",
        "source_id": str(volume.get("id") or ""),
        "is_external": True,
        "title": title[:255],
        "author": author[:255],
        "synopsis": str(info.get("description") or ""),
        "genre": genre,
        "total_pages": info.get("pageCount") if isinstance(info.get("pageCount"), int) and info["pageCount"] > 0 else None,
        "cover_url": cover_url,
        "publication_date": publication_date,
        "publication_year": publication_year,
        "external_url": info.get("infoLink") or volume.get("selfLink") or "",
        "average_rating": info.get("averageRating"),
        "ratings_count": info.get("ratingsCount", 0),
        "popularity_count": info.get("ratingsCount", 0),
        "language": _catalog_language(info.get("language")),
        "popularity_metric": "avaliações no Google Books",
    }


def isbn_query(query):
    """Um ISBN (10 ou 13 dígitos, com ou sem hífens) vira a busca exata "isbn:..." das duas fontes."""
    digits = re.sub(r"[\s-]", "", query or "")
    if re.fullmatch(r"(97[89]\d{10}|\d{9}[\dXx])", digits):
        return f"isbn:{digits.upper()}"
    return query


def search_google_books(query, genre="", page=1, popular=False, language=""):
    api_key = getattr(settings, "GOOGLE_BOOKS_API_KEY", "")
    if not api_key:
        raise ExternalBookCatalogError(
            "A busca online ainda não está configurada. Defina GOOGLE_BOOKS_API_KEY no ambiente do backend."
        )

    search_terms = isbn_query(query.strip())
    if genre.strip():
        search_terms = f"{search_terms} subject:{genre_subject(genre)}".strip()
    params = {
        "q": search_terms,
        "startIndex": 0 if popular else (page - 1) * PAGE_SIZE,
        "maxResults": 40 if popular else PAGE_SIZE,
        "printType": "books",
        "key": api_key,
    }
    if language == "pt":
        params["langRestrict"] = "pt"
    cache_key = "mybooks:gbooks:search:" + hashlib.sha256(
        f"{search_terms.casefold()}:{'popular:' if popular else ''}{language}:{page}".encode("utf-8")
    ).hexdigest()
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    payload = _fetch_json(f"{GOOGLE_BOOKS_URL}?{urlencode(params)}")
    results = [
        normalized for item in payload.get("items", [])
        if (normalized := normalize_google_volume(item)) is not None
    ]
    if popular:
        results.sort(key=lambda item: (item["ratings_count"] or 0, item["average_rating"] or 0), reverse=True)
        results = results[(page - 1) * PAGE_SIZE:page * PAGE_SIZE]
    total_items = int(payload.get("totalItems") or 0)
    result = (results, min(total_items, 40) if popular else total_items)
    cache.set(cache_key, result, timeout=60 * 15)
    return result


def normalize_open_library_work(work):
    title = str(work.get("title") or "").strip()
    if not title:
        return None
    authors = work.get("author_name") or []
    author = ", ".join(str(name).strip() for name in authors if str(name).strip()) or "Autor desconhecido"
    subjects = work.get("subject") or []
    work_id = str(work.get("key") or "").strip("/").split("/")[-1]
    cover_id = work.get("cover_i")
    synopsis = work.get("first_sentence") or ""
    if isinstance(synopsis, list):
        synopsis = synopsis[0] if synopsis else ""
    if isinstance(synopsis, dict):
        synopsis = synopsis.get("value", "")
    year = work.get("first_publish_year")
    return {
        "id": f"openlibrary:{work_id}",
        "source": "Open Library",
        "provider": "open_library",
        "source_id": work_id,
        "is_external": True,
        "title": title[:255],
        "author": author[:255],
        "synopsis": str(synopsis or ""),
        "genre": str(subjects[0] if subjects else "")[:100],
        "total_pages": work.get("number_of_pages_median") if isinstance(work.get("number_of_pages_median"), int) and work["number_of_pages_median"] > 0 else None,
        "cover_url": f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg?default=false" if cover_id else "",
        "publication_date": None,
        "publication_year": str(year or ""),
        "external_url": f"https://openlibrary.org/works/{work_id}" if work_id else "",
        "average_rating": work.get("ratings_average"),
        "ratings_count": work.get("ratings_count", 0),
        "popularity_count": work.get("readinglog_count", 0),
        "language": _catalog_language(work.get("language")),
        "popularity_metric": "leituras registradas no Open Library",
    }


def search_open_library(query, genre="", page=1, popular=False, sort="", language=""):
    sort = sort or ("popular" if popular else "relevance")
    parts = [isbn_query(query.strip())]
    if genre.strip():
        parts.append(f'subject:"{genre_subject(genre)}"')
    if language == "pt":
        parts.append("language:por")
    search_terms = " ".join(part for part in parts if part)
    params = {
        "q": search_terms,
        "fields": OPEN_LIBRARY_FIELDS,
        "limit": PAGE_SIZE,
        "page": page,
    }
    if sort == "popular":
        params["sort"] = "readinglog"
    elif sort == "rating":
        params["sort"] = "rating"
    cache_key = "mybooks:openlibrary:search:" + hashlib.sha256(
        f"{search_terms.casefold()}:{sort}:{page}".encode("utf-8")
    ).hexdigest()
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    contact = getattr(settings, "OPEN_LIBRARY_CONTACT_EMAIL", "")
    user_agent = f"Shelf/1.0 ({contact})" if contact else "Shelf/1.0"
    payload = _fetch_json(f"https://openlibrary.org/search.json?{urlencode(params)}", user_agent=user_agent, timeout=20)  # buscas por assunto ordenadas podem levar ~20s sem cache
    results = [
        normalized for item in payload.get("docs", [])
        if (normalized := normalize_open_library_work(item)) is not None
    ]
    result = (results, int(payload.get("num_found") or 0))
    # Rankings de gênero mudam devagar: guardar por 6 horas poupa a consulta lenta.
    cache.set(cache_key, result, timeout=60 * 60 * 6 if genre.strip() else 60 * 15)
    return result


def search_external_books(query, genre="", page=1, popular=False, sort="", language=""):
    sort = sort if sort in SORTS else ("popular" if popular else "relevance")
    google_error = None
    if getattr(settings, "GOOGLE_BOOKS_API_KEY", ""):
        try:
            google_results, google_count = search_google_books(query, genre, page, sort != "relevance", language)
            supported_results = _supported_language_results(google_results)
            if supported_results:
                return supported_results, google_count
        except ExternalBookCatalogError as error:
            google_error = error

    try:
        open_library_results, open_library_count = search_open_library(query, genre, page, sort=sort, language=language)
        return _supported_language_results(open_library_results), open_library_count
    except ExternalBookCatalogError as error:
        if google_error:
            raise google_error from error
        raise


def get_google_volume(volume_id):
    api_key = getattr(settings, "GOOGLE_BOOKS_API_KEY", "")
    if not api_key:
        raise ExternalBookCatalogError(
            "A busca online ainda não está configurada. Defina GOOGLE_BOOKS_API_KEY no ambiente do backend."
        )
    volume_id = str(volume_id or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,120}", volume_id):
        raise ExternalBookCatalogError("O identificador desta obra online é inválido.")

    cache_key = "mybooks:gbooks:volume:" + volume_id
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    payload = _fetch_json(f"{GOOGLE_BOOKS_URL}/{volume_id}?{urlencode({'key': api_key})}")
    normalized = normalize_google_volume(payload)
    if normalized is None:
        raise ExternalBookCatalogError("A fonte online não retornou os dados desta obra.")
    cache.set(cache_key, normalized, timeout=60 * 60)
    return normalized


def get_open_library_work(source_id):
    """Busca a obra no Open Library pelo código, para o import não depender de dados enviados pelo cliente."""
    source_id = str(source_id or "").strip()
    if not re.fullmatch(r"OL\d+W", source_id):
        raise ExternalBookCatalogError("O identificador desta obra online é inválido.")

    cache_key = "mybooks:openlibrary:work:" + source_id
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    contact = getattr(settings, "OPEN_LIBRARY_CONTACT_EMAIL", "")
    user_agent = f"Shelf/1.0 ({contact})" if contact else "Shelf/1.0"
    params = {"q": f"key:/works/{source_id}", "fields": OPEN_LIBRARY_FIELDS, "limit": 1}
    payload = _fetch_json(f"https://openlibrary.org/search.json?{urlencode(params)}", user_agent=user_agent, timeout=20)
    docs = payload.get("docs") or []
    normalized = normalize_open_library_work(docs[0]) if docs else None
    if normalized is None or normalized["source_id"] != source_id:
        raise ExternalBookCatalogError("A fonte online não retornou os dados desta obra.")
    cache.set(cache_key, normalized, timeout=60 * 60)
    return normalized
