FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY index.html styles.css config.js app.js server.py ./
COPY assets ./assets

ENV HOST=0.0.0.0
ENV PORT=8765

EXPOSE 8765

CMD ["python", "server.py"]
