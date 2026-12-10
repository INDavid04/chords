import json
import sys
from functools import lru_cache
from sentence_transformers import SentenceTransformer

MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
EXPECTED_DIM = 384


@lru_cache(maxsize=1)
def get_model() -> SentenceTransformer:
    return SentenceTransformer(MODEL_NAME)


def embed_text(text: str) -> list[float]:
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("Textul pentru embedding nu poate fi gol.")

    model = get_model()
    vector = model.encode(cleaned, normalize_embeddings=True)
    result = [float(x) for x in vector.tolist()]

    if len(result) != EXPECTED_DIM:
        raise RuntimeError(f"Dimensiune neasteptata: {len(result)} (asteptat {EXPECTED_DIM})")

    return result


def embed_batch(items: list[dict]) -> list[dict]:
    valid_items = []
    texts = []
    for item in items:
        text = str(item.get("text", "")).strip()
        if not text:
            raise ValueError(f"Textul pentru embedding nu poate fi gol (id={item.get('id')}).")
        valid_items.append(item)
        texts.append(text)

    if not texts:
        return []

    model = get_model()
    vectors = model.encode(texts, normalize_embeddings=True, batch_size=32, show_progress_bar=False)

    results = []
    for item, vec in zip(valid_items, vectors):
        values = [float(x) for x in vec.tolist()]
        if len(values) != EXPECTED_DIM:
            raise RuntimeError(f"Dimensiune neasteptata: {len(values)} (asteptat {EXPECTED_DIM})")
        results.append({"id": item["id"], "v": values})

    return results


def main() -> None:
    if len(sys.argv) == 2 and sys.argv[1] == "--batch":
        items = [json.loads(line) for line in sys.stdin if line.strip()]
        for out in embed_batch(items):
            print(json.dumps(out))
        return

    if len(sys.argv) < 2:
        print("Utilizare: python embed.py \"textul tau aici\" | python embed.py --batch", file=sys.stderr)
        sys.exit(1)

    text = " ".join(sys.argv[1:])
    embedding = embed_text(text)
    print(json.dumps(embedding))


if __name__ == "__main__":
    main()
