FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev gcc && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Second opinion for tomato leaf photos (CC BY 4.0, credit in README). The build stops if the file is not the expected one.
ENV LEAF_MODEL_URL=https://github.com/zenilt-lab/farm-ai/releases/download/leaf-model-1/tomato-leaf.onnx \
    LEAF_MODEL_SHA256=dbfc4c7517af72b5767498837d0b9e334450acd301c675b362cf608d58fe5edf
RUN python -c "import hashlib,os,urllib.request; d=urllib.request.urlopen(os.environ['LEAF_MODEL_URL'],timeout=120).read(); assert hashlib.sha256(d).hexdigest()==os.environ['LEAF_MODEL_SHA256']; os.makedirs('models',exist_ok=True); open('models/tomato-leaf.onnx','wb').write(d)"

COPY app ./app
COPY alembic.ini .

RUN mkdir -p /app/data /app/uploads

EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
