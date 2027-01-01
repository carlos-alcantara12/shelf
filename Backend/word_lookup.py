"""Dicionário e tradução para usar durante a leitura.

- Português: verbete do Wikcionário em português (definições em português, pronúncia e exemplos), lido do wikitexto.
- Inglês: verbete do Wiktionary em inglês (API REST de definições).
- Tradução: MyMemory (sem chave; limite diário por IP, suficiente para palavras e frases curtas).

As respostas ficam em cache por um dia: a mesma palavra não volta a sair do servidor.

Velocidade (a pessoa está lendo e espera a resposta): as conexões HTTPS ficam abertas entre consultas (sem novo
aperto de mão TLS a cada uma, que era a maior parte dos ~500 ms de cada chamada) e as alternativas de uma consulta
(minúscula e como veio; dicionário e memória de tradução) saem ao mesmo tempo, em vez de uma depois da outra.
"""

import hashlib
import html
import http.client
import json
import logging
import re
import ssl
import threading
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from html.parser import HTMLParser
from urllib.parse import quote, urlencode, urljoin, urlsplit

from django.core.cache import cache


logger = logging.getLogger(__name__)

USER_AGENT = "Shelf/1.0 (leitura pessoal; dicionario)"
DICTIONARY_LANGUAGES = {"pt", "en"}
TRANSLATION_LANGUAGES = {"pt-BR": "Português", "en": "Inglês", "es": "Espanhol", "fr": "Francês", "it": "Italiano", "de": "Alemão"}
MAX_WORD = 60
MAX_TEXT = 500
MAX_SENSES = 4
MAX_DEFINITIONS = 6
CACHE_SECONDS = 60 * 60 * 24


class WordLookupError(Exception):
    """Falha ao consultar o serviço externo; a mensagem é para a pessoa."""


class NotFound(Exception):
    """A palavra não tem verbete."""


ALLOWED_HOSTS = {"pt.wiktionary.org", "en.wiktionary.org", "api.mymemory.translated.net"}
_TLS = ssl.create_default_context()
_idle = {}  # host -> conexões abertas à espera da próxima consulta
_idle_lock = threading.Lock()
MAX_IDLE_PER_HOST = 4
# Consultas paralelas de uma mesma busca. Poucas linhas: cada busca dispara no máximo três chamadas.
_executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="word-lookup")


def _connection(host, timeout, reuse):
    if reuse:
        with _idle_lock:
            idle = _idle.get(host)
            if idle:
                connection = idle.pop()
                if connection.sock is not None:
                    connection.sock.settimeout(timeout)
                return connection, True
    return http.client.HTTPSConnection(host, timeout=timeout, context=_TLS), False


def _release(host, connection):
    with _idle_lock:
        idle = _idle.setdefault(host, [])
        if len(idle) < MAX_IDLE_PER_HOST:
            idle.append(connection)
            return
    connection.close()


def _request(url, timeout, redirects=2):
    """GET com conexão reaproveitada. Devolve (status, corpo). Segue redirecionamentos só entre os hosts permitidos."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname not in ALLOWED_HOSTS:
        raise WordLookupError("Endereço inválido.")
    target = parts.path + (f"?{parts.query}" if parts.query else "")
    headers = {"Accept": "application/json", "User-Agent": USER_AGENT, "Connection": "keep-alive"}
    for attempt in range(2):
        connection, reused = _connection(parts.hostname, timeout, reuse=attempt == 0)
        try:
            connection.request("GET", target, headers=headers)
            response = connection.getresponse()
            body = response.read()
        except (ConnectionError, http.client.HTTPException):
            connection.close()
            if reused:
                continue  # conexão ociosa que o servidor já tinha fechado: tenta uma nova, uma vez
            raise
        except OSError:
            connection.close()
            raise
        if response.will_close:
            connection.close()
        else:
            _release(parts.hostname, connection)
        location = response.getheader("Location")
        if response.status in (301, 302, 303, 307, 308) and location and redirects:
            return _request(urljoin(url, location), timeout, redirects - 1)
        return response.status, body
    raise WordLookupError("Sem conexão com o serviço de consulta agora.")


def _get_json(url, timeout=5):
    host = urlsplit(url).hostname
    try:
        status, body = _request(url, timeout)
    except ssl.SSLCertVerificationError as error:
        # Rede com inspeção TLS: a verificação continua ligada (ver Backend/certs/LEIA-ME.md).
        logger.warning("Consulta de palavra: certificado não reconhecido em %s (%s)", host, error)
        raise WordLookupError("Sem conexão segura com o serviço de consulta agora.") from error
    except TimeoutError as error:
        logger.warning("Consulta de palavra sem resposta a tempo: %s", host)
        raise WordLookupError("O serviço de consulta demorou a responder. Tente de novo em instantes.") from error
    except (OSError, http.client.HTTPException) as error:
        logger.warning("Consulta de palavra indisponível em %s: %s", host, error)
        raise WordLookupError("Sem conexão com o serviço de consulta agora.") from error
    if status == 404:
        raise NotFound()
    if status == 429:
        logger.warning("Consulta de palavra: limite de pedidos em %s", host)
        raise WordLookupError("Muitas consultas seguidas. Espere alguns segundos e tente de novo.")
    if status != 200:
        logger.warning("Consulta de palavra: HTTP %s em %s", status, host)
        raise WordLookupError("O serviço de consulta não respondeu agora. Tente de novo em instantes.")
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        logger.warning("Consulta de palavra sem resposta válida: %s", error)
        raise WordLookupError("O serviço de consulta não respondeu agora. Tente de novo em instantes.") from error


def _first_found(calls):
    """Dispara as chamadas ao mesmo tempo e devolve (índice, resultado) da primeira, na ordem de preferência, que
    achou algo. Se nenhuma achou: NotFound, ou o erro de serviço quando alguma falhou por isso."""
    futures = [_executor.submit(call) for call in calls]
    failure = None
    for index, future in enumerate(futures):
        try:
            result = future.result()
        except NotFound:
            continue
        except WordLookupError as error:
            failure = failure or error
            continue
        if result:
            return index, result
    if failure:
        raise failure
    raise NotFound()


def _cache_key(*parts):
    digest = hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:32]
    return f"word-lookup:{digest}"


# ---------------------------------------------------------------- Wikcionário (português)

_LINK = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]")
_TEMPLATE = re.compile(r"\{\{([^{}]*)\}\}")
_SCOPE_TEMPLATES = {"escopo", "escopo2", "escopoCat", "escopoCatLang"}


def _template_text(match):
    parts = [part.strip() for part in match.group(1).split("|")]
    name = parts[0]
    # {{escopo|pt|Sentimento}} vira "(Sentimento)": é o campo de uso da acepção. O resto dos modelos some.
    if name in _SCOPE_TEMPLATES and len(parts) > 1:
        labels = [part for part in parts[1:] if part and part != "pt" and "=" not in part]
        return f"({', '.join(labels)}) " if labels else ""
    return ""


def clean_wikitext(text):
    text = html.unescape(text)
    for _ in range(3):  # modelos aninhados
        text = _TEMPLATE.sub(_template_text, text)
    text = _LINK.sub(r"\1", text)
    text = re.sub(r"'{2,}", "", text)
    text = re.sub(r"<ref[^>]*>.*?</ref>|<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip(" ;,")


def parse_pt_wikitext(wikitext):
    """Seção de português do verbete: classes gramaticais, definições, um exemplo por definição e a pronúncia."""
    start = wikitext.find("={{-pt-}}=")
    if start < 0:
        return None
    rest = wikitext[start + len("={{-pt-}}="):]
    end = re.search(r"^=\{\{-[a-z-]+-\}\}=", rest, flags=re.M)
    section = rest[: end.start()] if end else rest

    pronunciation = ""
    ipa = re.search(r"\{\{AFI\|(/[^/|}]+/|\[[^\]|}]+\])", section)
    if ipa:
        pronunciation = ipa.group(1)

    senses = []
    current = None
    for line in section.splitlines():
        heading = re.match(r"^==\s*([^={}][^=]*?)\s*==\s*$", line)
        if heading:
            current = {"part_of_speech": heading.group(1).strip(), "definitions": []}
            senses.append(current)
            continue
        if re.match(r"^={2,}", line):  # subtítulos (Tradução, Expressões…) e títulos com modelo (Etimologia…)
            current = None
            continue
        if current is None:
            continue
        if re.match(r"^#(?![*:])", line):
            definition = clean_wikitext(line.lstrip("#"))
            if definition and len(current["definitions"]) < MAX_DEFINITIONS:
                current["definitions"].append({"text": definition, "example": ""})
        elif re.match(r"^#[*:]", line) and current["definitions"] and not current["definitions"][-1]["example"]:
            example = re.sub(r"\([^)]*\)\s*$", "", clean_wikitext(line.lstrip("#*: "))).strip()
            current["definitions"][-1]["example"] = example[:240]
    senses = [sense for sense in senses if sense["definitions"]][:MAX_SENSES]
    if not senses:
        return None
    return {"pronunciation": pronunciation, "senses": senses}


_REMISSION = re.compile(r"^(?:ver|vide|o mesmo que|mesmo que|variante de|forma alternativa de|grafia (?:brasileira|portuguesa) de)\s+(\S+)$", re.I)


def remission_target(entry):
    """Palavra para onde o verbete manda, quando ele só remete a outro ("ver efémero"); senão, None."""
    targets = {match.group(1).strip(".;,") for sense in entry["senses"] for definition in sense["definitions"] if (match := _REMISSION.match(definition["text"]))}
    definitions = sum(len(sense["definitions"]) for sense in entry["senses"])
    return targets.pop() if len(targets) == 1 and definitions <= 2 else None


def _lookup_pt(word, follow=True):
    params = urlencode({"action": "parse", "page": word, "prop": "wikitext", "format": "json", "formatversion": 2, "redirects": 1})
    payload = _get_json(f"https://pt.wiktionary.org/w/api.php?{params}")
    if payload.get("error"):
        raise NotFound()
    entry = parse_pt_wikitext(payload.get("parse", {}).get("wikitext", ""))
    if not entry:
        raise NotFound()
    # Grafia brasileira que só remete à europeia ("efêmero" → "efémero"): mostra o verbete completo, uma vez só.
    target = remission_target(entry) if follow else None
    if target and target != word:
        try:
            full = _lookup_pt(target, follow=False)
            return {**full, "pronunciation": entry["pronunciation"] or full["pronunciation"], "see_also": target}
        except NotFound:
            pass
    return {**entry, "source": "Wikcionário", "source_url": f"https://pt.wiktionary.org/wiki/{quote(word)}"}


# ---------------------------------------------------------------- Wiktionary (inglês)

class _TextOnly(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def html_text(value):
    parser = _TextOnly()
    parser.feed(value or "")
    return re.sub(r"\s+", " ", "".join(parser.parts)).strip()


def _lookup_en(word):
    payload = _get_json(f"https://en.wiktionary.org/api/rest_v1/page/definition/{quote(word)}")
    senses = []
    # Acepções que são só forma flexionada ("present participle of long") vão para o fim: o sentido próprio vem antes.
    groups = sorted(payload.get("en", []), key=lambda group: all(_FORM_OF.search(html_text(item.get("definition", ""))) for item in group.get("definitions", [])))
    for group in groups[:MAX_SENSES]:
        definitions = []
        for item in group.get("definitions", []):
            text = html_text(item.get("definition", ""))
            # Aviso interno de verbete sem definição ("This term needs a definition… {{rfdef}}").
            if not text or "rfdef" in text or text.startswith("This term needs") or len(definitions) >= MAX_DEFINITIONS:
                continue
            examples = [html_text(example) for example in item.get("examples", []) if example]
            definitions.append({"text": text, "example": (examples[0] if examples else "")[:240]})
        if definitions:
            senses.append({"part_of_speech": group.get("partOfSpeech", ""), "definitions": definitions})
    if not senses:
        raise NotFound()
    return {"pronunciation": "", "senses": senses, "source": "Wiktionary", "source_url": f"https://en.wiktionary.org/wiki/{quote(word)}"}


def clean_word(word):
    return re.sub(r"\s+", " ", str(word or "")).strip(" \t\n.,;:!?\"'“”‘’()[]«»—–-")


def define(word, language):
    """Verbete de `word`: {word, language, pronunciation, senses: [{part_of_speech, definitions: [{text, example}]}], source, source_url}."""
    word = clean_word(word)
    key = _cache_key("define", language, word.casefold())
    cached = cache.get(key)
    if cached is not None:
        if cached == "not-found":
            raise NotFound()
        return cached
    lookup = _lookup_pt if language == "pt" else _lookup_en
    # Palavra copiada do começo da frase ("Efêmero"): o verbete é o minúsculo; a página com maiúscula costuma ser
    # só uma remissão ("ver efêmero"). A forma como veio fica para nomes próprios ("Lisboa"). As duas saem juntas.
    candidates = list(dict.fromkeys([word.lower(), word]))
    try:
        index, entry = _first_found([partial(lookup, candidate) for candidate in candidates])
    except NotFound:
        cache.set(key, "not-found", timeout=CACHE_SECONDS)
        raise
    result = {"word": candidates[index], "language": language, **entry}
    cache.set(key, result, timeout=CACHE_SECONDS)
    return result


WIKTIONARY_CODES = {"pt-BR": "pt", "en": "en", "es": "es", "fr": "fr", "it": "it", "de": "de"}
_FORM_OF = re.compile(r"\b(?:spelling|form|plural|singular|feminine|masculine|inflection|participle)\b.*\bof\s+(\S+?)\.?$", re.I)


def _letters(value):
    return re.sub(r"[\W\d_]+", "", value.casefold())


def _distinct(options, limit=4):
    """Opções sem repetição: descarta as que só repetem outra com pontuação ou um acréscimo ("P. Saudade")."""
    kept, seen = [], []
    for option in options:
        option = option.strip()
        key = _letters(option)
        if key and not any(key in other or other in key for other in seen):
            seen.append(key)
            kept.append(option)
        if len(kept) >= limit:
            break
    return kept


def _section(wikitext, language_heading):
    start = wikitext.find(f"=={language_heading}==")
    if start < 0:
        return ""
    rest = wikitext[start + len(language_heading) + 4:]
    end = re.search(r"^==[^=].*==\s*$", rest, flags=re.M)
    return rest[: end.start()] if end else rest


def _english_to(word, code):
    """Do inglês para `code`: a tabela de traduções do verbete inglês do Wiktionary ({{t+|pt|alvorada}})."""
    params = urlencode({"action": "parse", "page": word, "prop": "wikitext", "format": "json", "formatversion": 2, "redirects": 1})
    payload = _get_json(f"https://en.wiktionary.org/w/api.php?{params}")
    english = _section(payload.get("parse", {}).get("wikitext", ""), "English")
    return [clean_wikitext(match.group(1)) for match in re.finditer(r"\{\{tt?\+?\|" + re.escape(code) + r"\|([^|}]+)", english)]


def _to_english(word, code, follow=True):
    """De `code` para o inglês: as definições do verbete estrangeiro no Wiktionary em inglês já são traduções ("dawn")."""
    payload = _get_json(f"https://en.wiktionary.org/api/rest_v1/page/definition/{quote(word)}")
    options = []
    for group in payload.get(code, []):
        for item in group.get("definitions", []):
            text = html_text(item.get("definition", ""))
            form_of = _FORM_OF.search(text)
            if form_of and follow:
                # "Brazilian Portuguese standard spelling of efémero": traduz o verbete principal, uma vez só.
                try:
                    options.extend(_to_english(form_of.group(1), code, follow=False))
                except NotFound:
                    pass
                continue
            for gloss in text.split(";"):
                gloss = re.sub(r"\([^)]*\)", "", gloss).strip(" .,")
                if gloss and len(gloss) <= 60:
                    options.append(gloss)
    return options


def _dictionary_calls(text, source, target):
    """Palavra solta de/para o inglês: consultas ao dicionário (minúscula e como veio), melhores que a memória de
    tradução para termos isolados. Frases e pares sem inglês não têm."""
    if " " in text or len(text) > 40 or "en" not in (source, target):
        return []
    word = clean_word(text)
    if source == "en":
        lookup, code = _english_to, WIKTIONARY_CODES[target]
    else:
        lookup, code = _to_english, WIKTIONARY_CODES[source]
    return [partial(lambda variant: _distinct(lookup(variant, code)), variant) for variant in dict.fromkeys([word.lower(), word])]


def _memory_translation(text, source, target):
    params = urlencode({"q": text, "langpair": f"{source}|{target}"})
    try:
        payload = _get_json(f"https://api.mymemory.translated.net/get?{params}")
    except NotFound as error:
        raise WordLookupError("Não deu para traduzir agora. Tente de novo em instantes.") from error
    status = int(payload.get("responseStatus") or 0)
    translation = html.unescape(str(payload.get("responseData", {}).get("translatedText") or "")).strip()
    if status != 200 or not translation:
        logger.warning("Tradução sem resultado (status %s)", status)
        raise WordLookupError("Não deu para traduzir agora. Tente de novo em instantes.")
    # Outras traduções da memória, quando diferentes da principal (úteis para palavras soltas).
    others = [html.unescape(str(match.get("translation") or "")) for match in payload.get("matches", []) or []]
    return _distinct([translation, *others])


def translate(text, source, target):
    """Tradução de `text` de `source` para `target`: {text, translation, alternatives, source, target, provider}."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    cache_key = _cache_key("translate", source, target, text)
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    # Dicionário e memória de tradução saem juntos: se o dicionário não tiver a palavra, a memória já está a caminho.
    dictionary = _dictionary_calls(text, source, target)
    memory = partial(_memory_translation, text, source, target)
    try:
        index, options = _first_found([*dictionary, memory])
    except NotFound as error:
        raise WordLookupError("Não deu para traduzir agora. Tente de novo em instantes.") from error
    provider = "MyMemory" if index == len(dictionary) else "Wiktionary"
    result = {"text": text, "translation": options[0], "alternatives": options[1:4], "source": source, "target": target, "provider": provider}
    cache.set(cache_key, result, timeout=CACHE_SECONDS)
    return result
