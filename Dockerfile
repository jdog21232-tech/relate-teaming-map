# Teaming Map: `teaming ask`, the query templates and the Relate CLI/MCP server, with the committed store.
# The relate binary needs glibc 2.39 or newer (install.sh only checks 2.35; on bookworm, 2.36, it fails to run). Debian trixie has 2.41.
FROM python:3.12-slim-trixie
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates openssh-client \
    && rm -rf /var/lib/apt/lists/*
# Relate CLI (the installer checks the release signature with ssh-keygen, and the SHA-256). Used for `relate query` and MCP.
RUN curl -sSfL https://relatedb.ai/install.sh | bash
ENV PATH="/root/.local/bin:${PATH}"
WORKDIR /app
COPY requirements.txt pyproject.toml ./
RUN pip install --no-cache-dir -r requirements.txt
COPY teaming teaming
COPY queries queries
COPY eval eval
COPY store store
RUN pip install --no-cache-dir --no-deps .
ENTRYPOINT ["teaming"]
CMD ["ask", "--list"]
