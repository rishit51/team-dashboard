import asyncio
from io import StringIO
from unittest.mock import MagicMock

import pytest
from alembic import command
from alembic.config import Config
from pydantic import ValidationError

from app.config import settings as settings_module
from app.config.auth.strategy import get_database_strategy
from app.config.auth.user_manager import UserManager, get_user_manager
from app.config.settings import PROJECT_ROOT, Settings, get_settings


@pytest.fixture(autouse=True)
def isolated_configuration(monkeypatch):
    for field in Settings.model_fields:
        monkeypatch.delenv(field.upper(), raising=False)
        monkeypatch.delenv(field, raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_defaults_preserve_local_development_configuration():
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_password="test-only-password",
    )
    url = settings.async_database_url
    assert (url.host, url.port, url.username, url.database) == (
        "127.0.0.1",
        8050,
        "postgres",
        "inventory",
    )
    assert url.drivername == "postgresql+asyncpg"
    assert settings.sync_database_url.drivername == "postgresql+psycopg2"
    assert settings.access_token_lifetime_seconds == 3600


def test_secret_and_credential_defaults_are_removed():
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, secret="test-only-secret")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, postgres_password="test-only-password")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, secret="   ", postgres_password="test-only-password")
    with pytest.raises(ValidationError):
        Settings(_env_file=None, secret="test-only-secret", postgres_password="   ")


def test_environment_overrides_dotenv_and_unknown_keys_are_ignored(
    tmp_path, monkeypatch
):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "POSTGRES_HOST=file-host\nPOSTGRES_PORT=5433\n"
        "POSTGRES_PASSWORD=file-password\n"
        "POSTGRES_DB=file-db\nSECRET=file-secret\nUNRELATED_VARIABLE=ignored\n"
    )
    monkeypatch.setenv("POSTGRES_HOST", "environment-host")
    monkeypatch.setenv("POSTGRES_PORT", "5434")
    settings = Settings(_env_file=env_file)
    assert settings.async_database_url.host == "environment-host"
    assert settings.async_database_url.port == 5434
    assert settings.async_database_url.database == "file-db"
    assert settings.secret.get_secret_value() == "file-secret"


def test_default_dotenv_location_is_independent_of_working_directory(
    tmp_path, monkeypatch
):
    monkeypatch.chdir(tmp_path)
    assert Settings.model_config["env_file"] == PROJECT_ROOT / ".env"


def test_reserved_characters_in_credentials_are_preserved():
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_user="user@team",
        postgres_password="p@ss:/#?%word",
    )
    assert settings.async_database_url.username == "user@team"
    assert settings.async_database_url.password == "p@ss:/#?%word"
    assert settings.sync_database_url.password == "p@ss:/#?%word"


def test_secrets_are_hidden_in_representations():
    settings = Settings(
        _env_file=None,
        secret="auth-private-value",
        postgres_password="postgres-private-value",
        dev_database="postgresql://user:dev-private-value@localhost/team",
        test_database="postgresql://user:test-private-value@localhost/team_test",
    )
    for secret in (
        "auth-private-value",
        "postgres-private-value",
        "dev-private-value",
        "test-private-value",
    ):
        assert secret not in repr(settings)
        assert secret not in str(settings.async_database_url)


@pytest.mark.parametrize("port", [0, -1, 65536, "invalid"])
def test_invalid_ports_are_rejected(port):
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            secret="test-only-secret",
            postgres_password="test-only-password",
            postgres_port=port,
        )


@pytest.mark.parametrize("lifetime", [0, -1])
def test_token_lifetime_must_be_positive(lifetime):
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            secret="test-only-secret",
            postgres_password="test-only-password",
            access_token_lifetime_seconds=lifetime,
        )


@pytest.mark.parametrize("field", ["dev_database", "test_database"])
def test_non_postgresql_urls_are_rejected(field):
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            secret="test-only-secret",
            postgres_password="test-only-password",
            **{field: "sqlite:///database.db"},
        )


def test_legacy_database_url_overrides_connection_fields_for_app_and_migrations():
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_host="unused-host",
        dev_database="postgresql://user:p%40ss%25word@database:5433/team",
    )
    for url in (settings.async_database_url, settings.sync_database_url):
        assert (url.host, url.port, url.database) == ("database", 5433, "team")
        assert url.password == "p@ss%word"


def test_test_database_is_optional_until_database_tests_request_it():
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_password="test-only-password",
    )
    with pytest.raises(ValueError, match="TEST_DATABASE must be configured"):
        _ = settings.test_database_url
    assert settings.async_database_url.database == "inventory"


def test_test_database_uses_sync_driver_without_changing_development_database():
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_password="test-only-password",
        test_database="postgresql+asyncpg://user:pass@test-db:8051/test_team",
    )
    assert settings.test_database_url.drivername == "postgresql+psycopg2"
    assert settings.test_database_url.host == "test-db"
    assert settings.async_database_url.host == "127.0.0.1"


def test_settings_provider_is_cached(monkeypatch):
    monkeypatch.setenv("SECRET", "test-only-secret")
    monkeypatch.setenv("POSTGRES_PASSWORD", "test-only-password")
    monkeypatch.setenv("POSTGRES_PORT", "5433")
    first = get_settings()
    monkeypatch.setenv("POSTGRES_PORT", "5434")
    assert get_settings() is first
    assert first.postgres_port == 5433
    get_settings.cache_clear()
    assert get_settings().postgres_port == 5434


def test_authentication_uses_supplied_settings():
    settings = Settings(
        _env_file=None,
        secret="configured-auth-secret",
        postgres_password="test-only-password",
        access_token_lifetime_seconds=120,
    )
    manager = UserManager(MagicMock(), settings)
    assert manager.reset_password_token_secret == "configured-auth-secret"
    assert manager.verification_token_secret == "configured-auth-secret"
    strategy = get_database_strategy(MagicMock(), settings)
    assert strategy.lifetime_seconds == 120


def test_user_manager_dependency_passes_settings():
    async def check_dependency():
        settings = Settings(
            _env_file=None,
            secret="injected-secret",
            postgres_password="test-only-password",
        )
        dependency = get_user_manager(MagicMock(), settings)
        try:
            manager = await anext(dependency)
            assert manager.reset_password_token_secret == "injected-secret"
        finally:
            await dependency.aclose()

    asyncio.run(check_dependency())


def test_user_manager_hooks_never_print_tokens(capsys):
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        postgres_password="test-only-password",
    )
    manager = UserManager(MagicMock(), settings)
    user = MagicMock(id=42)

    async def exercise():
        await manager.on_after_register(user)
        await manager.on_after_forgot_password(user, "reset-secret-token-xyz")
        await manager.on_after_request_verify(user, "verify-secret-token-xyz")

    asyncio.run(exercise())
    output = capsys.readouterr().out
    assert "reset-secret-token-xyz" not in output
    assert "verify-secret-token-xyz" not in output


@pytest.mark.parametrize("section", ["devdb", "testdb"])
def test_offline_migrations_use_settings_without_url_interpolation(
    section, monkeypatch
):
    settings = Settings(
        _env_file=None,
        secret="test-only-secret",
        dev_database="postgresql://user:p%40ss%25word@dev-db/team",
        test_database="postgresql://user:p%40ss%25word@test-db/team_test",
    )
    monkeypatch.setattr(settings_module, "get_settings", lambda: settings)
    output = StringIO()
    config = Config(
        str(PROJECT_ROOT / "alembic.ini"), ini_section=section, output_buffer=output
    )
    command.upgrade(config, "91ac40b5e201", sql=True)
    assert "CREATE TABLE projects" in output.getvalue()
    assert "CREATE TABLE task" in output.getvalue()
