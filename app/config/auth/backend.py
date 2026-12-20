from fastapi_users.authentication import AuthenticationBackend, BearerTransport

from app.config.auth.strategy import get_database_strategy

bearer_transport = BearerTransport(tokenUrl="auth/login")
auth_backend = AuthenticationBackend(
    name="database",
    transport=bearer_transport,
    get_strategy=get_database_strategy,
)
