# Build from the repository root:
#   docker build -f api/Dockerfile -t zdravoletie-api .
#
# The interpreter is pinned here on purpose. Hosts have ignored runtime.txt and
# .python-version before and picked a Python with no wheels for the pinned
# numpy and pyarrow.
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MPLBACKEND=Agg \
    MPLCONFIGDIR=/app/.cache/matplotlib \
    NUMBA_CACHE_DIR=/tmp/numba

WORKDIR /app

COPY api/requirements.txt api/requirements.txt
RUN pip install -r api/requirements.txt

COPY core core
COPY api api
COPY models models
COPY results results
COPY data/demo_population.csv data/demo_population.csv

ARG GIT_SHA=unknown
ENV GIT_SHA=${GIT_SHA}

# The machine starts from cold on the first request after an idle spell, so
# what can be prepared once is prepared here: bytecode for the application and
# its dependencies, and matplotlib's font cache.
RUN useradd --uid 10001 --create-home app \
    && python -m compileall -q core api \
    && mkdir -p /app/.cache/matplotlib \
    && python -c "import matplotlib.font_manager" \
    && chown -R app /app/.cache
USER app

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4).status == 200 else 1)"

# One worker: model calls are serialised (see api/engine.py).
# Forwarded headers are not trusted: X-Forwarded-For is written by the client,
# and the rate limiter must see the real socket peer (see api/ratelimit.py).
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-proxy-headers"]
