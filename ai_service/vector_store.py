import logging
from typing import List, Optional
from langchain_core.documents import Document

logger = logging.getLogger(__name__)

_retriever = None

def get_vector_retriever(k: int = 4):
    """
    Get or initialize the vector retriever singleton over MENTAL_HEALTH_DOCUMENTS.
    Uses HuggingFaceEmbeddings ('sentence-transformers/all-MiniLM-L6-v2').
    """
    global _retriever
    if _retriever is not None:
        return _retriever

    try:
        from ai_service.knowledge_base import MENTAL_HEALTH_DOCUMENTS
        from ai_service.config import settings
    except ModuleNotFoundError:
        from knowledge_base import MENTAL_HEALTH_DOCUMENTS
        from config import settings


    logger.info("Initializing vector store retriever with model: %s", settings.embedding_model_name)

    embeddings = None
    try:
        from langchain_community.embeddings import HuggingFaceEmbeddings
        embeddings = HuggingFaceEmbeddings(model_name=settings.embedding_model_name)
    except Exception as e:
        logger.warning("Could not initialize HuggingFaceEmbeddings: %s. Falling back to default/fake embeddings.", str(e))

    vector_store = None
    if embeddings is not None:
        try:
            from langchain_community.vectorstores import FAISS
            vector_store = FAISS.from_documents(MENTAL_HEALTH_DOCUMENTS, embeddings)
            logger.info("✅ FAISS vector store created with %d documents", len(MENTAL_HEALTH_DOCUMENTS))
        except Exception as e:
            logger.warning("FAISS init failed: %s. Trying InMemoryVectorStore fallback.", str(e))
            try:
                from langchain_core.vectorstores import InMemoryVectorStore
                vector_store = InMemoryVectorStore.from_documents(MENTAL_HEALTH_DOCUMENTS, embeddings)
                logger.info("✅ InMemoryVectorStore created with %d documents", len(MENTAL_HEALTH_DOCUMENTS))
            except Exception as ex:
                logger.error("InMemoryVectorStore init failed: %s", str(ex))

    if vector_store is not None:
        _retriever = vector_store.as_retriever(search_kwargs={"k": k})
        return _retriever
    else:
        # Fallback keyword retriever if vector embeddings fail
        class KeywordFallbackRetriever:
            def invoke(self, query: str, **kwargs) -> List[Document]:
                query_lower = query.lower()
                results = []
                for doc in MENTAL_HEALTH_DOCUMENTS:
                    if any(word in doc.page_content.lower() for word in query_lower.split() if len(word) > 3):
                        results.append(doc)
                return results[:k] or MENTAL_HEALTH_DOCUMENTS[:k]
            
            def get_relevant_documents(self, query: str, **kwargs) -> List[Document]:
                return self.invoke(query)

        logger.info("Using KeywordFallbackRetriever for RAG")
        _retriever = KeywordFallbackRetriever()
        return _retriever

def retrieve_documents(query: str, k: int = 4) -> List[Document]:
    retriever = get_vector_retriever(k=k)
    if hasattr(retriever, "invoke"):
        return retriever.invoke(query)
    elif hasattr(retriever, "get_relevant_documents"):
        return retriever.get_relevant_documents(query)
    return []
