import os
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_name: str = "Zen Python AI Microservice"
    environment: str = "development"
    port: int = 8000
    host: str = "0.0.0.0"
    
    # LLM Settings
    groq_api_key: str = ""
    llm_model: str = "llama-3.3-70b-versatile"
    temperature: float = 0.7
    max_tokens: int = 1024
    
    # Embedding Model Settings
    embedding_model_name: str = "sentence-transformers/all-MiniLM-L6-v2"
    
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

settings = Settings()
