from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # SQLite locally; on Supabase use postgresql+asyncpg://...
    database_url: str = "sqlite+aiosqlite:///./agentcombat.db"

    # From the Pi Developer Portal -> your app -> API Key
    pi_api_key: str = ""
    pi_api_base: str = "https://api.minepi.com"

    # Signs our own session tokens. Use a long random string in production.
    secret_key: str = "change-me"
    session_hours: int = 72

    # Comma-separated list of frontend origins allowed by CORS
    frontend_origins: str = "http://localhost:3000"

    # Local testing only: lets /auth/dev-login create a user without Pi.
    # Never turn this on in production.
    dev_login: bool = False

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.frontend_origins.split(",") if o.strip()]


settings = Settings()
