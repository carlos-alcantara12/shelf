from rest_framework.routers import DefaultRouter
from django.urls import include, path
from .diagnostic.views import (
    DiagnosticBookCoverView,
    DiagnosticEvaluateView,
    DiagnosticNextView,
    DiagnosticProfileView,
    DiagnosticQuestionsView,
    DiagnosticRecommendationsView,
)
from .views import (
    BookViewSet,
    BookDiscoveryView,
    CurrentUserView,
    HealthCheckView,
    ImportExternalBookView,
    LibraryEntryViewSet,
    MailboxView,
    RegisterView,
    ReadingGoalView,
    ReadingProgressView,
    ReadingNoteViewSet,
    ReadingSessionView,
    ReadingTaskViewSet,
    ReadingStatsView,
    ReviewViewSet,
    SharedBookRemovalRequestViewSet,
    SharedLibraryBookViewSet,
    SharedLibraryInvitationViewSet,
    SharedLibraryReadingViewSet,
    SharedLibraryViewSet,
    TranslationView,
    TrendingBookViewSet,
    WordDefinitionView,
    ReadingViewSet,
    ReadingLogView,
    ReadingLogItemView,
)

router = DefaultRouter()
router.register("books", BookViewSet, basename="book")
router.register("library", LibraryEntryViewSet, basename="library-entry")
router.register("reviews", ReviewViewSet, basename="review")
router.register("reading-tasks", ReadingTaskViewSet, basename="reading-task")
router.register("reading-notes", ReadingNoteViewSet, basename="reading-note")
router.register("trending", TrendingBookViewSet, basename="trending")
router.register("readings", ReadingViewSet, basename="reading")
router.register("shared-libraries", SharedLibraryViewSet, basename="shared-library")
router.register("shared-books", SharedLibraryBookViewSet, basename="shared-book")
router.register("shared-reading", SharedLibraryReadingViewSet, basename="shared-reading")
router.register("shared-invitations", SharedLibraryInvitationViewSet, basename="shared-invitation")
router.register("shared-removal-requests", SharedBookRemovalRequestViewSet, basename="shared-removal-request")

urlpatterns = [
    path("books/discover/", BookDiscoveryView.as_view(), name="book-discovery"),
    path("books/import/", ImportExternalBookView.as_view(), name="book-import"),
    path("auth/register/", RegisterView.as_view(), name="register"),
    path("auth/me/", CurrentUserView.as_view(), name="current-user"),
    path("health/", HealthCheckView.as_view(), name="health"),
    path("diagnostic/questions/", DiagnosticQuestionsView.as_view(), name="diagnostic-questions"),
    path("diagnostic/next/", DiagnosticNextView.as_view(), name="diagnostic-next"),
    path("diagnostic/evaluate/", DiagnosticEvaluateView.as_view(), name="diagnostic-evaluate"),
    path("diagnostic/recommendations/", DiagnosticRecommendationsView.as_view(), name="diagnostic-recommendations"),
    path("diagnostic/books/<slug:book_id>/cover/", DiagnosticBookCoverView.as_view(), name="diagnostic-book-cover"),
    path("diagnostic/profile/", DiagnosticProfileView.as_view(), name="diagnostic-profile"),
    path("mailbox/", MailboxView.as_view(), name="mailbox"),
    path("dictionary/", WordDefinitionView.as_view(), name="dictionary"),
    path("translate/", TranslationView.as_view(), name="translate"),
    path("reading-stats/", ReadingStatsView.as_view(), name="reading-stats"),
    path("library/<int:entry_id>/log/", ReadingLogView.as_view(), name="reading-log"),
    path("reading-log/<str:kind>/<int:item_id>/", ReadingLogItemView.as_view(), name="reading-log-item"),
    path("reading-goal/", ReadingGoalView.as_view(), name="reading-goal"),
    path("reading-progress/", ReadingProgressView.as_view(), name="reading-progress"),
    path("reading-progress/<int:entry_id>/", ReadingProgressView.as_view(), name="reading-progress-entry"),
    path("reading-sessions/", ReadingSessionView.as_view(), name="reading-session-current"),
    path("reading-sessions/<int:session_id>/", ReadingSessionView.as_view(), name="reading-session-detail"),
    path("reading-sessions/<str:action>/", ReadingSessionView.as_view(), name="reading-session-action"),
    path("", include(router.urls)),
]
