import django.core.validators
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('Backend', '0025_backfill_readings'),
    ]

    operations = [
        migrations.AddField(
            model_name='libraryentry',
            name='page_count',
            field=models.PositiveIntegerField(blank=True, null=True, validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(20000)], verbose_name='páginas da sua edição'),
        ),
        migrations.AddField(
            model_name='readingnote',
            name='kind',
            field=models.CharField(choices=[('IDEA', 'Ideia'), ('QUOTE', 'Citação')], default='IDEA', max_length=5, verbose_name='tipo'),
        ),
        migrations.AddField(
            model_name='readingsession',
            name='paused_at',
            field=models.DateTimeField(blank=True, null=True, verbose_name='pausada em'),
        ),
        migrations.AddField(
            model_name='readingsession',
            name='paused_seconds',
            field=models.PositiveIntegerField(default=0, verbose_name='segundos em pausa'),
        ),
    ]
