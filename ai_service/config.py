import os
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_name: str = "Zen Python AI Microservice"
    environment: str = "development"
    port: int = 8000
    host: str = "0.0.0.0"
    
    # LLM Settings
    groq_api_key: str = ""
    llm_model: str = "openai/gpt-oss-20b"
    temperature: float = 0.7
    max_tokens: int = 1024
    
    # Embedding Model Settings
    embedding_model_name: str = "sentence-transformers/all-MiniLM-L6-v2"

    # Security — lock down the microservice
    # Shared secret required in the `x-internal-secret` header. When empty
    # (local dev), the check is skipped. Set it in production so only the Node
    # API can reach this service.
    internal_api_secret: str = ""
    # Comma-separated list of allowed CORS origins (the Node API / client).
    allowed_origins: str = "http://localhost:3000,http://localhost:5000"

    # Always load ai_service/.env regardless of the working directory.
    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(__file__), ".env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

settings = Settings()
