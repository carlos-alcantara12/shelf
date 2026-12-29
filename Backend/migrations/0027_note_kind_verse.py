from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('Backend', '0026_session_pause_note_kind_edition_pages'),
    ]

    operations = [
        migrations.AlterField(
            model_name='readingnote',
            name='kind',
            field=models.CharField(choices=[('IDEA', 'Ideia'), ('QUOTE', 'Citação'), ('VERSE', 'Verso')], default='IDEA', max_length=5, verbose_name='tipo'),
        ),
    ]
