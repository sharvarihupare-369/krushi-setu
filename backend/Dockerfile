FROM ghcr.io/astral-sh/uv:0.13.15 AS uv
FROM python:3.14-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /service
ENV PATH="/service/.venv/bin:$PATH" PYTHONUNBUFFERED=1
COPY pyproject.toml uv.lock ./
COPY app app
RUN uv sync --frozen --no-dev && useradd --create-home officer && mkdir private-files && chown officer private-files
COPY alembic alembic
COPY alembic.ini .
USER officer
CMD ["sh","-c","alembic upgrade head && if [ \"$DEMO\" = true ]; then python -m app.samples; fi && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --no-access-log"]
