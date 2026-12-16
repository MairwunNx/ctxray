# ctxray's image, built from the release's Linux binaries: the context holds amd64/ctxray and arm64/ctxray
# (scripts/release.ts lays them out in dist/release/docker).
# One image runs every command and every layer: git lists the project's files the way .gitignore says, Node runs
# Gemini CLI, ripgrep serves OpenCode's skill tool, and curl and jq serve the GitLab template's ctxray fix job.
# The harnesses themselves stay out: harnesses.Dockerfile adds the ones a project pins.
# A CI workspace mounted into the container belongs to another user, the runner's uid 1001 on GitHub or yours with
# docker run -v, and git refuses such a repository as dubious. ctxray would then walk the folder without .gitignore,
# so git trusts every folder here: the container is the sandbox, and ctxray runs the project's code in it anyway.
# The release tags it :<version> and :latest, and :<version>-runtime and :runtime too, so older pipelines keep working.

FROM node:26-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git jq ripgrep \
  && rm -rf /var/lib/apt/lists/* \
  && git config --system --add safe.directory '*'
ARG TARGETARCH
COPY --chmod=755 ${TARGETARCH}/ctxray /usr/local/bin/ctxray
WORKDIR /work
ENTRYPOINT ["ctxray"]
