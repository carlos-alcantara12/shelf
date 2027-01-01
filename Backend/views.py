import base64
import binascii
import math
from bisect import bisect_right
import re
import unicodedata
from datetime import date, datetime, time, timedelta

from django.db import transaction
from django.db import connection
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import generics, mixins, permissions, status, viewsets
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response

from . import word_lookup
from .models import (
    Book,
    LibraryEntry,
    Reading,
    ReadingActivity,
    ReadingGoal,
    ReadingSession,
    ReadingNote,
    ReadingTask,
    Review,
    SharedBookRemovalRequest,
    SharedLibrary,
    SharedLibraryBook,
    SharedLibraryInvitation,
    SharedLibraryMembership,
    SharedLibraryReading,
    TrendingBook,
)
from .external_books import (
    ExternalBookCatalogError,
    genre_subject,
    get_google_volume,
    get_open_library_work,
    is_trusted_cover_url,
    search_external_books,
)
from .serializers import (
    BookSerializer,
    LibraryEntrySerializer,
    LibraryEntryMoveSerializer,
    LibraryEntrySwapSerializer,
    ReviewSerializer,
    ReadingNoteSerializer,
    ReadingSerializer,
    ReadingTaskSerializer,
    SharedLibraryBookSerializer,
    SharedLibraryInvitationSerializer,
    SharedLibraryReadingSerializer,
    SharedLibrarySerializer,
    SharedBookRemovalRequestSerializer,
    TrendingBookSerializer,
    UserRegistrationSerializer,
    ensure_shared_reading_state,
)


class MailboxView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        letters = []
        invitations = SharedLibraryInvitation.objects.filter(recipient=request.user).select_related(
            "sender", "shared_library"
        )
        for invitation in invitations:
            letters.append({
                "type": "INVITATION",
                "id": invitation.pk,
                "title": f"Convite para {invitation.shared_library.name}",
                "message": f"{invitation.sender.username} convidou você para uma biblioteca compartilhada.",
                "sender": invitation.sender.username,
                "shared_library": invitation.shared_library.name,
                "status": invitation.status,
                "created_at": invitation.created_at,
                "opened_at": invitation.opened_at,
                "is_opened": invitation.opened_at is not None,
                "actions": ["accept", "decline"] if invitation.status == SharedLibraryInvitation.Status.PENDING else [],
            })

        removal_requests = SharedBookRemovalRequest.objects.filter(recipient=request.user).select_related(
            "requested_by", "shared_library", "book"
        )
        for removal_request in removal_requests:
            letters.append({
                "type": "BOOK_REMOVAL_REQUEST",
                "id": removal_request.pk,
                "title": f"Pedido para remover {removal_request.book.title}",
                "message": f"{removal_request.requested_by.username} pediu para retirar esta obra da estante compartilhada.",
                "sender": removal_request.requested_by.username,
                "shared_library": removal_request.shared_library.name if removal_request.shared_library else None,
                "book_title": removal_request.book.title,
                "status": removal_request.status,
                "created_at": removal_request.created_at,
                "opened_at": removal_request.opened_at,
                "is_opened": removal_request.opened_at is not None,
                "actions": ["approve", "deny"] if removal_request.status == SharedBookRemovalRequest.Status.PENDING else [],
            })

        letters.sort(key=lambda letter: letter["created_at"], reverse=True)
        unread_count = sum(not letter["is_opened"] for letter in letters)
        return Response({"unread_count": unread_count, "results": letters})


class HealthCheckView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
        except Exception:
            return Response({"status": "unhealthy", "database": "unavailable"}, status=503)
        return Response({"status": "ok", "database": "ok"})


# Sessão mais curta que isso arredonda para 0 min: não conta como dia lido nem como "lido hoje".
MIN_SESSION_SECONDS = 30


class ReadingStatsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if request.query_params.get("trend"):
            return self.get_trend(request)
        if request.query_params.get("period"):
            return self.get_period(request)
        if request.query_params.get("summary"):
            return self.get_summary(request)
        today = timezone.localdate()
        daily_start = today - timedelta(days=6)
        current_week = today - timedelta(days=today.weekday())
        weekly_start = current_week - timedelta(weeks=7)
        month_index = today.year * 12 + today.month - 1 - 5
        monthly_start = date(month_index // 12, month_index % 12 + 1, 1)
        start_date = min(daily_start, weekly_start, monthly_start)
        start_datetime = timezone.make_aware(datetime.combine(start_date, time.min))

        daily_totals = {}
        weekly_totals = {}
        monthly_totals = {}
        activities = ReadingActivity.objects.filter(
            user=request.user,
            recorded_at__gte=start_datetime,
        ).only("pages_read", "books_completed", "recorded_at")
        for activity in activities:
            local_date = timezone.localtime(activity.recorded_at).date()
            totals = (activity.pages_read, activity.books_completed)
            for bucket, key in (
                (daily_totals, local_date),
                (weekly_totals, local_date - timedelta(days=local_date.weekday())),
                (monthly_totals, (local_date.year, local_date.month)),
            ):
                current = bucket.setdefault(key, [0, 0, 0])
                current[0] += totals[0]
                current[1] += totals[1]

        sessions = ReadingSession.objects.filter(
            user=request.user,
            ended_at__isnull=False,
            started_at__gte=start_datetime,
        ).only("duration_seconds", "started_at")
        for session in sessions:
            local_date = timezone.localtime(session.started_at).date()
            for bucket, key in (
                (daily_totals, local_date),
                (weekly_totals, local_date - timedelta(days=local_date.weekday())),
                (monthly_totals, (local_date.year, local_date.month)),
            ):
                current = bucket.setdefault(key, [0, 0, 0])
                current[2] += session.duration_seconds

        def bucket_row(label, key, values):
            pages, books, seconds = values.get(key, (0, 0, 0))
            return {"label": label, "pages": pages, "books": books, "minutes": (seconds + 30) // 60}

        daily = [
            bucket_row(day.strftime("%d/%m"), day, daily_totals)
            for day in (daily_start + timedelta(days=offset) for offset in range(7))
        ]
        weekly = [
            bucket_row(week.strftime("%d/%m"), week, weekly_totals)
            for week in (weekly_start + timedelta(weeks=offset) for offset in range(8))
        ]
        month_dates = []
        year, month = monthly_start.year, monthly_start.month
        for _ in range(6):
            month_dates.append((year, month))
            if month == 12:
                year, month = year + 1, 1
            else:
                month += 1
        monthly = [
            bucket_row(f"{month:02d}/{year}", (year, month), monthly_totals)
            for year, month in month_dates
        ]
        return Response({"daily": daily, "weekly": weekly, "monthly": monthly})


    MONTHS_PT = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
    WEEKDAYS_PT = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]

    @staticmethod
    def streak(user, today):
        """Sequência de dias com leitura (páginas, livro concluído ou sessão cronometrada).

        A atual conta até hoje; se hoje ainda não houve leitura, ela continua valendo a partir de ontem
        (como no StoryGraph, o dia só quebra a sequência depois que termina).
        """
        days = {
            timezone.localtime(moment).date()
            for moment in ReadingActivity.objects.filter(user=user)
            .filter(Q(pages_read__gt=0) | Q(books_completed__gt=0))
            .values_list("recorded_at", flat=True)
        }
        days |= {
            timezone.localtime(moment).date()
            for moment in ReadingSession.objects.filter(user=user, ended_at__isnull=False, duration_seconds__gte=MIN_SESSION_SECONDS)
            .values_list("started_at", flat=True)
        }
        best = run = 0
        previous = None
        for day in sorted(days):
            run = run + 1 if previous and day - previous == timedelta(days=1) else 1
            best = max(best, run)
            previous = day
        current = 0
        cursor = today if today in days else today - timedelta(days=1)
        while cursor in days:
            current += 1
            cursor -= timedelta(days=1)
        return {"current": current, "best": best, "read_today": today in days}

    TREND_DEFAULTS = {"week": 12, "month": 12, "year": 5}

    def get_trend(self, request):
        """Tendência: totais dos últimos N períodos (semanas, meses ou anos), do mais antigo ao atual.

        GET /reading-stats/?trend=week&count=12 → uma linha por período, com `offset` para abrir o detalhe,
        a média dos períodos já fechados e o recorde (melhor período por páginas e por tempo).
        """
        period = request.query_params.get("trend")
        if period not in self.TREND_DEFAULTS:
            raise ValidationError({"trend": "Use week, month ou year."})
        try:
            count = int(request.query_params.get("count", self.TREND_DEFAULTS[period]))
        except ValueError as error:
            raise ValidationError({"count": "Informe um número inteiro."}) from error
        if not 2 <= count <= 24:
            raise ValidationError({"count": "Use de 2 a 24 períodos."})

        today = timezone.localdate()
        periods = []
        for offset in range(-(count - 1), 1):
            start, end = period_bounds(period, offset, today)
            if period == "week":
                label, title = start.strftime("%d/%m"), f"{start.strftime('%d/%m')} a {end.strftime('%d/%m/%Y')}"
            elif period == "month":
                label = f"{self.MONTHS_PT[start.month - 1][:3]}"
                title = f"{self.MONTHS_PT[start.month - 1].capitalize()} de {start.year}"
            else:
                label = title = str(start.year)
            periods.append({"offset": offset, "label": label, "title": title, "start": start, "end": end, "is_current": offset == 0, "pages": 0, "books": 0, "seconds": 0})

        aware = lambda day: timezone.make_aware(datetime.combine(day, time.min))
        span_start, span_end = aware(periods[0]["start"]), aware(periods[-1]["end"] + timedelta(days=1))
        starts = [row["start"] for row in periods]

        def row_of(moment):
            day = timezone.localtime(moment).date()
            index = bisect_right(starts, day) - 1
            return periods[index] if index >= 0 else None

        for activity in ReadingActivity.objects.filter(
            user=request.user, recorded_at__gte=span_start, recorded_at__lt=span_end
        ).only("pages_read", "books_completed", "recorded_at"):
            row = row_of(activity.recorded_at)
            if row:
                row["pages"] += activity.pages_read
                row["books"] += activity.books_completed
        for session in ReadingSession.objects.filter(
            user=request.user, ended_at__isnull=False, started_at__gte=span_start, started_at__lt=span_end
        ).only("duration_seconds", "started_at"):
            row = row_of(session.started_at)
            if row:
                row["seconds"] += session.duration_seconds

        for row in periods:
            row["minutes"] = (row.pop("seconds") + 30) // 60
        # A média ignora o período atual (ainda incompleto) para não puxar a referência para baixo.
        closed = periods[:-1]
        average = {key: round(sum(row[key] for row in closed) / len(closed), 1) for key in ("pages", "minutes", "books")}
        best = {}
        for key in ("pages", "minutes", "books"):
            top = max(periods, key=lambda row: (row[key], row["offset"]))
            best[key] = top["offset"] if top[key] > 0 else None
        return Response({"period": period, "count": count, "periods": periods, "average": average, "best": best})

    def get_summary(self, request):
        """Números de toda a história do leitor, para o perfil."""
        user = request.user
        days = set()
        pages = 0
        for pages_read, books_completed, recorded_at in ReadingActivity.objects.filter(user=user).values_list(
            "pages_read", "books_completed", "recorded_at"
        ):
            pages += pages_read
            if pages_read or books_completed:
                days.add(timezone.localtime(recorded_at).date())
        seconds = counted = counted_seconds = 0
        for duration, started_at in ReadingSession.objects.filter(user=user, ended_at__isnull=False).values_list(
            "duration_seconds", "started_at"
        ):
            seconds += duration
            if duration >= MIN_SESSION_SECONDS:
                days.add(timezone.localtime(started_at).date())
                counted += 1
                counted_seconds += duration
        return Response(
            {
                "streak": self.streak(user, timezone.localdate()),
                "pages": pages,
                "minutes": (seconds + 30) // 60,
                "sessions": counted,
                "average_session_minutes": round(counted_seconds / counted / 60) if counted else None,
                "active_days": len(days),
                # Livros já terminados alguma vez: reler um livro não tira ele da conta (patente e conquistas).
                "books_finished": len(
                    set(Reading.objects.filter(user=user, status="READ").values_list("book_id", flat=True))
                    | set(LibraryEntry.objects.filter(user=user, status="READ").values_list("book_id", flat=True))
                ),
                "notes": ReadingNote.objects.filter(user=user).count(),
            }
        )

    def get_period(self, request):
        """Evolução de um período fechado (semana, mês ou ano), com navegação por `offset` (0 = atual, -1 = anterior)."""
        period = request.query_params.get("period")
        if period not in ("week", "month", "year"):
            raise ValidationError({"period": "Use week, month ou year."})
        try:
            offset = int(request.query_params.get("offset", "0"))
        except ValueError as error:
            raise ValidationError({"offset": "Informe um número inteiro."}) from error
        if not -600 <= offset <= 0:
            raise ValidationError({"offset": "Use 0 para o período atual ou um número negativo para os anteriores."})

        today = timezone.localdate()
        if period == "week":
            start = today - timedelta(days=today.weekday()) + timedelta(weeks=offset)
            end = start + timedelta(days=6)
            keys = [start + timedelta(days=index) for index in range(7)]
            labels = [self.WEEKDAYS_PT[day.weekday()] for day in keys]
            title = f"{start.strftime('%d/%m')} a {end.strftime('%d/%m/%Y')}"
            key_of = lambda day: day
        elif period == "month":
            index = today.year * 12 + today.month - 1 + offset
            year, month = index // 12, index % 12 + 1
            start = date(year, month, 1)
            end = date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1)
            keys = [start + timedelta(days=n) for n in range(end.day)]
            labels = [str(day.day) for day in keys]
            title = f"{self.MONTHS_PT[month - 1].capitalize()} de {year}"
            key_of = lambda day: day
        else:
            year = today.year + offset
            start, end = date(year, 1, 1), date(year, 12, 31)
            keys = [(year, month) for month in range(1, 13)]
            labels = [name[:3] for name in self.MONTHS_PT]
            title = str(year)
            key_of = lambda day: (day.year, day.month)

        if start > today:
            raise ValidationError({"offset": "Esse período ainda não começou."})

        start_dt = timezone.make_aware(datetime.combine(start, time.min))
        end_dt = timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min))
        totals = {key: [0, 0, 0] for key in keys}
        activities = ReadingActivity.objects.filter(
            user=request.user, recorded_at__gte=start_dt, recorded_at__lt=end_dt
        ).only("pages_read", "books_completed", "recorded_at")
        for activity in activities:
            row = totals[key_of(timezone.localtime(activity.recorded_at).date())]
            row[0] += activity.pages_read
            row[1] += activity.books_completed
        sessions = ReadingSession.objects.filter(
            user=request.user, ended_at__isnull=False, started_at__gte=start_dt, started_at__lt=end_dt
        ).only("duration_seconds", "started_at", "start_page", "end_page")
        session_count = 0
        paced_pages = paced_seconds = 0
        for session in sessions:
            totals[key_of(timezone.localtime(session.started_at).date())][2] += session.duration_seconds
            if session.duration_seconds >= MIN_SESSION_SECONDS:
                session_count += 1
                # Ritmo só com sessões que têm as duas pontas (página inicial e final informadas).
                if session.pages is not None:
                    paced_pages += session.pages
                    paced_seconds += session.duration_seconds
        notes = ReadingNote.objects.filter(user=request.user, created_at__gte=start_dt, created_at__lt=end_dt).count()

        buckets = [
            {"label": label, "pages": totals[key][0], "books": totals[key][1], "minutes": (totals[key][2] + 30) // 60}
            for label, key in zip(labels, keys)
        ]
        year_start = timezone.make_aware(datetime.combine(date(today.year, 1, 1), time.min))
        return Response(
            {
                "streak": self.streak(request.user, today),
                "year_books": sum(
                    ReadingActivity.objects.filter(user=request.user, recorded_at__gte=year_start)
                    .values_list("books_completed", flat=True)
                ),
                "period": period,
                "offset": offset,
                "title": title,
                "start": start,
                "end": end,
                "is_current": offset == 0,
                "buckets": buckets,
                "totals": {
                    "pages": sum(item["pages"] for item in buckets),
                    "books": sum(item["books"] for item in buckets),
                    "minutes": sum(item["minutes"] for item in buckets),
                    "active_days": sum(1 for item in buckets if item["pages"] or item["minutes"] or item["books"]) if period != "year" else None,
                    "sessions": session_count,
                    "notes": notes,
                    "pages_per_hour": round(paced_pages * 3600 / paced_seconds) if paced_seconds >= 60 and paced_pages else None,
                },
            }
        )


class ReadingGoalView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    LIMITS = {
        "target_minutes": (1440, "A meta deve ser um número inteiro entre 1 e 1440 minutos."),
        "target_pages": (2000, "A meta deve ser um número inteiro entre 1 e 2000 páginas."),
        "target_books_year": (365, "A meta anual deve ser um número inteiro entre 1 e 365 livros."),
    }

    @staticmethod
    def payload(goal):
        return {
            "goal_unit": goal.goal_unit,
            "target_minutes": goal.target_minutes,
            "target_pages": goal.target_pages,
            "target_books_year": goal.target_books_year,
        }

    def get(self, request):
        goal, _created = ReadingGoal.objects.get_or_create(user=request.user)
        return Response(self.payload(goal))

    def patch(self, request):
        """Atualiza uma ou as duas metas; o campo que não vier fica como está."""
        changes = {}
        for field, (limit, message) in self.LIMITS.items():
            if field not in request.data:
                continue
            value = request.data.get(field)
            if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= limit:
                raise ValidationError({field: message})
            changes[field] = value
        if "goal_unit" in request.data:
            unit = request.data.get("goal_unit")
            if unit not in ReadingGoal.Unit.values:
                raise ValidationError({"goal_unit": "Use MINUTES ou PAGES."})
            changes["goal_unit"] = unit
        if not changes:
            raise ValidationError({"detail": "Informe goal_unit, target_minutes, target_pages ou target_books_year."})
        goal, _created = ReadingGoal.objects.update_or_create(user=request.user, defaults=changes)
        return Response(self.payload(goal))


def period_bounds(period, offset, today):
    """Primeiro e último dia de uma semana, mês ou ano, contados a partir de hoje (offset 0 = atual)."""
    if period == "week":
        start = today - timedelta(days=today.weekday()) + timedelta(weeks=offset)
        return start, start + timedelta(days=6)
    if period == "month":
        index = today.year * 12 + today.month - 1 + offset
        year, month = index // 12, index % 12 + 1
        start = date(year, month, 1)
        return start, date(year + (month == 12), month % 12 + 1, 1) - timedelta(days=1)
    year = today.year + offset
    return date(year, 1, 1), date(year, 12, 31)


class ReadingProgressView(APIView):
    """Leituras acompanhadas na tela de progresso: o que cada livro avançou no período, ritmo e previsão.

    GET  /reading-progress/?period=week&offset=0  livros acompanhados + candidatos para adicionar
    POST /reading-progress/ {"entry": id}          passa a acompanhar (um livro "quero ler" vira "lendo")
    DELETE /reading-progress/<entry_id>/           deixa de acompanhar (o histórico fica)
    """

    permission_classes = [permissions.IsAuthenticated]
    PACE_DAYS = 14  # janela do ritmo recente, base da previsão de término

    @staticmethod
    def book_payload(entry):
        book = entry.book
        return {"id": book.id, "title": book.title, "author": book.author, "cover_url": book.cover_url, "total_pages": entry.total_pages}

    def get(self, request, entry_id=None):
        period = request.query_params.get("period", "week")
        if period not in ("week", "month", "year"):
            raise ValidationError({"period": "Use week, month ou year."})
        try:
            offset = int(request.query_params.get("offset", "0"))
        except ValueError as error:
            raise ValidationError({"offset": "Informe um número inteiro."}) from error
        if not -600 <= offset <= 0:
            raise ValidationError({"offset": "Use 0 para o período atual ou um número negativo para os anteriores."})

        today = timezone.localdate()
        start, end = period_bounds(period, offset, today)
        aware = lambda day: timezone.make_aware(datetime.combine(day, time.min))
        start_dt, end_dt = aware(start), aware(end + timedelta(days=1))
        pace_start = aware(today - timedelta(days=self.PACE_DAYS - 1))
        # Período anterior, para comparar cada livro com ele mesmo. Com o período atual em andamento,
        # só o mesmo trecho conta (os mesmos dias; no ano, os mesmos meses), como nas abas da evolução.
        before_start, before_end = period_bounds(period, offset - 1, today)
        if offset == 0 and period == "year":
            before_cut = date(before_start.year + (today.month == 12), today.month % 12 + 1, 1)
        elif offset == 0:
            before_cut = min(before_end + timedelta(days=1), before_start + timedelta(days=(today - start).days + 1))
        else:
            before_cut = before_end + timedelta(days=1)
        before_start_dt, before_end_dt = aware(before_start), aware(before_cut)

        entries = list(
            LibraryEntry.objects.filter(user=request.user, tracked_at__isnull=False)
            .select_related("book")
            .order_by("tracked_at", "pk")
        )
        book_ids = [entry.book_id for entry in entries]
        activities = ReadingActivity.objects.filter(user=request.user, book_id__in=book_ids).only("book_id", "pages_read", "recorded_at")
        sessions = ReadingSession.objects.filter(
            user=request.user, book_id__in=book_ids, ended_at__isnull=False
        ).only("book_id", "duration_seconds", "started_at")

        stats = {book_id: {"pages": 0, "seconds": 0, "sessions": 0, "days": set(), "recent": 0, "before": 0, "last": None} for book_id in book_ids}
        for activity in activities:
            row = stats[activity.book_id]
            if activity.pages_read <= 0:
                continue
            day = timezone.localtime(activity.recorded_at).date()
            row["last"] = max(row["last"], day) if row["last"] else day
            if start_dt <= activity.recorded_at < end_dt:
                row["pages"] += activity.pages_read
                row["days"].add(day)
            elif before_start_dt <= activity.recorded_at < before_end_dt:
                row["before"] += activity.pages_read
            if activity.recorded_at >= pace_start:
                row["recent"] += activity.pages_read
        for session in sessions:
            row = stats[session.book_id]
            if session.duration_seconds < MIN_SESSION_SECONDS:  # toque acidental no cronômetro não é leitura
                continue
            day = timezone.localtime(session.started_at).date()
            row["last"] = max(row["last"], day) if row["last"] else day
            if start_dt <= session.started_at < end_dt:
                row["seconds"] += session.duration_seconds
                row["sessions"] += 1
                row["days"].add(day)

        books = []
        for entry in entries:
            row = stats[entry.book_id]
            total = entry.total_pages
            remaining = max(0, total - entry.pages_read) if total else None
            pace = round(row["recent"] / self.PACE_DAYS, 1)
            books.append(
                {
                    "entry": entry.id,
                    "status": entry.status,
                    "book": self.book_payload(entry),
                    "pages_read": entry.pages_read,
                    "percent": round(entry.pages_read * 100 / total) if total else None,
                    "remaining": remaining,
                    "period": {
                        "pages": row["pages"],
                        "minutes": (row["seconds"] + 30) // 60,
                        "sessions": row["sessions"],
                        "days_active": len(row["days"]),
                    },
                    "before_pages": row["before"],
                    "last_read": row["last"],
                    "days_since_last": (today - row["last"]).days if row["last"] else None,
                    "pace_per_day": pace,
                    # Dias para terminar no ritmo dos últimos 14 dias (para cima); None sem ritmo ou sem total.
                    "eta_days": 0 if remaining == 0 else (math.ceil(remaining / pace) if remaining and pace > 0 else None),
                    "tracked_at": entry.tracked_at,
                }
            )

        candidates = (
            LibraryEntry.objects.filter(user=request.user, tracked_at__isnull=True)
            .exclude(status=LibraryEntry.Status.READ)
            .select_related("book")
            .order_by("-status", "book__title")[:60]
        )
        return Response(
            {
                "period": period,
                "offset": offset,
                "start": start,
                "end": end,
                "elapsed_days": max(1, (min(end, today) - start).days + 1),
                "books": books,
                "candidates": [
                    {"entry": entry.id, "status": entry.status, "pages_read": entry.pages_read, "book": self.book_payload(entry)}
                    for entry in candidates
                ],
            }
        )

    def post(self, request, entry_id=None):
        entry_value = request.data.get("entry")
        if isinstance(entry_value, bool) or not isinstance(entry_value, int):
            raise ValidationError({"entry": "Informe o código do livro na sua biblioteca."})
        try:
            entry = LibraryEntry.objects.select_related("book").get(pk=entry_value, user=request.user)
        except LibraryEntry.DoesNotExist as error:
            raise ValidationError({"entry": "Este livro não está na sua biblioteca."}) from error
        if entry.status == LibraryEntry.Status.READ:
            raise ValidationError({"entry": "Este livro já foi lido; escolha uma leitura em andamento."})
        if entry.tracked_at is None:
            previous_status = entry.status
            entry.tracked_at = timezone.now()
            if entry.status == LibraryEntry.Status.WANT_TO_READ:
                entry.status = LibraryEntry.Status.READING
            with transaction.atomic():
                entry.save(update_fields=["tracked_at", "status"])
                sync_reading(entry, previous_status)
        return Response({"entry": entry.id, "status": entry.status, "tracked_at": entry.tracked_at}, status=status.HTTP_201_CREATED)

    def delete(self, request, entry_id=None):
        if entry_id is None:
            raise ValidationError({"entry": "Informe o livro que deixa de ser acompanhado."})
        updated = LibraryEntry.objects.filter(pk=entry_id, user=request.user).update(tracked_at=None)
        if not updated:
            raise ValidationError({"entry": "Este livro não está na sua biblioteca."})
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReadingTaskViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ReadingTaskSerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        queryset = ReadingTask.objects.filter(user=self.request.user)
        book = self.request.query_params.get("book", "").strip()
        if book:
            if not book.isdigit():
                raise ValidationError({"book": "Informe o código do livro."})
            queryset = queryset.filter(book_id=int(book))
        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def perform_update(self, serializer):
        completed = serializer.validated_data.get("completed", serializer.instance.completed)
        serializer.save(completed_at=timezone.now() if completed else None)


class ReadingNoteViewSet(viewsets.ModelViewSet):
    """Anotações de leitura do próprio usuário. Filtros: ?book=<id>, ?favorite=1, ?search=<texto>."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ReadingNoteSerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        queryset = ReadingNote.objects.filter(user=self.request.user).select_related("book")
        params = self.request.query_params
        book = params.get("book", "").strip()
        if book:
            if not book.isdigit():
                raise ValidationError({"book": "Informe o código do livro."})
            queryset = queryset.filter(book_id=int(book))
        if params.get("favorite") in {"1", "true"}:
            queryset = queryset.filter(favorite=True)
        search = params.get("search", "").strip()[:100]
        if search:
            queryset = queryset.filter(
                Q(text__icontains=search) | Q(book__title__icontains=search) | Q(book__author__icontains=search)
            )
        return queryset

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class ReadingSessionView(APIView):
    """Sessão cronometrada.

    GET   /reading-sessions/?recent=5     sessão ativa e, se pedido, as últimas encerradas (com o livro)
    POST  /reading-sessions/start/         começa; guarda a página em que o livro estava
    POST  /reading-sessions/pause/         pausa a sessão ativa (o tempo parado não conta)
    POST  /reading-sessions/resume/        retoma a sessão pausada
    POST  /reading-sessions/stop/          encerra e devolve a duração (sem as pausas)
    PATCH /reading-sessions/<id>/          {"end_page": n} página em que a pessoa parou nessa sessão
    DELETE /reading-sessions/<id>/         descarta a sessão (aberta ou recém-encerrada): o tempo não conta
    """

    permission_classes = [permissions.IsAuthenticated]
    MAX_RECENT = 20

    def get(self, request, session_id=None):
        session = ReadingSession.objects.filter(user=request.user, ended_at__isnull=True).first()
        payload = {"active": self.serialize(session) if session else None}
        recent = request.query_params.get("recent")
        if recent is not None:
            if not recent.isdigit() or not 1 <= int(recent) <= self.MAX_RECENT:
                raise ValidationError({"recent": f"Use de 1 a {self.MAX_RECENT}."})
            ended = (
                ReadingSession.objects.filter(user=request.user, ended_at__isnull=False, duration_seconds__gte=MIN_SESSION_SECONDS)
                .select_related("book")
                .order_by("-ended_at")[: int(recent)]
            )
            payload["recent"] = [self.serialize(item, with_book=True) for item in ended]
        return Response(payload)

    def patch(self, request, session_id=None):
        session = ReadingSession.objects.filter(user=request.user, pk=session_id).select_related("book").first()
        if not session:
            raise NotFound("Sessão não encontrada.")
        if session.ended_at is None:
            raise ValidationError({"detail": "Encerre a sessão antes de informar a página."})
        if session.book is None:
            raise ValidationError({"detail": "Esta sessão não tem livro."})
        end_page = request.data.get("end_page")
        total = self.total_for(session)
        maximum = total or 100000
        if isinstance(end_page, bool) or not isinstance(end_page, int) or not 0 <= end_page <= maximum:
            raise ValidationError({"end_page": f"Informe uma página de 0 a {maximum}."})
        session.end_page = end_page
        session.save(update_fields=["end_page"])
        return Response({"session": self.serialize(session, with_book=True)})

    def delete(self, request, session_id=None):
        """Descartar: sessão aberta por engano, ou encerrada e ainda sem a página registrada. Some do tempo
        lido, das metas e do histórico; as anotações feitas nela ficam (cada uma foi guardada de propósito)."""
        session = ReadingSession.objects.filter(user=request.user, pk=session_id).first()
        if not session:
            raise NotFound("Sessão não encontrada.")
        if session.end_page is not None:
            raise ValidationError({"detail": "As páginas desta sessão já foram registradas; ela não pode mais ser descartada."})
        session.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    def post(self, request, action=None):
        if action == "start":
            active = ReadingSession.objects.filter(user=request.user, ended_at__isnull=True).first()
            if active:
                return Response({"active": self.serialize(active)})
            target_minutes = request.data.get("target_minutes")
            target_pages = request.data.get("target_pages")
            for field, value, maximum in (("target_minutes", target_minutes, 1440), ("target_pages", target_pages, 10000)):
                if value is not None and (isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum):
                    raise ValidationError({field: f"A meta deve ser um n\u00famero inteiro entre 1 e {maximum}."})
            book = None
            book_id = request.data.get("book")
            if book_id is not None:
                if isinstance(book_id, bool) or not isinstance(book_id, int):
                    raise ValidationError({"book": "Informe o código do livro."})
                entry = LibraryEntry.objects.filter(user=request.user, book_id=book_id).select_related("book").first()
                if not entry:
                    raise ValidationError({"book": "Este livro não está na sua biblioteca."})
                book = entry.book
            session = ReadingSession.objects.create(
                user=request.user,
                book=book,
                start_page=entry.pages_read if book else None,
                target_minutes=target_minutes,
                target_pages=target_pages,
                chapter_notes=str(request.data.get("chapter_notes", ""))[:5000],
                page_notes=str(request.data.get("page_notes", ""))[:5000],
            )
            return Response({"active": self.serialize(session)}, status=status.HTTP_201_CREATED)

        if action in ("pause", "resume", "stop"):
            with transaction.atomic():
                session = ReadingSession.objects.select_for_update().filter(user=request.user, ended_at__isnull=True).first()
                if not session:
                    raise ValidationError({"detail": "Não há uma sessão de leitura ativa."})
                now = timezone.now()
                if action == "pause":
                    if session.paused_at is None:
                        session.paused_at = now
                        session.save(update_fields=["paused_at"])
                    return Response({"active": self.serialize(session)})
                # Retomar ou encerrar fecha a pausa em curso: o tempo parado entra em `paused_seconds`.
                if session.paused_at is not None:
                    session.paused_seconds += max(0, int((now - session.paused_at).total_seconds()))
                    session.paused_at = None
                if action == "resume":
                    session.save(update_fields=["paused_at", "paused_seconds"])
                    return Response({"active": self.serialize(session)})
                session.ended_at = now
                session.duration_seconds = session.reading_seconds()
                session.save(update_fields=["ended_at", "duration_seconds", "paused_at", "paused_seconds"])
            return Response({"session": self.serialize(session)})

        raise ValidationError({"action": "Use start, pause, resume ou stop."})

    @staticmethod
    def total_for(session):
        """Total de páginas do livro da sessão para este leitor (o da sua edição, se informado)."""
        entry = LibraryEntry.objects.filter(user_id=session.user_id, book_id=session.book_id).select_related("book").first()
        return entry.total_pages if entry else session.book.total_pages

    @classmethod
    def serialize(cls, session, with_book=False):
        payload = {
            "id": session.id,
            "book": session.book_id,
            "started_at": session.started_at,
            "ended_at": session.ended_at,
            "duration_seconds": session.duration_seconds,
            "paused_at": session.paused_at,
            "paused_seconds": session.paused_seconds,
            "target_minutes": session.target_minutes,
            "target_pages": session.target_pages,
            "chapter_notes": session.chapter_notes,
            "page_notes": session.page_notes,
            "start_page": session.start_page,
            "end_page": session.end_page,
            "pages": session.pages,
        }
        if with_book and session.book:
            book = session.book
            payload["book_info"] = {"id": book.id, "title": book.title, "author": book.author, "cover_url": book.cover_url, "total_pages": cls.total_for(session)}
        return payload


class RegisterView(generics.CreateAPIView):
    serializer_class = UserRegistrationSerializer
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


AVATAR_MAX_BYTES = 200 * 1024
AVATAR_SIGNATURES = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/webp": (b"RIFF",),
}


def clean_avatar(value):
    """Aceita só data URL de JPEG, PNG ou WebP, até 200 KB, cujo conteúdo confere com o tipo declarado."""
    if value == "":
        return ""
    if not isinstance(value, str):
        raise ValidationError({"avatar": "Envie a imagem como data URL."})
    match = re.fullmatch(r"data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)", value)
    if not match:
        raise ValidationError({"avatar": "Use uma imagem JPEG, PNG ou WebP."})
    try:
        raw = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError):
        raise ValidationError({"avatar": "A imagem está corrompida."})
    if len(raw) > AVATAR_MAX_BYTES:
        raise ValidationError({"avatar": "A imagem passou de 200 KB."})
    mime = match.group(1)
    if not raw.startswith(AVATAR_SIGNATURES[mime]) or (mime == "image/webp" and raw[8:12] != b"WEBP"):
        raise ValidationError({"avatar": "O conteúdo não é a imagem informada."})
    return value


class CurrentUserView(APIView):
    """Dados da conta logada. PATCH aceita só `avatar` (data URL, ou "" para remover)."""

    permission_classes = [permissions.IsAuthenticated]

    @staticmethod
    def payload(user):
        return {"username": user.username, "avatar": user.avatar or None}

    def get(self, request):
        return Response(self.payload(request.user))

    def patch(self, request):
        if "avatar" not in request.data:
            raise ValidationError({"detail": "Informe avatar."})
        request.user.avatar = clean_avatar(request.data.get("avatar"))
        request.user.save(update_fields=["avatar"])
        return Response(self.payload(request.user))

class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.all()
    serializer_class = BookSerializer

    def get_queryset(self):
        queryset = Book.objects.all()
        search = self.request.query_params.get("search", "").strip()
        genre = self.request.query_params.get("genre", "").strip()
        if search:
            queryset = queryset.filter(Q(title__icontains=search) | Q(author__icontains=search))
        if genre:
            queryset = queryset.filter(genre__icontains=genre)
        return queryset



    def get_permissions(self):
        if self.action in ("list", "retrieve", "create", "popular"):
            return [permissions.IsAuthenticated()]
        return [permissions.IsAdminUser()]

    POPULAR_LIMIT = 12
    POPULAR_MIN_READERS = 2

    @action(detail=False, methods=["get"])
    def popular(self, request):
        """GET /api/books/popular/: os livros que mais gente lê ou já leu no Shelf.

        Só conta livro com pelo menos dois leitores (um só não é "mais lido"). Com poucos, a lista é completada
        pelos destaques escolhidos pela administração, marcados com `readers` nulo."""
        reading = [LibraryEntry.Status.READING, LibraryEntry.Status.READ]
        ranked = list(
            Book.objects.annotate(
                readers=Count("library_entries__user", filter=Q(library_entries__status__in=reading), distinct=True)
            )
            .filter(readers__gte=self.POPULAR_MIN_READERS)
            .order_by("-readers", "title")[: self.POPULAR_LIMIT]
        )
        results = [{**BookSerializer(book).data, "readers": book.readers} for book in ranked]
        if len(results) < self.POPULAR_LIMIT:
            seen = {book.id for book in ranked}
            for item in TrendingBook.objects.select_related("book").exclude(book_id__in=seen)[: self.POPULAR_LIMIT - len(results)]:
                results.append({**BookSerializer(item.book).data, "readers": None})
        return Response({"results": results})

    def get_throttles(self):
        # Qualquer usuário logado pode criar livros no catálogo global: limita o volume de escrita.
        if self.action == "create":
            self.throttle_scope = "catalog_write"
            return [ScopedRateThrottle()]
        return super().get_throttles()


def _fold(text):
    """Minúsculas e sem acentos, para comparar a busca com títulos e autores."""
    return "".join(char for char in unicodedata.normalize("NFKD", str(text or "").casefold()) if not unicodedata.combining(char))


def search_match_rank(query, item):
    """Faixa de relevância de um resultado (menor vem antes): título exato, começo do título,
    palavra do título, trecho do título, autor e, por último, o que a fonte externa trouxe por outros campos."""
    term = _fold(query).strip()
    title = _fold(item.get("title"))
    author = _fold(item.get("author"))
    if title == term:
        return 0
    if title.startswith(term):
        return 1
    if re.search(rf"\b{re.escape(term)}\b", title):
        return 2
    if term in title:
        return 3
    if term in author:
        return 4
    return 5


class BookDiscoveryView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "external_catalog"

    def get(self, request):
        query = request.query_params.get("search", "").strip()
        genre = request.query_params.get("genre", "").strip()
        sort = request.query_params.get("sort", "")
        sort = sort if sort in ("popular", "rating") else "relevance"
        language = "pt" if request.query_params.get("lang") == "pt" else ""
        popular = sort != "relevance"
        if not query and not genre:
            raise ValidationError({"search": "Informe um título, autor ou gênero para pesquisar."})
        if len(query) > 180 or len(genre) > 100:
            raise ValidationError({"search": "A busca excede o tamanho permitido."})
        try:
            page = max(1, int(request.query_params.get("page", "1")))
        except ValueError as error:
            raise ValidationError({"page": "Informe um número de página válido."}) from error

        local_queryset = Book.objects.all()
        if query:
            local_queryset = local_queryset.filter(Q(title__icontains=query) | Q(author__icontains=query))
        if genre:
            # Obras importadas guardam o gênero do catálogo de origem, muitas vezes em inglês.
            local_queryset = local_queryset.filter(Q(genre__icontains=genre) | Q(genre__icontains=genre_subject(genre)))
        local_count = local_queryset.count()
        local_books = list(local_queryset[(page - 1) * 20:page * 20])
        local_results = []
        for book in local_books:
            item = BookSerializer(book).data
            item.update({"source": "Catálogo MyBooks", "is_external": False, "publication_year": str(book.publication_date.year) if book.publication_date else ""})
            local_results.append(item)

        warning = ""
        try:
            external_results, external_count = search_external_books(query, genre, page, sort=sort, language=language)
        except ExternalBookCatalogError as error:
            external_results, external_count = [], 0
            warning = str(error)

        results = []
        seen = set()
        ordered_results = [*external_results, *local_results] if popular else [*local_results, *external_results]
        for item in ordered_results:
            key = (item["title"].casefold().strip(), item["author"].casefold().strip())
            if key in seen:
                continue
            seen.add(key)
            results.append(item)
        if query and not popular:
            # sorted é estável: dentro de cada faixa, vale a ordem original (local primeiro, depois a da fonte externa).
            # Na mesma faixa, a edição em português (e o catálogo local) vem antes.
            results.sort(key=lambda item: (search_match_rank(query, item), bool(item.get("is_external")) and item.get("language") != "pt"))

        has_next = page < max((local_count + 19) // 20, (external_count + 19) // 20)
        return Response({
            "count": len(results),
            "results": results,
            "next": has_next,
            "previous": page > 1,
            "warning": warning,
            "ranking_basis": (
            "nota média dos leitores" if sort == "rating"
            else next((item.get("popularity_metric") for item in external_results if item.get("popularity_metric")), "") if popular else ""
        ),
        "sort": sort,
        })


class ImportExternalBookView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        provider = request.data.get("provider")
        if provider == "google_books":
            try:
                volume = get_google_volume(request.data.get("source_id"))
            except ExternalBookCatalogError as error:
                return Response({"detail": str(error)}, status=status.HTTP_502_BAD_GATEWAY)
            fields = {
                "title": volume["title"],
                "author": volume["author"],
                "synopsis": volume["synopsis"],
                "genre": volume["genre"],
                "total_pages": volume["total_pages"],
                "cover_url": volume["cover_url"],
                "publication_date": volume["publication_date"],
            }
        elif provider == "open_library":
            source_id = str(request.data.get("source_id") or "")
            if not re.fullmatch(r"OL\d+W", source_id):
                raise ValidationError({"source_id": "O identificador desta obra do Open Library é inválido."})
            # Os dados vêm do Open Library, nunca do cliente: o catálogo é compartilhado entre todos os usuários.
            try:
                volume = get_open_library_work(source_id)
            except ExternalBookCatalogError as error:
                return Response({"detail": str(error)}, status=status.HTTP_502_BAD_GATEWAY)
            fields = {
                "title": volume["title"],
                "author": volume["author"],
                "synopsis": volume["synopsis"],
                "genre": volume["genre"],
                "total_pages": volume["total_pages"],
                "cover_url": volume["cover_url"],
                "publication_date": None,
            }
        else:
            raise ValidationError({"provider": "Esta fonte de livros não é aceita."})

        if not is_trusted_cover_url(fields["cover_url"]):
            fields["cover_url"] = ""

        existing = Book.objects.filter(title__iexact=fields["title"], author__iexact=fields["author"]).first()
        if existing:
            return Response(BookSerializer(existing).data, status=status.HTTP_200_OK)

        serializer = BookSerializer(data=fields)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                book = serializer.save()
        except ValidationError:
            existing = Book.objects.filter(title__iexact=fields["title"], author__iexact=fields["author"]).first()
            if not existing:
                raise
            book = existing
        return Response(BookSerializer(book).data, status=status.HTTP_201_CREATED)

class LibraryEntryViewSet(viewsets.ModelViewSet):
    serializer_class = LibraryEntrySerializer

    def get_queryset(self):
        queryset = LibraryEntry.objects.filter(user=self.request.user).select_related("book").order_by(
            "shelf", "position", "-added_at", "pk"
        )
        search = self.request.query_params.get("search", "").strip()
        genre = self.request.query_params.get("genre", "").strip()
        reading_status = self.request.query_params.get("status", "").strip()
        if search:
            queryset = queryset.filter(Q(book__title__icontains=search) | Q(book__author__icontains=search))
        if genre:
            queryset = queryset.filter(book__genre__icontains=genre)
        if reading_status:
            allowed_statuses = {choice for choice, _label in LibraryEntry.Status.choices}
            if reading_status not in allowed_statuses:
                raise ValidationError({"status": "Use WANT_TO_READ, READING ou READ."})
            queryset = queryset.filter(status=reading_status)
        return queryset

    MAX_FAVORITES = 3

    @action(detail=True, methods=["post", "delete"], url_path="favorite")
    def favorite(self, request, *args, **kwargs):
        """Livros favoritos do perfil: POST marca (até três), DELETE desmarca."""
        entry = self.get_object()
        if request.method == "DELETE":
            entry.favorite_at = None
        elif entry.favorite_at is None:
            taken = LibraryEntry.objects.filter(user=request.user, favorite_at__isnull=False).count()
            if taken >= self.MAX_FAVORITES:
                raise ValidationError({"favorite": f"Você já tem {self.MAX_FAVORITES} favoritos. Tire um antes de escolher outro."})
            entry.favorite_at = timezone.now()
        entry.save(update_fields=["favorite_at"])
        return Response(self.get_serializer(entry).data)

    @action(detail=True, methods=["patch"], url_path="move")
    def move(self, request, *args, **kwargs):
        serializer = LibraryEntryMoveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_shelf = serializer.validated_data["shelf"]
        target_position = serializer.validated_data["position"]
        entry = self.get_object()

        with transaction.atomic():
            entries = list(
                LibraryEntry.objects.select_for_update()
                .filter(user=request.user)
                .select_related("book")
                .order_by("shelf", "position", "-added_at", "pk")
            )
            moving = next((item for item in entries if item.pk == entry.pk), None)
            if moving is None:
                raise ValidationError("Este livro não está na sua biblioteca.")

            highest_shelf = max((item.shelf for item in entries), default=0)
            shelves = {index: [] for index in range(highest_shelf + 1)}
            for item in entries:
                if item.pk != moving.pk:
                    shelves.setdefault(item.shelf, []).append(item)

            if target_shelf > highest_shelf + 1:
                raise ValidationError({"shelf": "Escolha uma prateleira existente ou a próxima prateleira disponível."})
            if target_shelf == highest_shelf + 1:
                last_shelf_count = sum(item.shelf == highest_shelf for item in entries)
                if last_shelf_count < 6:
                    raise ValidationError({"shelf": "A última prateleira precisa estar cheia antes de abrir outra."})
                shelves[target_shelf] = []

            destination = shelves[target_shelf]
            if target_position > len(destination):
                raise ValidationError({"position": "A posição escolhida não existe nessa prateleira."})

            destination.insert(target_position, moving)
            ordered_entries = [item for _, shelf_entries in sorted(shelves.items()) for item in shelf_entries]
            updated_entries = []
            for index, item in enumerate(ordered_entries):
                item.shelf = index // 6
                item.position = index % 6
                updated_entries.append(item)
            LibraryEntry.objects.bulk_update(updated_entries, ["shelf", "position"])

        return Response(self.get_serializer(moving).data)

    @action(detail=True, methods=["patch"], url_path="swap")
    def swap(self, request, *args, **kwargs):
        serializer = LibraryEntrySwapSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_entry_id = serializer.validated_data["target_entry_id"]
        entry = self.get_object()
        if target_entry_id == entry.pk:
            raise ValidationError({"target_entry_id": "Escolha outro livro para trocar de lugar."})

        with transaction.atomic():
            entries = list(
                LibraryEntry.objects.select_for_update()
                .filter(user=request.user)
                .select_related("book")
                .order_by("shelf", "position", "-added_at", "pk")
            )
            moving = next((item for item in entries if item.pk == entry.pk), None)
            target = next((item for item in entries if item.pk == target_entry_id), None)
            if moving is None or target is None:
                raise ValidationError({"target_entry_id": "O outro livro não está na sua biblioteca."})

            moving.shelf, target.shelf = target.shelf, moving.shelf
            moving.position, target.position = target.position, moving.position
            shelves = {}
            for item in entries:
                shelves.setdefault(item.shelf, []).append(item)

            updated_entries = []
            for shelf_index, shelf_entries in enumerate(shelves[index] for index in sorted(shelves)):
                for position, item in enumerate(shelf_entries):
                    item.shelf = shelf_index
                    item.position = position
                    updated_entries.append(item)
            LibraryEntry.objects.bulk_update(updated_entries, ["shelf", "position"])

        return Response(self.get_serializer(moving).data)

    def perform_create(self, serializer):
        # Com `baseline`, a página informada ao pôr na estante ("já estou na 120") é o ponto de partida,
        # não leitura deste período. O livro lido ainda conta como concluído.
        baseline = self.request.data.get("baseline") is True
        with transaction.atomic():
            entry = serializer.save()
            pages = 0 if baseline else entry.pages_read
            if pages or entry.status == LibraryEntry.Status.READ:
                ReadingActivity.objects.create(
                    user=entry.user,
                    book=entry.book,
                    pages_read=pages,
                    books_completed=int(entry.status == LibraryEntry.Status.READ),
                )
            sync_reading(entry, None)
            # Livro que entra já em leitura aparece no progresso.
            if entry.status == LibraryEntry.Status.READING and entry.tracked_at is None:
                entry.tracked_at = timezone.now()
                entry.save(update_fields=["tracked_at"])

    def manual_details(self):
        """Registro feito à mão: dia em que a leitura aconteceu (hoje se vazio), minutos lidos e o que ficou do trecho."""
        data = self.request.data
        details = {"day": None, "moment": None, "minutes": 0, "note": ""}
        if data.get("recorded_on"):
            day = parse_day(data.get("recorded_on"), "recorded_on")
            if day > timezone.localdate():
                raise ValidationError({"recorded_on": "A data da leitura não pode estar no futuro."})
            if day != timezone.localdate():
                details["day"] = day
                details["moment"] = timezone.make_aware(datetime.combine(day, time(12)))
        minutes = data.get("minutes")
        if minutes not in (None, "", 0):
            if isinstance(minutes, bool) or not isinstance(minutes, int) or not 1 <= minutes <= 720:
                raise ValidationError({"minutes": "Informe de 1 a 720 minutos."})
            details["minutes"] = minutes
        note = str(data.get("note") or "").strip()
        if len(note) > 2000:
            raise ValidationError({"note": "A anotação pode ter até 2000 caracteres."})
        details["note"] = note
        return details

    def perform_update(self, serializer):
        previous = serializer.instance
        previous_pages = previous.pages_read
        previous_status = previous.status
        details = self.manual_details()
        moment = details["moment"] or timezone.now()
        # Página inicial de um livro recém-adicionado ("já estou na página 120"): marca onde a pessoa está,
        # mas não é leitura deste período. Só vale enquanto o livro não tem nenhum registro de páginas.
        # Numa releitura, só contam os registros desta leitura (os da anterior ficam no histórico).
        earlier = ReadingActivity.objects.filter(user=previous.user, book=previous.book, pages_read__gt=0)
        current_reading = Reading.objects.filter(entry=previous, finished_on__isnull=True).first()
        if current_reading and Reading.objects.filter(entry=previous).count() > 1:
            earlier = earlier.filter(recorded_at__gte=current_reading.created_at)
        baseline = self.request.data.get("baseline") is True and not earlier.exists()
        # Total da edição corrigido num livro lido: as páginas acompanham o novo total, sem ser leitura nova.
        quiet = baseline or ("page_count" in self.request.data and "pages_read" not in self.request.data)
        with transaction.atomic():
            entry = serializer.save()
            pages_delta = 0 if quiet else max(0, entry.pages_read - previous_pages)
            completed = int(previous_status != LibraryEntry.Status.READ and entry.status == LibraryEntry.Status.READ)
            if pages_delta or completed:
                ReadingActivity.objects.create(
                    user=entry.user,
                    book=entry.book,
                    pages_read=pages_delta,
                    books_completed=completed,
                    recorded_at=moment,
                )
            if entry.pages_read < previous_pages and not quiet:
                self.undo_pages(entry, previous_pages - entry.pages_read)
            if details["minutes"]:
                # Tempo lido fora do cronômetro: uma sessão já encerrada, que termina no momento do registro.
                ReadingSession.objects.create(
                    user=entry.user,
                    book=entry.book,
                    started_at=moment - timedelta(minutes=details["minutes"]),
                    ended_at=moment,
                    duration_seconds=details["minutes"] * 60,
                    start_page=previous_pages,
                    end_page=entry.pages_read,
                )
            if details["note"]:
                ReadingNote.objects.create(user=entry.user, book=entry.book, page=entry.pages_read or None, text=details["note"])
            sync_reading(entry, previous_status, details["day"])
            # Quem registra páginas (ou informa em que página já está) de um livro em andamento quer vê-lo
            # no progresso: ele passa a ser acompanhado.
            if (pages_delta or baseline) and entry.tracked_at is None and entry.status != LibraryEntry.Status.READ:
                entry.tracked_at = timezone.now()
                entry.save(update_fields=["tracked_at"])

    @action(detail=True, methods=["post"])
    def reread(self, request, *args, **kwargs):
        """Começa o livro de novo: a leitura anterior fica no histórico, com datas e nota, e as páginas voltam a zero."""
        entry = self.get_object()
        if entry.status not in (LibraryEntry.Status.READ, LibraryEntry.Status.ABANDONED):
            raise ValidationError({"status": "Só dá para recomeçar um livro lido ou abandonado."})
        with transaction.atomic():
            sync_reading(entry, entry.status)  # fecha uma leitura que tenha ficado aberta
            entry.status = LibraryEntry.Status.READING
            entry.pages_read = 0
            entry.tracked_at = timezone.now()
            entry.save()
            Reading.objects.create(user=entry.user, book=entry.book, entry=entry, status=entry.status, started_on=timezone.localdate())
        return Response(self.get_serializer(entry).data)

    @staticmethod
    def undo_pages(entry, pages):
        """Página corrigida para baixo (erro de digitação): tira as páginas a mais dos registros mais recentes
        do livro, para que gráfico, ritmo e metas não contem leitura que não aconteceu."""
        activities = (
            ReadingActivity.objects.select_for_update()
            .filter(user=entry.user, book=entry.book, pages_read__gt=0)
            .order_by("-recorded_at", "-pk")
        )
        for activity in activities:
            if pages <= 0:
                break
            taken = min(pages, activity.pages_read)
            activity.pages_read -= taken
            pages -= taken
            activity.save(update_fields=["pages_read"])

    def perform_destroy(self, instance):
        instance.delete()

class ReviewViewSet(viewsets.ModelViewSet):
    serializer_class = ReviewSerializer
    def get_queryset(self):
        return Review.objects.filter(user=self.request.user).select_related("book")
    def perform_create(self, serializer):
        serializer.save()

class TrendingBookViewSet(viewsets.ModelViewSet):
    queryset = TrendingBook.objects.select_related("book").all()
    serializer_class = TrendingBookSerializer
    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [permissions.IsAuthenticated()]
        return [permissions.IsAdminUser()]


class SharedLibraryViewSet(viewsets.ModelViewSet):
    serializer_class = SharedLibrarySerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return SharedLibrary.objects.filter(memberships__user=self.request.user).distinct().prefetch_related(
            "memberships__user"
        )

    def perform_update(self, serializer):
        if serializer.instance.owner_id != self.request.user.id:
            raise PermissionDenied("Somente o proprietário pode editar esta biblioteca.")
        serializer.save()

    def perform_destroy(self, instance):
        if instance.owner_id != self.request.user.id:
            raise PermissionDenied("Somente o proprietário pode excluir esta biblioteca.")
        instance.delete()


class SharedLibraryBookViewSet(viewsets.ModelViewSet):
    serializer_class = SharedLibraryBookSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        queryset = SharedLibraryBook.objects.filter(
            shared_library__memberships__user=self.request.user
        ).distinct().select_related("book", "shared_library", "added_by").prefetch_related(
            "reading_states__user"
        )
        search = self.request.query_params.get("search", "").strip()
        genre = self.request.query_params.get("genre", "").strip()
        reading_status = self.request.query_params.get("status", "").strip()
        if search:
            queryset = queryset.filter(Q(book__title__icontains=search) | Q(book__author__icontains=search))
        if genre:
            queryset = queryset.filter(book__genre__icontains=genre)
        if reading_status:
            allowed_statuses = {choice for choice, _label in LibraryEntry.Status.choices}
            if reading_status not in allowed_statuses:
                raise ValidationError({"status": "Use WANT_TO_READ, READING ou READ."})
            queryset = queryset.filter(reading_states__user=self.request.user, reading_states__status=reading_status)
        return queryset.distinct()

    def perform_destroy(self, instance):
        if instance.added_by_id != self.request.user.id:
            raise PermissionDenied("Peça autorização ao responsável para remover este livro.")
        instance.delete()


class SharedLibraryReadingViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = SharedLibraryReadingSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return SharedLibraryReading.objects.filter(user=self.request.user).select_related(
            "user", "book", "shared_book", "shared_library"
        )


class SharedLibraryInvitationViewSet(viewsets.ModelViewSet):
    serializer_class = SharedLibraryInvitationSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        return SharedLibraryInvitation.objects.filter(
            Q(sender=self.request.user) | Q(recipient=self.request.user)
        ).select_related("shared_library", "shared_library__owner", "sender", "recipient").prefetch_related(
            "shared_library__memberships__user"
        )

    def perform_destroy(self, instance):
        if instance.sender_id != self.request.user.id or instance.status != SharedLibraryInvitation.Status.PENDING:
            raise PermissionDenied("Somente quem enviou pode cancelar um convite pendente.")
        instance.delete()

    @action(detail=True, methods=["post"])
    def open(self, request, pk=None):
        invitation = self.get_object()
        if invitation.recipient_id != request.user.id:
            raise PermissionDenied("Somente a pessoa destinatária pode abrir esta carta.")
        if invitation.opened_at is None:
            invitation.opened_at = timezone.now()
            invitation.save(update_fields=["opened_at"])
        return Response(self.get_serializer(invitation).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def accept(self, request, pk=None):
        invitation = self.get_object()
        if invitation.recipient_id != request.user.id:
            raise PermissionDenied("Somente a pessoa convidada pode aceitar este convite.")
        if invitation.status != SharedLibraryInvitation.Status.PENDING:
            raise ValidationError({"status": "Este convite já foi respondido."})

        with transaction.atomic():
            invitation = SharedLibraryInvitation.objects.select_for_update().get(pk=invitation.pk)
            if invitation.status != SharedLibraryInvitation.Status.PENDING:
                raise ValidationError({"status": "Este convite já foi respondido."})
            invitation.status = SharedLibraryInvitation.Status.ACCEPTED
            invitation.responded_at = timezone.now()
            invitation.opened_at = invitation.opened_at or timezone.now()
            invitation.save()
            SharedLibraryMembership.objects.get_or_create(
                shared_library=invitation.shared_library,
                user=request.user,
            )
            for shared_book in invitation.shared_library.books.all():
                ensure_shared_reading_state(shared_book, request.user)

        return Response(self.get_serializer(invitation).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def decline(self, request, pk=None):
        invitation = self.get_object()
        if invitation.recipient_id != request.user.id:
            raise PermissionDenied("Somente a pessoa convidada pode recusar este convite.")
        if invitation.status != SharedLibraryInvitation.Status.PENDING:
            raise ValidationError({"status": "Este convite já foi respondido."})
        invitation.status = SharedLibraryInvitation.Status.DECLINED
        invitation.responded_at = timezone.now()
        invitation.opened_at = invitation.opened_at or timezone.now()
        invitation.save()
        return Response(self.get_serializer(invitation).data, status=status.HTTP_200_OK)


class SharedBookRemovalRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, viewsets.GenericViewSet):
    serializer_class = SharedBookRemovalRequestSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return SharedBookRemovalRequest.objects.filter(
            Q(requested_by=self.request.user) | Q(recipient=self.request.user)
        ).select_related("book", "shared_library", "requested_by", "recipient", "shared_book")

    @action(detail=True, methods=["post"])
    def open(self, request, pk=None):
        removal_request = self.get_object()
        if removal_request.recipient_id != request.user.id:
            raise PermissionDenied("Somente a pessoa destinatária pode abrir esta notificação.")
        if removal_request.opened_at is None:
            removal_request.opened_at = timezone.now()
            removal_request.save(update_fields=["opened_at"])
        return Response(self.get_serializer(removal_request).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        with transaction.atomic():
            removal_request = SharedBookRemovalRequest.objects.select_for_update(of=("self",)).select_related(
                "book", "shared_library", "requested_by", "recipient"
            ).get(pk=self.get_object().pk)
            if removal_request.recipient_id != request.user.id:
                raise PermissionDenied("Somente quem adicionou o livro pode decidir esta solicitação.")
            if removal_request.status != SharedBookRemovalRequest.Status.PENDING:
                raise ValidationError({"status": "Esta solicitação já foi respondida."})
            shared_book = removal_request.shared_book
            if shared_book is None:
                raise ValidationError({"shared_book_id": "O livro já não está na estante compartilhada."})
            shared_book = SharedLibraryBook.objects.select_for_update().get(pk=shared_book.pk)
            removal_request.status = SharedBookRemovalRequest.Status.APPROVED
            removal_request.responded_at = timezone.now()
            removal_request.opened_at = removal_request.opened_at or timezone.now()
            removal_request.save()
            shared_book.delete()
            removal_request.refresh_from_db()
        return Response(self.get_serializer(removal_request).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def deny(self, request, pk=None):
        removal_request = self.get_object()
        if removal_request.recipient_id != request.user.id:
            raise PermissionDenied("Somente quem adicionou o livro pode decidir esta solicitação.")
        if removal_request.status != SharedBookRemovalRequest.Status.PENDING:
            raise ValidationError({"status": "Esta solicitação já foi respondida."})
        removal_request.status = SharedBookRemovalRequest.Status.DENIED
        removal_request.responded_at = timezone.now()
        removal_request.opened_at = removal_request.opened_at or timezone.now()
        removal_request.save()
        return Response(self.get_serializer(removal_request).data, status=status.HTTP_200_OK)


# ---------- Leituras e diário (Fase 2: liberdade no registro) ----------

OPEN_STATUSES = (LibraryEntry.Status.READING, LibraryEntry.Status.PAUSED)
CLOSED_STATUSES = (LibraryEntry.Status.READ, LibraryEntry.Status.ABANDONED)


def parse_day(value, field):
    """Data no formato AAAA-MM-DD, ou erro de validação no campo."""
    try:
        return date.fromisoformat(str(value))
    except ValueError as error:
        raise ValidationError({field: "Use uma data no formato AAAA-MM-DD."}) from error


def sync_reading(entry, previous_status, day=None):
    """Mantém a leitura aberta do livro em dia com a situação na estante.

    Começar (Lendo ou Pausado) abre uma leitura; Lido ou Abandonado a fecham na data do registro;
    voltar para "Quero ler" desfaz a leitura aberta, que não chegou a acontecer."""
    day = day or timezone.localdate()
    current = Reading.objects.filter(entry=entry, finished_on__isnull=True).order_by("-started_on", "-pk").first()
    status_value = entry.status
    if status_value == LibraryEntry.Status.WANT_TO_READ:
        if current:
            current.delete()
        return None
    if current is None:
        if status_value in CLOSED_STATUSES and previous_status == status_value:
            return None
        current = Reading(user=entry.user, book=entry.book, entry=entry, started_on=day)
    elif current.started_on > day:
        current.started_on = day
    current.status = status_value
    if status_value in CLOSED_STATUSES:
        current.finished_on = max(day, current.started_on)
    current.save()
    return current


class ReadingViewSet(viewsets.ModelViewSet):
    """Histórico de leituras do próprio usuário. Filtro: ?entry=<id>. Edita datas, nota e impressões;
    apaga só leituras já encerradas (a aberta segue a situação do livro)."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ReadingSerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self):
        queryset = Reading.objects.filter(user=self.request.user).select_related("book")
        entry = self.request.query_params.get("entry", "").strip()
        if entry:
            if not entry.isdigit():
                raise ValidationError({"entry": "Informe o código do livro na sua biblioteca."})
            queryset = queryset.filter(entry_id=int(entry))
        return queryset

    def perform_destroy(self, instance):
        if instance.finished_on is None:
            raise ValidationError({"detail": "A leitura em andamento acompanha a situação do livro; mude a situação em vez de apagar."})
        instance.delete()


class ReadingLogView(APIView):
    """Diário de um livro: páginas registradas e sessões de leitura, do mais novo para o mais antigo.

    GET  /api/library/<id>/log/
    PATCH /api/reading-log/pages/<id>/   {"recorded_on", "pages"}
    PATCH /api/reading-log/session/<id>/ {"recorded_on", "minutes"}
    DELETE nas mesmas rotas apaga o registro; a sequência de dias e as metas são recalculadas a partir deles."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, entry_id):
        entry = LibraryEntry.objects.filter(pk=entry_id, user=request.user).select_related("book").first()
        if entry is None:
            raise NotFound("Este livro não está na sua biblioteca.")
        items = [
            {
                "kind": "pages",
                "id": activity.id,
                "at": activity.recorded_at,
                "pages": activity.pages_read,
                "finished": bool(activity.books_completed),
            }
            for activity in ReadingActivity.objects.filter(user=request.user, book=entry.book).filter(
                Q(pages_read__gt=0) | Q(books_completed__gt=0)
            )
        ]
        items += [
            {
                "kind": "session",
                "id": session.id,
                "at": session.ended_at,
                "started_at": session.started_at,
                "minutes": round(session.duration_seconds / 60),
                "pages": session.pages,
            }
            # Como nas estatísticas: toque acidental no cronômetro (menos de 30 s) não é leitura.
            for session in ReadingSession.objects.filter(
                user=request.user, book=entry.book, ended_at__isnull=False, duration_seconds__gte=MIN_SESSION_SECONDS
            )
        ]
        items.sort(key=lambda item: item["at"], reverse=True)
        return Response({"entry": entry.id, "items": items})


def moved_to_day(moment, day):
    """O mesmo horário em outro dia (fuso local)."""
    local = timezone.localtime(moment)
    return timezone.make_aware(datetime.combine(day, local.time().replace(tzinfo=None)))


# Teto de páginas num registro do diário: sem ele, um número enorme estoura o inteiro do banco (erro 500).
MAX_LOG_PAGES = 10000


class ReadingLogItemView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def item(self, request, kind, item_id):
        model = {"pages": ReadingActivity, "session": ReadingSession}.get(kind)
        if model is None:
            raise NotFound("Registro não encontrado.")
        item = model.objects.select_for_update().filter(pk=item_id, user=request.user).first()
        if item is None or (kind == "session" and item.ended_at is None):
            raise NotFound("Registro não encontrado.")
        return item

    @staticmethod
    def entry_for(item):
        return LibraryEntry.objects.select_for_update().select_related("book").filter(user=item.user, book=item.book).first()

    @staticmethod
    def set_entry_pages(entry, pages):
        """Página atual depois de mudar as páginas de um registro (sem passar do total nem de zero)."""
        if entry is None:
            return
        if entry.status == LibraryEntry.Status.READ:
            raise ValidationError({"pages": "Este livro está como lido; mude a situação antes de mexer nas páginas."})
        total = entry.total_pages
        entry.pages_read = max(0, min(pages, total) if total else pages)
        entry.save(update_fields=["pages_read"])

    def patch(self, request, kind, item_id):
        with transaction.atomic():
            item = self.item(request, kind, item_id)
            day = request.data.get("recorded_on")
            if day:
                day = parse_day(day, "recorded_on")
                if day > timezone.localdate():
                    raise ValidationError({"recorded_on": "A data da leitura não pode estar no futuro."})
            if kind == "pages":
                if day:
                    item.recorded_at = moved_to_day(item.recorded_at, day)
                if "pages" in request.data:
                    pages = request.data.get("pages")
                    if isinstance(pages, bool) or not isinstance(pages, int) or not 0 <= pages <= MAX_LOG_PAGES:
                        raise ValidationError({"pages": f"Informe de 0 a {MAX_LOG_PAGES} páginas."})
                    entry = self.entry_for(item)
                    if entry is not None:
                        self.set_entry_pages(entry, entry.pages_read + pages - item.pages_read)
                    item.pages_read = pages
                item.save()
                return Response({"kind": kind, "id": item.id, "at": item.recorded_at, "pages": item.pages_read})
            if day:
                item.started_at = moved_to_day(item.started_at, day)
                item.ended_at = moved_to_day(item.ended_at, day)
                if item.ended_at < item.started_at:
                    item.ended_at = item.started_at + timedelta(seconds=item.duration_seconds)
            if "minutes" in request.data:
                minutes = request.data.get("minutes")
                if isinstance(minutes, bool) or not isinstance(minutes, int) or not 1 <= minutes <= 720:
                    raise ValidationError({"minutes": "Informe de 1 a 720 minutos."})
                item.duration_seconds = minutes * 60
                item.ended_at = item.started_at + timedelta(minutes=minutes)
            item.save()
            return Response({"kind": kind, "id": item.id, "at": item.ended_at, "minutes": round(item.duration_seconds / 60)})

    def delete(self, request, kind, item_id):
        with transaction.atomic():
            item = self.item(request, kind, item_id)
            if kind == "pages":
                if item.books_completed:
                    raise ValidationError({"detail": "Este registro marca o fim do livro; mude a situação do livro em vez de apagar."})
                entry = self.entry_for(item)
                if entry is not None and item.pages_read:
                    self.set_entry_pages(entry, entry.pages_read - item.pages_read)
            item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WordDefinitionView(APIView):
    """Verbete de uma palavra para consultar durante a leitura: ?word=<palavra>&lang=pt|en."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "word_lookup"

    def get(self, request):
        word = word_lookup.clean_word(request.query_params.get("word", ""))
        language = request.query_params.get("lang", "pt")
        if language not in word_lookup.DICTIONARY_LANGUAGES:
            raise ValidationError({"lang": "Escolha português ou inglês."})
        if not word:
            raise ValidationError({"word": "Digite a palavra que quer consultar."})
        if len(word) > word_lookup.MAX_WORD or len(word.split()) > 3:
            raise ValidationError({"word": "Consulte uma palavra ou expressão curta."})
        try:
            return Response(word_lookup.define(word, language))
        except word_lookup.NotFound:
            return Response({"detail": f"Não achamos “{word}” no dicionário."}, status=status.HTTP_404_NOT_FOUND)
        except word_lookup.WordLookupError as error:
            return Response({"detail": str(error)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


class TranslationView(APIView):
    """Tradução de uma palavra ou trecho curto. Corpo: {text, source, target}; idiomas em word_lookup.TRANSLATION_LANGUAGES."""

    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "word_lookup"

    def post(self, request):
        text = str(request.data.get("text", "")).strip()
        source = str(request.data.get("source", ""))
        target = str(request.data.get("target", ""))
        languages = word_lookup.TRANSLATION_LANGUAGES
        if source not in languages or target not in languages:
            raise ValidationError({"target": "Escolha os idiomas da lista."})
        if source == target:
            raise ValidationError({"target": "Escolha dois idiomas diferentes."})
        if not text:
            raise ValidationError({"text": "Digite o que quer traduzir."})
        if len(text) > word_lookup.MAX_TEXT:
            raise ValidationError({"text": f"Traduza até {word_lookup.MAX_TEXT} caracteres por vez."})
        try:
            return Response(word_lookup.translate(text, source, target))
        except word_lookup.WordLookupError as error:
            return Response({"detail": str(error)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

