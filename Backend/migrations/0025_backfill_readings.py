from django.db import migrations
from django.utils import timezone


def backfill(apps, schema_editor):
    """Uma leitura para cada livro já começado ou lido: começa no dia em que entrou na estante e,
    se lido, termina no dia em que foi concluído (ou no mesmo dia, sem esse registro)."""
    LibraryEntry = apps.get_model("Backend", "LibraryEntry")
    Reading = apps.get_model("Backend", "Reading")
    ReadingActivity = apps.get_model("Backend", "ReadingActivity")
    readings = []
    for entry in LibraryEntry.objects.exclude(status="WANT_TO_READ").iterator():
        started = timezone.localtime(entry.added_at).date()
        first = ReadingActivity.objects.filter(user_id=entry.user_id, book_id=entry.book_id).order_by("recorded_at").first()
        if first:
            started = min(started, timezone.localtime(first.recorded_at).date())
        finished = None
        if entry.status in ("READ", "ABANDONED"):
            done = (
                ReadingActivity.objects.filter(user_id=entry.user_id, book_id=entry.book_id, books_completed__gt=0)
                .order_by("-recorded_at")
                .first()
            )
            finished = max(started, timezone.localtime(done.recorded_at).date()) if done else started
        readings.append(
            Reading(user_id=entry.user_id, book_id=entry.book_id, entry_id=entry.id, status=entry.status, started_on=started, finished_on=finished)
        )
    Reading.objects.bulk_create(readings)


class Migration(migrations.Migration):
    dependencies = [("Backend", "0024_readings_and_paused_status")]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
