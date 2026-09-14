from fastapi_users.authentication import AuthenticationBackend, BearerTransport

from app.config.auth.strategy import get_database_strategy

SECRET = "SECRET"

bearer_transport = BearerTransport(tokenUrl="auth/jwt/login")
auth_backend = AuthenticationBackend(
    name="jwt",
    transport=bearer_transport,
    get_strategy=get_database_strategy,
)
